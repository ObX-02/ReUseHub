import os
import re
import uuid
from functools import wraps
from urllib.parse import urlparse

from dotenv import load_dotenv
from flask import Flask, jsonify, make_response, request, send_from_directory
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from psycopg2 import Error as PsycopgError
from werkzeug.security import check_password_hash, generate_password_hash

from config.db import get_cursor
from db_constants import (
    ACCOUNT_STATUSES,
    ITEM_CONDITIONS,
    LISTING_STATUSES,
    LISTING_TYPES,
    RATING_MAX,
    RATING_MIN,
    ROLE_ADMIN,
    ROLE_USER,
)

load_dotenv()

app = Flask(__name__)

# Project and frontend directory paths
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")
UPLOADS_DIR = os.path.join(BASE_DIR, "uploads")
ITEM_UPLOADS_DIR = os.path.join(UPLOADS_DIR, "items")
os.makedirs(ITEM_UPLOADS_DIR, exist_ok=True)

ALLOWED_ORIGINS = {
    "http://127.0.0.1:5000",
    "http://localhost:5000",
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "http://127.0.0.1:5500",
    "http://localhost:5500",
}

ALLOWED_IMAGE_EXTENSIONS = {".png": b"\x89PNG\r\n\x1a\n", ".jpg": b"\xff\xd8\xff", ".jpeg": b"\xff\xd8\xff"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024
COOKIE_NAME = "reusehub_session"
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


# ---------------------------------------------------------------------
# Helpers & Security
# ---------------------------------------------------------------------

@app.after_request
def add_cors_headers(response):
    origin = request.headers.get("Origin")
    if origin in ALLOWED_ORIGINS:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Vary"] = "Origin"
        response.headers["Access-Control-Allow-Headers"] = (
            "Content-Type, Authorization, X-Requested-With"
        )
        response.headers["Access-Control-Allow-Methods"] = (
            "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        )
    return response


@app.route("/api/<path:_subpath>", methods=["OPTIONS"])
def handle_api_options(_subpath):
    return ("", 204)


def error_response(message, status):
    return jsonify({"success": False, "message": message}), status


def get_serializer():
    secret = os.getenv("SECRET_KEY")
    if not secret:
        raise RuntimeError("SECRET_KEY is not configured")
    return URLSafeTimedSerializer(secret)


def is_safe_url(value):
    if value is None or value == "":
        return True
    if not isinstance(value, str):
        return False
    val = value.strip()
    if val.startswith("/") and not val.startswith("//"):
        return True
    parsed = urlparse(val)
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def escape_like(value):
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def pg_error_response(exc, fallback_message="Database operation failed"):
    """Map PostgreSQL SQLSTATE codes to HTTP status codes per Integration Guide."""
    code = getattr(exc, "pgcode", None)
    raw_msg = ""
    diag = getattr(exc, "diag", None)
    if diag and getattr(diag, "message_primary", None):
        raw_msg = diag.message_primary
    elif str(exc):
        raw_msg = str(exc).splitlines()[0]

    mapping = {
        "23505": (409, "A duplicate record already exists."),
        "23503": (400, "Referenced record does not exist."),
        "23001": (409, "Cannot remove record because related records exist."),
        "23514": (422, raw_msg or "Invalid value or disallowed status change."),
        "42501": (403, raw_msg or "You do not have permission for this action."),
        "55000": (409, raw_msg or "This action is not allowed in the current state."),
        "P0002": (404, raw_msg or "Record not found."),
        "23502": (400, "A required field is missing."),
    }
    if code in mapping:
        status, msg = mapping[code]
        return error_response(msg, status)
    return error_response(fallback_message, 500)


def _extract_token():
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        token = header.split(" ", 1)[1].strip()
        if token:
            return token, "bearer"
    cookie_token = request.cookies.get(COOKIE_NAME)
    if cookie_token:
        return cookie_token.strip(), "cookie"
    return None, None


def _verify_csrf_for_cookie():
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return True
    if request.headers.get("X-Requested-With") == "ReUseHub":
        return True
    origin = request.headers.get("Origin")
    if origin:
        parsed_origin = urlparse(origin)
        host = request.headers.get("X-Forwarded-Host") or request.host
        if parsed_origin.netloc == host:
            return True
    return False


def get_authenticated_user():
    token, source = _extract_token()
    if not token:
        return None
    if source == "cookie" and not _verify_csrf_for_cookie():
        return None

    try:
        token_data = get_serializer().loads(token, max_age=86400)
    except (BadSignature, SignatureExpired, RuntimeError):
        return None

    user_id = token_data.get("user_id")
    if not user_id:
        return None

    with get_cursor(dict_cursor=True) as cur:
        cur.execute(
            """
            SELECT user_id, full_name, email, phone, location,
                   profile_image, role, account_status, created_at
            FROM public.users
            WHERE user_id = %s
            """,
            (user_id,),
        )
        user = cur.fetchone()
        if not user or user["account_status"] != "active":
            return None

        return {
            "user_id": user["user_id"],
            "full_name": user["full_name"],
            "email": user["email"],
            "phone": user["phone"],
            "location": user["location"],
            "profile_image": user["profile_image"],
            "role": user["role"],
            "account_status": user["account_status"],
            "joined_at": user["created_at"].isoformat() if user["created_at"] else None,
        }


def require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        try:
            user = get_authenticated_user()
        except Exception:
            return error_response("Authentication service unavailable", 503)
        if not user:
            return error_response("Authentication required", 401)
        return fn(user, *args, **kwargs)
    return wrapper


def require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        try:
            user = get_authenticated_user()
        except Exception:
            return error_response("Authentication service unavailable", 503)
        if not user:
            return error_response("Authentication required", 401)
        if user["role"] != ROLE_ADMIN or user["account_status"] != "active":
            return error_response("Admin access required", 403)
        return fn(user, *args, **kwargs)
    return wrapper


def _serialize_listing(row):
    return {
        "listing_id": row["listing_id"],
        "item_id": row["item_id"],
        "listing_type": row["listing_type"],
        "exchange_preferences": row["exchange_preferences"],
        "location": row["location"],
        "status": row["listing_status"],
        "listing_status": row["listing_status"],
        "listed_at": row["listed_at"].isoformat() if row.get("listed_at") else None,
        "item_name": row["item_name"],
        "description": row["description"],
        "condition": row["condition"],
        "image_url": row["image_url"],
        "category_id": row["category_id"],
        "category_name": row["category_name"],
        "owner_user_id": row["owner_id"],
        "owner_id": row["owner_id"],
        "owner_name": row["owner_name"],
        "owner_profile_image": row.get("owner_profile_image"),
    }


def _set_session_cookie(response, token):
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=86400,
        httponly=True,
        secure=request.is_secure or os.getenv("FLASK_ENV") == "production",
        samesite="None" if (request.is_secure or os.getenv("FLASK_ENV") == "production") else "Lax",
        path="/",
    )
    return response


# ---------------------------------------------------------------------
# FRONTEND & UPLOAD ROUTES
# ---------------------------------------------------------------------

@app.route("/", methods=["GET"])
def home():
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/uploads/items/<path:filename>", methods=["GET"])
def serve_uploaded_item_image(filename):
    safe_path = os.path.realpath(os.path.join(ITEM_UPLOADS_DIR, filename))
    base_path = os.path.realpath(ITEM_UPLOADS_DIR)
    if not safe_path.startswith(base_path + os.sep):
        return error_response("Invalid file path", 400)
    return send_from_directory(ITEM_UPLOADS_DIR, filename)


@app.route("/<path:filename>", methods=["GET"])
def serve_frontend_files(filename):
    if filename.startswith("api/"):
        return error_response("API endpoint not found", 404)
    return send_from_directory(FRONTEND_DIR, filename)


# ---------------------------------------------------------------------
# HEALTH ROUTES
# ---------------------------------------------------------------------

@app.route("/api/health", methods=["GET"])
def health_check():
    return jsonify({"success": True, "message": "ReUseHub API is healthy"}), 200


@app.route("/api/health/database", methods=["GET"])
def database_health_check():
    try:
        with get_cursor() as cur:
            cur.execute("SELECT 1")
        return jsonify({
            "success": True,
            "database": "connected",
            "message": "ReUseHub database connection is healthy",
        }), 200
    except Exception:
        return error_response("Database connection failed", 503)


# ---------------------------------------------------------------------
# AUTHENTICATION (Student 2A + fixed)
# ---------------------------------------------------------------------

@app.route("/api/auth/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}

    full_name = str(data.get("full_name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    phone = str(data.get("phone", "")).strip() or None
    location = str(data.get("location", "")).strip() or None
    password = data.get("password", "")

    if not full_name or not email or not password:
        return error_response("Full name, email and password are required", 400)

    if not 2 <= len(full_name) <= 100:
        return error_response("Invalid full name length", 400)

    if not EMAIL_PATTERN.match(email):
        return error_response("Please enter a valid email", 400)

    if not isinstance(password, str) or len(password) < 8:
        return error_response("Password must contain at least 8 characters", 400)

    if phone and len(phone) > 30:
        return error_response("Phone number is too long", 400)

    if location and len(location) > 120:
        return error_response("Location is too long", 400)

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                INSERT INTO public.users
                    (full_name, email, phone, location, password_hash)
                VALUES (%s, lower(btrim(%s)), %s, %s, %s)
                RETURNING user_id, full_name, email, phone, location, role,
                          account_status, created_at
                """,
                (full_name, email, phone, location, generate_password_hash(password)),
            )
            user = cur.fetchone()

        return jsonify({
            "success": True,
            "message": "Registration successful",
            "user": {
                "user_id": user["user_id"],
                "full_name": user["full_name"],
                "email": user["email"],
                "phone": user["phone"],
                "location": user["location"],
                "role": user["role"],
                "account_status": user["account_status"],
                "created_at": user["created_at"].isoformat(),
            },
        }), 201
    except PsycopgError as exc:
        return pg_error_response(exc, "Registration failed")
    except Exception:
        return error_response("Registration failed", 500)


@app.route("/api/auth/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}

    email = str(data.get("email", "")).strip().lower()
    password = data.get("password", "")
    login_as = data.get("login_as")

    if not email or not password:
        return error_response("Email and password are required", 400)

    if login_as and login_as not in (ROLE_USER, ROLE_ADMIN):
        return error_response("Invalid login role", 400)

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT user_id, full_name, email, phone, location,
                       password_hash, role, account_status, created_at
                FROM public.users
                WHERE email = lower(btrim(%s))
                """,
                (email,),
            )
            user = cur.fetchone()

        if not user or not check_password_hash(user["password_hash"], password):
            return error_response("Invalid email or password", 401)

        if user["account_status"] != "active":
            return error_response("Your account is not active", 403)

        if login_as and login_as != user["role"]:
            return error_response("Unauthorized login role", 403)

        token = get_serializer().dumps({
            "user_id": user["user_id"],
            "role": user["role"],
        })

        payload = {
            "success": True,
            "message": "Login successful",
            "token": token,
            "user": {
                "user_id": user["user_id"],
                "full_name": user["full_name"],
                "email": user["email"],
                "phone": user["phone"],
                "location": user["location"],
                "role": user["role"],
                "account_status": user["account_status"],
                "joined_at": user["created_at"].isoformat() if user["created_at"] else None,
            },
        }
        resp = make_response(jsonify(payload), 200)
        return _set_session_cookie(resp, token)
    except RuntimeError:
        return error_response("Server authentication is not configured", 500)
    except Exception:
        return error_response("Login failed", 500)


@app.route("/api/auth/logout", methods=["POST"])
def logout():
    resp = make_response(jsonify({"success": True, "message": "Logged out"}), 200)
    resp.delete_cookie(COOKIE_NAME, path="/")
    return resp


# ---------------------------------------------------------------------
# USER PROFILES (Student 2A + Student 3 public profile)
# ---------------------------------------------------------------------

@app.route("/api/users/me", methods=["GET"])
@require_auth
def get_my_profile(user):
    return jsonify({"success": True, "user": user}), 200


@app.route("/api/users/me", methods=["PUT"])
@require_auth
def update_my_profile(user):
    data = request.get_json(silent=True) or {}
    allowed = ("full_name", "phone", "location", "profile_image")
    updates = {k: data[k] for k in allowed if k in data}

    if not updates:
        return error_response("No valid profile fields provided", 400)

    if "full_name" in updates:
        if not isinstance(updates["full_name"], str):
            return error_response("Invalid full name", 400)
        updates["full_name"] = updates["full_name"].strip()
        if not 2 <= len(updates["full_name"]) <= 100:
            return error_response("Invalid full name length", 400)

    if "profile_image" in updates and not is_safe_url(updates["profile_image"]):
        return error_response("Invalid profile image URL", 400)

    limits = {"phone": 30, "location": 120, "profile_image": 500}
    for field, maximum in limits.items():
        if field in updates and updates[field] is not None:
            val = str(updates[field]).strip()
            if len(val) > maximum:
                return error_response(f"{field} is too long", 400)
            updates[field] = val or None

    assignments = ", ".join(f"{field} = %s" for field in updates)
    try:
        with get_cursor() as cur:
            cur.execute(
                f"UPDATE public.users SET {assignments} WHERE user_id = %s",
                list(updates.values()) + [user["user_id"]],
            )
        return jsonify({"success": True, "message": "Profile updated successfully"}), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to update profile")


@app.route("/api/users/<int:user_id>", methods=["GET"])
def get_public_profile(user_id):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT u.user_id, u.full_name, u.location, u.profile_image,
                       u.created_at,
                       rs.average_rating, rs.review_count,
                       (SELECT COUNT(*) FROM public.items i WHERE i.user_id = u.user_id) AS items_listed,
                       (SELECT COUNT(*) FROM public.reviews rv
                        WHERE rv.reviewee_id = u.user_id AND rv.rating >= 4) AS positive_reviews
                FROM public.users u
                LEFT JOIN public.v_user_rating_summary rs ON rs.user_id = u.user_id
                WHERE u.user_id = %s
                """,
                (user_id,),
            )
            profile = cur.fetchone()
            if not profile:
                return error_response("User not found", 404)

            cur.execute(
                """
                SELECT review_id, transaction_id, rating, comment, created_at,
                       reviewer_id, reviewer_name, item_name
                FROM public.v_review_details
                WHERE reviewee_id = %s
                ORDER BY created_at DESC
                """,
                (user_id,),
            )
            reviews = [
                {
                    "review_id": r["review_id"],
                    "transaction_id": r["transaction_id"],
                    "rating": r["rating"],
                    "comment": r["comment"],
                    "created_at": r["created_at"].isoformat() if r["created_at"] else None,
                    "reviewer_id": r["reviewer_id"],
                    "reviewer_name": r["reviewer_name"],
                    "item_name": r["item_name"],
                }
                for r in cur.fetchall()
            ]

        review_count = profile["review_count"] or 0
        positive_pct = (
            round((profile["positive_reviews"] / review_count) * 100)
            if review_count > 0
            else None
        )
        return jsonify({
            "success": True,
            "user": {
                "user_id": profile["user_id"],
                "full_name": profile["full_name"],
                "location": profile["location"],
                "profile_image": profile["profile_image"],
                "joined_at": profile["created_at"].isoformat() if profile["created_at"] else None,
                "average_rating": float(profile["average_rating"]) if profile["average_rating"] is not None else None,
                "review_count": review_count,
                "items_listed": profile["items_listed"],
                "positive_feedback": positive_pct,
            },
            "reviews": reviews,
        }), 200
    except Exception:
        return error_response("Unable to load user profile", 500)


@app.route("/api/users/<int:user_id>/reviews", methods=["GET"])
def get_user_reviews(user_id):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT review_id, transaction_id, rating, comment, created_at,
                       reviewer_id, reviewer_name, reviewee_id, reviewee_name, item_name
                FROM public.v_review_details
                WHERE reviewee_id = %s
                ORDER BY created_at DESC
                """,
                (user_id,),
            )
            reviews = [
                {
                    **r,
                    "created_at": r["created_at"].isoformat() if r["created_at"] else None,
                }
                for r in cur.fetchall()
            ]
        return jsonify({"success": True, "reviews": reviews}), 200
    except Exception:
        return error_response("Unable to load reviews", 500)


# ---------------------------------------------------------------------
# CATEGORIES & IMAGE UPLOAD
# ---------------------------------------------------------------------

@app.route("/api/categories", methods=["GET"])
def get_categories():
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT category_id, category_name, description
                FROM public.categories
                ORDER BY category_name
                """
            )
            categories = cur.fetchall()
        return jsonify({"success": True, "categories": categories}), 200
    except Exception:
        return error_response("Unable to load categories", 500)


@app.route("/api/uploads/image", methods=["POST"])
@require_auth
def upload_image(_user):
    file = request.files.get("image")
    if not file or not file.filename:
        return error_response("Image file is required", 400)

    ext = os.path.splitext(file.filename.lower())[1]
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        return error_response("Only JPG and PNG images are allowed", 400)

    data = file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        return error_response("Image must be 5MB or smaller", 400)
    if not data.startswith(ALLOWED_IMAGE_EXTENSIONS[ext]):
        return error_response("Uploaded file content does not match image format", 400)

    filename = f"{uuid.uuid4().hex}{'.jpg' if ext == '.jpeg' else ext}"
    target = os.path.realpath(os.path.join(ITEM_UPLOADS_DIR, filename))
    base = os.path.realpath(ITEM_UPLOADS_DIR)
    if not target.startswith(base + os.sep):
        return error_response("Invalid upload path", 400)

    with open(target, "wb") as handle:
        handle.write(data)

    return jsonify({
        "success": True,
        "image_url": f"/uploads/items/{filename}",
    }), 201


# ---------------------------------------------------------------------
# ITEMS (Student 2A + fixed)
# ---------------------------------------------------------------------

@app.route("/api/items", methods=["POST"])
@require_auth
def create_item(user):
    data = request.get_json(silent=True) or {}

    item_name = str(data.get("item_name", "")).strip()
    description = data.get("description")
    category_id = data.get("category_id")
    condition = data.get("condition")
    image_url = data.get("image_url")

    if not item_name or not category_id or not condition:
        return error_response("Item name, category and condition are required", 400)

    if len(item_name) > 150 or condition not in ITEM_CONDITIONS:
        return error_response("Invalid item name or condition", 400)

    if not is_safe_url(image_url):
        return error_response("Invalid image URL", 400)

    try:
        category_id = int(category_id)
    except (ValueError, TypeError):
        return error_response("Invalid category ID", 400)

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                INSERT INTO public.items
                    (user_id, category_id, item_name, description, condition, image_url)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING item_id, user_id, category_id, item_name,
                          description, condition, image_url, created_at
                """,
                (user["user_id"], category_id, item_name, description, condition, image_url or None),
            )
            item = cur.fetchone()

        return jsonify({
            "success": True,
            "message": "Item created successfully",
            "item": {
                **item,
                "created_at": item["created_at"].isoformat(),
            },
        }), 201
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to create item. Check category ID.")


@app.route("/api/items/mine", methods=["GET"])
@require_auth
def get_my_items(user):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT i.item_id, i.category_id, c.category_name, i.item_name,
                       i.description, i.condition, i.image_url, i.created_at,
                       l.listing_id, l.listing_type, l.status AS listing_status
                FROM public.items i
                JOIN public.categories c ON c.category_id = i.category_id
                LEFT JOIN public.listings l ON l.item_id = i.item_id
                WHERE i.user_id = %s
                ORDER BY i.created_at DESC
                """,
                (user["user_id"],),
            )
            items = [
                {
                    **row,
                    "created_at": row["created_at"].isoformat() if row["created_at"] else None,
                }
                for row in cur.fetchall()
            ]
        return jsonify({"success": True, "items": items}), 200
    except Exception:
        return error_response("Unable to load items", 500)


@app.route("/api/items/<int:item_id>", methods=["PUT"])
@require_auth
def update_item(user, item_id):
    data = request.get_json(silent=True) or {}
    allowed = ("category_id", "item_name", "description", "condition", "image_url")
    updates = {k: data[k] for k in allowed if k in data}

    if not updates:
        return error_response("No valid item fields provided", 400)

    if "condition" in updates and updates["condition"] not in ITEM_CONDITIONS:
        return error_response("Invalid item condition", 400)

    if "item_name" in updates:
        if not isinstance(updates["item_name"], str):
            return error_response("Invalid item name", 400)
        updates["item_name"] = updates["item_name"].strip()
        if not updates["item_name"] or len(updates["item_name"]) > 150:
            return error_response("Invalid item name", 400)

    if "category_id" in updates:
        try:
            updates["category_id"] = int(updates["category_id"])
        except (ValueError, TypeError):
            return error_response("Invalid category ID", 400)

    if "image_url" in updates and not is_safe_url(updates["image_url"]):
        return error_response("Invalid image URL", 400)

    assignments = ", ".join(f"{field} = %s" for field in updates)
    try:
        with get_cursor() as cur:
            cur.execute(
                f"UPDATE public.items SET {assignments} WHERE item_id = %s AND user_id = %s RETURNING item_id",
                list(updates.values()) + [item_id, user["user_id"]],
            )
            if not cur.fetchone():
                return error_response("Item not found or not owned by you", 404)
        return jsonify({"success": True, "message": "Item updated successfully"}), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to update item")


# ---------------------------------------------------------------------
# LISTINGS (Student 2A + fixed using v_listing_details)
# ---------------------------------------------------------------------

@app.route("/api/listings", methods=["POST"])
@require_auth
def create_listing(user):
    data = request.get_json(silent=True) or {}

    try:
        item_id = int(data.get("item_id"))
    except (ValueError, TypeError):
        return error_response("Valid item_id is required", 400)

    listing_type = data.get("listing_type")
    location = str(data.get("location", "")).strip()
    exchange_preferences = data.get("exchange_preferences")

    if listing_type not in LISTING_TYPES:
        return error_response("Invalid listing type", 400)

    if not location or len(location) > 120:
        return error_response("Valid location is required", 400)

    if listing_type == "Exchange":
        if not isinstance(exchange_preferences, str) or not exchange_preferences.strip():
            return error_response("Exchange preferences are required", 400)
        exchange_preferences = exchange_preferences.strip()
    else:
        exchange_preferences = None

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute("SELECT user_id FROM public.items WHERE item_id = %s", (item_id,))
            item = cur.fetchone()
            if not item:
                return error_response("Item not found", 404)
            if item["user_id"] != user["user_id"]:
                return error_response("Item is not owned by you", 403)

            cur.execute(
                """
                INSERT INTO public.listings
                    (item_id, listing_type, exchange_preferences, location)
                VALUES (%s, %s, %s, %s)
                RETURNING listing_id, item_id, listing_type,
                          exchange_preferences, location, status, listed_at
                """,
                (item_id, listing_type, exchange_preferences, location),
            )
            listing = cur.fetchone()

        return jsonify({
            "success": True,
            "message": "Listing created successfully",
            "listing": {
                **listing,
                "listed_at": listing["listed_at"].isoformat(),
            },
        }), 201
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to create listing")


@app.route("/api/listings", methods=["GET"])
def get_listings():
    category_id = request.args.get("category_id")
    condition = request.args.get("condition")
    conditions_multi = request.args.getlist("condition")
    listing_type = request.args.get("type")
    location = request.args.get("location")
    search = request.args.get("q")
    sort = request.args.get("sort", "newest")

    try:
        limit = max(1, min(int(request.args.get("limit", 50)), 100))
        page = max(1, int(request.args.get("page", 1)))
    except ValueError:
        return error_response("Invalid pagination parameter", 400)
    offset = (page - 1) * limit

    sql = ["SELECT * FROM public.v_listing_details WHERE listing_status = 'Available'"]
    params = []

    if category_id:
        try:
            category_id = int(category_id)
        except ValueError:
            return error_response("Invalid category ID filter", 400)
        sql.append("AND category_id = %s")
        params.append(category_id)

    selected_conditions = [c for c in (conditions_multi if len(conditions_multi) > 1 else ([condition] if condition else [])) if c]
    if selected_conditions:
        for c in selected_conditions:
            if c not in ITEM_CONDITIONS:
                return error_response("Invalid condition filter", 400)
        sql.append("AND condition = ANY(%s)")
        params.append(selected_conditions)

    if listing_type:
        if listing_type not in LISTING_TYPES:
            return error_response("Invalid listing type filter", 400)
        sql.append("AND listing_type = %s")
        params.append(listing_type)

    if location:
        sql.append("AND lower(location) LIKE lower(%s) ESCAPE '\\'")
        params.append(f"%{escape_like(location.strip())}%")

    if search:
        pattern = f"%{escape_like(search.strip())}%"
        sql.append("AND (item_name ILIKE %s ESCAPE '\\' OR COALESCE(description, '') ILIKE %s ESCAPE '\\')")
        params.extend([pattern, pattern])

    if sort == "name_asc":
        sql.append("ORDER BY lower(item_name) ASC, listing_id DESC")
    else:
        sql.append("ORDER BY listed_at DESC, listing_id DESC")

    sql.append("LIMIT %s OFFSET %s")
    params.extend([limit, offset])

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(" ".join(sql), params)
            listings = [_serialize_listing(row) for row in cur.fetchall()]
        return jsonify({"success": True, "count": len(listings), "page": page, "listings": listings}), 200
    except Exception:
        return error_response("Unable to load listings", 500)


@app.route("/api/listings/mine", methods=["GET"])
@require_auth
def get_my_listings(user):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT * FROM public.v_listing_details
                WHERE owner_id = %s
                ORDER BY listed_at DESC, listing_id DESC
                """,
                (user["user_id"],),
            )
            listings = [_serialize_listing(row) for row in cur.fetchall()]
        return jsonify({"success": True, "count": len(listings), "listings": listings}), 200
    except Exception:
        return error_response("Unable to load your listings", 500)


@app.route("/api/listings/<int:listing_id>", methods=["GET"])
def get_listing(listing_id):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT v.*,
                       u.created_at AS owner_joined_at,
                       rs.average_rating AS owner_avg_rating,
                       rs.review_count AS owner_review_count,
                       (SELECT COUNT(*) FROM public.items i WHERE i.user_id = v.owner_id) AS owner_items_listed,
                       (SELECT COUNT(*) FROM public.reviews rv
                        WHERE rv.reviewee_id = v.owner_id AND rv.rating >= 4) AS owner_positive_reviews
                FROM public.v_listing_details v
                JOIN public.users u ON u.user_id = v.owner_id
                LEFT JOIN public.v_user_rating_summary rs ON rs.user_id = v.owner_id
                WHERE v.listing_id = %s
                """,
                (listing_id,),
            )
            row = cur.fetchone()
            if not row:
                return error_response("Listing not found", 404)

        review_count = row["owner_review_count"] or 0
        positive_pct = (
            round((row["owner_positive_reviews"] / review_count) * 100)
            if review_count > 0
            else None
        )
        listing = _serialize_listing(row)
        listing["owner"] = {
            "user_id": row["owner_id"],
            "full_name": row["owner_name"],
            "profile_image": row["owner_profile_image"],
            "joined_at": row["owner_joined_at"].isoformat() if row["owner_joined_at"] else None,
            "items_listed": row["owner_items_listed"],
            "average_rating": float(row["owner_avg_rating"]) if row["owner_avg_rating"] is not None else None,
            "review_count": review_count,
            "positive_feedback": positive_pct,
        }
        return jsonify({"success": True, "listing": listing}), 200
    except Exception:
        return error_response("Unable to load listing", 500)


@app.route("/api/listings/<int:listing_id>", methods=["PATCH"])
@require_auth
def update_listing(user, listing_id):
    data = request.get_json(silent=True) or {}
    allowed_fields = {"status", "location", "exchange_preferences"}

    if not data or not set(data.keys()).issubset(allowed_fields):
        return error_response("Invalid listing update fields", 400)

    updates = {}
    if "status" in data:
        if data["status"] not in LISTING_STATUSES:
            return error_response("Invalid listing status", 400)
        updates["status"] = data["status"]

    if "location" in data:
        location = data["location"]
        if not isinstance(location, str) or not location.strip():
            return error_response("Location cannot be empty", 400)
        if len(location.strip()) > 120:
            return error_response("Location is too long", 400)
        updates["location"] = location.strip()

    if "exchange_preferences" in data:
        preferences = data["exchange_preferences"]
        if preferences is not None and not isinstance(preferences, str):
            return error_response("Invalid exchange preferences", 400)
        updates["exchange_preferences"] = preferences.strip() if (preferences and preferences.strip()) else None

    if not updates:
        return error_response("No valid fields to update", 400)

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT l.listing_type, l.exchange_preferences
                FROM public.listings l
                JOIN public.items i ON i.item_id = l.item_id
                WHERE l.listing_id = %s AND i.user_id = %s
                """,
                (listing_id, user["user_id"]),
            )
            existing = cur.fetchone()
            if not existing:
                return error_response("Listing not found or not owned by you", 404)

            if existing["listing_type"] == "Donation" and updates.get("exchange_preferences") is not None:
                return error_response("Donation listings cannot have exchange preferences", 400)

            if existing["listing_type"] == "Exchange":
                final_pref = updates.get("exchange_preferences", existing["exchange_preferences"])
                if not final_pref:
                    return error_response("Exchange preferences cannot be empty", 400)

            assignments = ", ".join(f"{field} = %s" for field in updates)
            cur.execute(
                f"""
                UPDATE public.listings
                SET {assignments}
                WHERE listing_id = %s
                RETURNING listing_id, listing_type, status, location, exchange_preferences
                """,
                list(updates.values()) + [listing_id],
            )
            result = cur.fetchone()

        return jsonify({
            "success": True,
            "message": "Listing updated successfully",
            "listing": result,
        }), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to update listing")


# ---------------------------------------------------------------------
# REQUESTS (Student 3 — uses PostgreSQL workflow functions)
# ---------------------------------------------------------------------

@app.route("/api/listings/<int:listing_id>/requests", methods=["POST"])
@require_auth
def create_request(user, listing_id):
    data = request.get_json(silent=True) or {}
    message = str(data.get("request_message", data.get("message", ""))).strip() or None
    if message and len(message) > 1000:
        return error_response("Request message is too long (max 1000 characters)", 400)

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                INSERT INTO public.requests (listing_id, requester_id, request_message)
                VALUES (%s, %s, %s)
                RETURNING request_id, listing_id, requester_id, request_message, status, requested_at
                """,
                (listing_id, user["user_id"], message),
            )
            req_row = cur.fetchone()

        return jsonify({
            "success": True,
            "message": "Request sent successfully",
            "request": {
                **req_row,
                "requested_at": req_row["requested_at"].isoformat(),
            },
        }), 201
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to send request")


@app.route("/api/requests/incoming", methods=["GET"])
@require_auth
def get_incoming_requests(user):
    status_filter = request.args.get("status")
    sql = [
        """
        SELECT v.*, l.listing_type, l.exchange_preferences,
               CASE WHEN v.request_status = 'Accepted' THEN req_u.phone ELSE NULL END AS requester_phone
        FROM public.v_request_details v
        JOIN public.listings l ON l.listing_id = v.listing_id
        JOIN public.users req_u ON req_u.user_id = v.requester_id
        WHERE v.owner_id = %s
        """
    ]
    params = [user["user_id"]]
    if status_filter:
        sql.append("AND v.request_status = %s")
        params.append(status_filter)
    sql.append("ORDER BY v.requested_at DESC, v.request_id DESC")

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(" ".join(sql), params)
            rows = [
                {
                    **r,
                    "requested_at": r["requested_at"].isoformat() if r["requested_at"] else None,
                    "updated_at": r["updated_at"].isoformat() if r["updated_at"] else None,
                }
                for r in cur.fetchall()
            ]
        return jsonify({"success": True, "count": len(rows), "requests": rows}), 200
    except Exception:
        return error_response("Unable to load incoming requests", 500)


@app.route("/api/requests/mine", methods=["GET"])
@require_auth
def get_my_requests(user):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT v.*, l.listing_type, l.exchange_preferences,
                       CASE WHEN v.request_status = 'Accepted' THEN own_u.phone ELSE NULL END AS owner_phone
                FROM public.v_request_details v
                JOIN public.listings l ON l.listing_id = v.listing_id
                JOIN public.users own_u ON own_u.user_id = v.owner_id
                WHERE v.requester_id = %s
                ORDER BY v.requested_at DESC, v.request_id DESC
                """,
                (user["user_id"],),
            )
            rows = [
                {
                    **r,
                    "requested_at": r["requested_at"].isoformat() if r["requested_at"] else None,
                    "updated_at": r["updated_at"].isoformat() if r["updated_at"] else None,
                }
                for r in cur.fetchall()
            ]
        return jsonify({"success": True, "count": len(rows), "requests": rows}), 200
    except Exception:
        return error_response("Unable to load your requests", 500)


@app.route("/api/requests/<int:request_id>/accept", methods=["POST"])
@require_auth
def accept_request_route(user, request_id):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                "SELECT public.accept_request(%s, %s) AS transaction_id",
                (request_id, user["user_id"]),
            )
            txn_id = cur.fetchone()["transaction_id"]
        return jsonify({
            "success": True,
            "message": "Request accepted and transaction created",
            "transaction_id": txn_id,
        }), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to accept request")


@app.route("/api/requests/<int:request_id>/reject", methods=["POST"])
@require_auth
def reject_request_route(user, request_id):
    try:
        with get_cursor() as cur:
            cur.execute("SELECT public.reject_request(%s, %s)", (request_id, user["user_id"]))
        return jsonify({"success": True, "message": "Request rejected"}), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to reject request")


@app.route("/api/requests/<int:request_id>/cancel", methods=["POST"])
@require_auth
def cancel_request_route(user, request_id):
    try:
        with get_cursor() as cur:
            cur.execute("SELECT public.cancel_request(%s, %s)", (request_id, user["user_id"]))
        return jsonify({"success": True, "message": "Request cancelled"}), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to cancel request")


# ---------------------------------------------------------------------
# TRANSACTIONS (Student 3 — uses PostgreSQL workflow functions)
# ---------------------------------------------------------------------

def _serialize_transaction(row, viewer_id):
    my_role = "owner" if row["giver_id"] == viewer_id else "requester"
    other_name = row["receiver_name"] if my_role == "owner" else row["giver_name"]
    other_phone = row.get("receiver_phone") if my_role == "owner" else row.get("giver_phone")
    return {
        "transaction_id": row["transaction_id"],
        "request_id": row["request_id"],
        "listing_id": row["listing_id"],
        "item_id": row["item_id"],
        "item_name": row["item_name"],
        "listing_type": row["listing_type"],
        "status": row["transaction_status"],
        "transaction_status": row["transaction_status"],
        "transaction_date": row["transaction_date"].isoformat() if row["transaction_date"] else None,
        "owner_confirmed": bool(row["owner_confirmed"]),
        "requester_confirmed": bool(row["requester_confirmed"]),
        "owner_confirmed_at": row["owner_confirmed_at"].isoformat() if row["owner_confirmed_at"] else None,
        "requester_confirmed_at": row["requester_confirmed_at"].isoformat() if row["requester_confirmed_at"] else None,
        "completed_at": row["completed_at"].isoformat() if row["completed_at"] else None,
        "giver_id": row["giver_id"],
        "giver_name": row["giver_name"],
        "receiver_id": row["receiver_id"],
        "receiver_name": row["receiver_name"],
        "my_role": my_role,
        "other_name": other_name,
        "other_phone": other_phone,
        "has_reviewed": bool(row.get("has_reviewed", False)),
    }


@app.route("/api/transactions/mine", methods=["GET"])
@require_auth
def get_my_transactions(user):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT v.*,
                       giver.phone AS giver_phone,
                       recv.phone AS receiver_phone,
                       EXISTS (
                           SELECT 1 FROM public.reviews rv
                           WHERE rv.transaction_id = v.transaction_id
                             AND rv.reviewer_id = %s
                       ) AS has_reviewed
                FROM public.v_transaction_details v
                JOIN public.users giver ON giver.user_id = v.giver_id
                JOIN public.users recv ON recv.user_id = v.receiver_id
                WHERE v.giver_id = %s OR v.receiver_id = %s
                ORDER BY v.transaction_date DESC, v.transaction_id DESC
                """,
                (user["user_id"], user["user_id"], user["user_id"]),
            )
            transactions = [_serialize_transaction(row, user["user_id"]) for row in cur.fetchall()]
        return jsonify({"success": True, "count": len(transactions), "transactions": transactions}), 200
    except Exception:
        return error_response("Unable to load transactions", 500)


@app.route("/api/transactions/<int:transaction_id>", methods=["GET"])
@require_auth
def get_transaction_detail(user, transaction_id):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT v.*,
                       giver.phone AS giver_phone,
                       recv.phone AS receiver_phone,
                       EXISTS (
                           SELECT 1 FROM public.reviews rv
                           WHERE rv.transaction_id = v.transaction_id
                             AND rv.reviewer_id = %s
                       ) AS has_reviewed
                FROM public.v_transaction_details v
                JOIN public.users giver ON giver.user_id = v.giver_id
                JOIN public.users recv ON recv.user_id = v.receiver_id
                WHERE v.transaction_id = %s
                """,
                (user["user_id"], transaction_id),
            )
            row = cur.fetchone()
            if not row:
                return error_response("Transaction not found", 404)

            if user["role"] != ROLE_ADMIN and user["user_id"] not in (row["giver_id"], row["receiver_id"]):
                return error_response("You do not have access to this transaction", 403)

        return jsonify({
            "success": True,
            "transaction": _serialize_transaction(row, user["user_id"]),
        }), 200
    except Exception:
        return error_response("Unable to load transaction", 500)


@app.route("/api/transactions/<int:transaction_id>/confirm", methods=["POST"])
@require_auth
def confirm_transaction_route(user, transaction_id):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                "SELECT public.confirm_transaction(%s, %s)",
                (transaction_id, user["user_id"]),
            )
            cur.execute(
                "SELECT * FROM public.v_transaction_details WHERE transaction_id = %s",
                (transaction_id,),
            )
            updated = cur.fetchone()

        return jsonify({
            "success": True,
            "message": (
                "Both participants confirmed. Transaction completed!"
                if updated and updated["transaction_status"] == "Completed"
                else "Your confirmation has been recorded. Waiting for the other participant."
            ),
            "transaction": _serialize_transaction(updated, user["user_id"]) if updated else None,
        }), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to confirm transaction")


@app.route("/api/transactions/<int:transaction_id>/cancel", methods=["POST"])
@require_auth
def cancel_transaction_route(user, transaction_id):
    try:
        with get_cursor() as cur:
            cur.execute(
                "SELECT public.cancel_transaction(%s, %s)",
                (transaction_id, user["user_id"]),
            )
        return jsonify({
            "success": True,
            "message": "Transaction cancelled and listing is available again",
        }), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to cancel transaction")


# ---------------------------------------------------------------------
# REVIEWS (Student 3)
# ---------------------------------------------------------------------

@app.route("/api/transactions/<int:transaction_id>/reviews", methods=["POST"])
@require_auth
def create_review(user, transaction_id):
    data = request.get_json(silent=True) or {}
    try:
        rating = int(data.get("rating"))
    except (TypeError, ValueError):
        return error_response("Rating must be a whole number from 1 to 5", 400)

    if not RATING_MIN <= rating <= RATING_MAX:
        return error_response("Rating must be between 1 and 5", 400)

    comment = str(data.get("comment", "")).strip() or None
    if comment and len(comment) > 500:
        return error_response("Comment must be 500 characters or fewer", 400)

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                "SELECT transaction_status, giver_id, receiver_id FROM public.v_transaction_details WHERE transaction_id = %s",
                (transaction_id,),
            )
            txn = cur.fetchone()
            if not txn:
                return error_response("Transaction not found", 404)
            if user["user_id"] not in (txn["giver_id"], txn["receiver_id"]):
                return error_response("Only transaction participants can leave a review", 403)
            if txn["transaction_status"] != "Completed":
                return error_response("Reviews are only allowed after the transaction is Completed", 422)

            reviewee_id = txn["receiver_id"] if user["user_id"] == txn["giver_id"] else txn["giver_id"]

            cur.execute(
                """
                INSERT INTO public.reviews (transaction_id, reviewer_id, reviewee_id, rating, comment)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING review_id, transaction_id, reviewer_id, reviewee_id, rating, comment, created_at
                """,
                (transaction_id, user["user_id"], reviewee_id, rating, comment),
            )
            review = cur.fetchone()

        return jsonify({
            "success": True,
            "message": "Review posted successfully",
            "review": {
                **review,
                "created_at": review["created_at"].isoformat(),
            },
        }), 201
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to submit review")


@app.route("/api/reviews/mine", methods=["GET"])
@require_auth
def get_my_reviews(user):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT rv.*,
                       t.giver_id, t.receiver_id
                FROM public.v_review_details rv
                JOIN public.v_transaction_details t ON t.transaction_id = rv.transaction_id
                WHERE rv.reviewee_id = %s OR rv.reviewer_id = %s
                ORDER BY rv.created_at DESC
                """,
                (user["user_id"], user["user_id"]),
            )
            reviews = []
            for r in cur.fetchall():
                is_received = r["reviewee_id"] == user["user_id"]
                other_id = r["reviewer_id"] if is_received else r["reviewee_id"]
                other_name = r["reviewer_name"] if is_received else r["reviewee_name"]
                other_role = "Owner" if other_id == r["giver_id"] else "Requester"
                reviews.append({
                    "review_id": r["review_id"],
                    "transaction_id": r["transaction_id"],
                    "direction": "received" if is_received else "given",
                    "other_name": other_name,
                    "other_role": other_role,
                    "item_name": r["item_name"],
                    "rating": r["rating"],
                    "comment": r["comment"],
                    "review_date": r["created_at"].isoformat() if r["created_at"] else None,
                    "created_at": r["created_at"].isoformat() if r["created_at"] else None,
                })

            cur.execute(
                """
                SELECT t.*,
                       giver.phone AS giver_phone,
                       recv.phone AS receiver_phone
                FROM public.v_transaction_details t
                JOIN public.users giver ON giver.user_id = t.giver_id
                JOIN public.users recv ON recv.user_id = t.receiver_id
                WHERE (t.giver_id = %s OR t.receiver_id = %s)
                  AND t.transaction_status = 'Completed'
                  AND NOT EXISTS (
                      SELECT 1 FROM public.reviews rv
                      WHERE rv.transaction_id = t.transaction_id AND rv.reviewer_id = %s
                  )
                ORDER BY t.completed_at DESC
                """,
                (user["user_id"], user["user_id"], user["user_id"]),
            )
            pending_reviews = [_serialize_transaction(row, user["user_id"]) for row in cur.fetchall()]

        received = [r for r in reviews if r["direction"] == "received"]
        avg_rating = round(sum(r["rating"] for r in received) / len(received), 1) if received else None
        positive_pct = round(sum(1 for r in received if r["rating"] >= 4) / len(received) * 100) if received else None

        return jsonify({
            "success": True,
            "summary": {
                "average_rating": avg_rating,
                "total_reviews": len(reviews),
                "received_count": len(received),
                "given_count": len(reviews) - len(received),
                "positive_feedback": positive_pct,
            },
            "reviews": reviews,
            "pending_transactions": pending_reviews,
        }), 200
    except Exception:
        return error_response("Unable to load reviews", 500)


# ---------------------------------------------------------------------
# DASHBOARD SUMMARY (for logged-in user)
# ---------------------------------------------------------------------

@app.route("/api/dashboard/summary", methods=["GET"])
@require_auth
def get_dashboard_summary(user):
    uid = user["user_id"]
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM public.listings l JOIN public.items i ON i.item_id = l.item_id
                     WHERE i.user_id = %s AND l.status IN ('Available', 'Reserved')) AS active_listings,
                    (SELECT COUNT(*) FROM public.v_request_details
                     WHERE owner_id = %s AND request_status = 'Pending') AS pending_requests,
                    (SELECT COUNT(*) FROM public.v_transaction_details
                     WHERE (giver_id = %s OR receiver_id = %s)
                       AND transaction_status IN ('Pending', 'Confirmed')) AS ongoing_transactions,
                    (SELECT COUNT(*) FROM public.v_transaction_details
                     WHERE (giver_id = %s OR receiver_id = %s)
                       AND transaction_status = 'Completed') AS completed_handovers
                """,
                (uid, uid, uid, uid, uid, uid),
            )
            stats = cur.fetchone()

            cur.execute(
                """
                SELECT 'request_received' AS kind, item_name, requested_at AS created_at
                FROM public.v_request_details
                WHERE owner_id = %s
                UNION ALL
                SELECT 'request_accepted' AS kind, item_name, updated_at AS created_at
                FROM public.v_request_details
                WHERE requester_id = %s AND request_status = 'Accepted'
                UNION ALL
                SELECT 'handover_completed' AS kind, item_name, completed_at AS created_at
                FROM public.v_transaction_details
                WHERE (giver_id = %s OR receiver_id = %s) AND transaction_status = 'Completed'
                ORDER BY created_at DESC NULLS LAST
                LIMIT 6
                """,
                (uid, uid, uid, uid),
            )
            activity = [
                {
                    "kind": r["kind"],
                    "item_name": r["item_name"],
                    "created_at": r["created_at"].isoformat() if r["created_at"] else None,
                }
                for r in cur.fetchall()
            ]

        return jsonify({
            "success": True,
            "user": user,
            "stats": stats,
            "recent_activity": activity,
        }), 200
    except Exception:
        return error_response("Unable to load dashboard summary", 500)


# ---------------------------------------------------------------------
# ADMIN ENDPOINTS (Student 3 — re-checks role from DB)
# ---------------------------------------------------------------------

@app.route("/api/admin/summary", methods=["GET"])
@require_admin
def admin_summary(_admin):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM public.users) AS total_users,
                    (SELECT COUNT(*) FROM public.users WHERE account_status = 'active') AS active_users,
                    (SELECT COUNT(*) FROM public.users WHERE account_status = 'inactive') AS inactive_users,
                    (SELECT COUNT(*) FROM public.users WHERE account_status = 'suspended') AS suspended_users,
                    (SELECT COUNT(*) FROM public.users WHERE role = 'admin') AS total_admins,
                    (SELECT COUNT(*) FROM public.items) AS total_items,
                    (SELECT COUNT(*) FROM public.listings) AS total_listings,
                    (SELECT COUNT(*) FROM public.listings WHERE listing_type = 'Donation') AS total_donations,
                    (SELECT COUNT(*) FROM public.listings WHERE listing_type = 'Exchange') AS total_exchanges,
                    (SELECT COUNT(*) FROM public.listings WHERE status = 'Available') AS available_listings,
                    (SELECT COUNT(*) FROM public.listings WHERE status = 'Reserved') AS reserved_listings,
                    (SELECT COUNT(*) FROM public.listings WHERE status = 'Completed') AS completed_listings,
                    (SELECT COUNT(*) FROM public.listings WHERE status = 'Removed') AS removed_listings,
                    (SELECT COUNT(*) FROM public.requests) AS total_requests,
                    (SELECT COUNT(*) FROM public.requests WHERE status = 'Pending') AS pending_requests,
                    (SELECT COUNT(*) FROM public.transactions) AS total_transactions,
                    (SELECT COUNT(*) FROM public.transactions WHERE status = 'Pending') AS pending_transactions,
                    (SELECT COUNT(*) FROM public.transactions WHERE status = 'Confirmed') AS confirmed_transactions,
                    (SELECT COUNT(*) FROM public.transactions WHERE status = 'Completed') AS completed_transactions,
                    (SELECT COUNT(*) FROM public.transactions WHERE status = 'Cancelled') AS cancelled_transactions,
                    (SELECT COUNT(*) FROM public.reviews) AS total_reviews
                """
            )
            summary = cur.fetchone()
        return jsonify({"success": True, "summary": summary}), 200
    except Exception:
        return error_response("Unable to load admin summary", 500)


@app.route("/api/admin/users", methods=["GET"])
@require_admin
def admin_users(_admin):
    search = request.args.get("q", "").strip()
    sql = [
        """
        SELECT u.user_id, u.full_name, u.email, u.phone, u.location,
               u.role, u.account_status, u.created_at AS joined_at,
               (SELECT COUNT(*) FROM public.items i
                JOIN public.listings l ON l.item_id = i.item_id
                WHERE i.user_id = u.user_id) AS listing_count
        FROM public.users u
        """
    ]
    params = []
    if search:
        pattern = f"%{escape_like(search)}%"
        sql.append("WHERE u.full_name ILIKE %s ESCAPE '\\' OR u.email ILIKE %s ESCAPE '\\'")
        params.extend([pattern, pattern])
    sql.append("ORDER BY u.created_at DESC, u.user_id DESC")

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(" ".join(sql), params)
            users = [
                {
                    **r,
                    "joined_at": r["joined_at"].isoformat() if r["joined_at"] else None,
                }
                for r in cur.fetchall()
            ]
        return jsonify({"success": True, "users": users}), 200
    except Exception:
        return error_response("Unable to load users", 500)


@app.route("/api/admin/users/<int:user_id>/status", methods=["PATCH"])
@require_admin
def admin_update_user_status(admin, user_id):
    data = request.get_json(silent=True) or {}
    new_status = data.get("account_status")
    if new_status not in ACCOUNT_STATUSES:
        return error_response("Invalid account status", 400)
    if user_id == admin["user_id"] and new_status != "active":
        return error_response("Admins cannot suspend or deactivate their own account", 400)

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                UPDATE public.users
                SET account_status = %s
                WHERE user_id = %s
                RETURNING user_id, full_name, email, role, account_status
                """,
                (new_status, user_id),
            )
            updated = cur.fetchone()
            if not updated:
                return error_response("User not found", 404)
        return jsonify({
            "success": True,
            "message": f"Account status updated to {new_status}",
            "user": updated,
        }), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to update account status")


@app.route("/api/admin/listings", methods=["GET"])
@require_admin
def admin_listings(_admin):
    search = request.args.get("q", "").strip()
    status_filter = request.args.get("status", "").strip()
    sql = ["SELECT * FROM public.v_listing_details WHERE 1=1"]
    params = []

    if status_filter:
        if status_filter not in LISTING_STATUSES:
            return error_response("Invalid status filter", 400)
        sql.append("AND listing_status = %s")
        params.append(status_filter)

    if search:
        pattern = f"%{escape_like(search)}%"
        sql.append("AND (item_name ILIKE %s ESCAPE '\\' OR owner_name ILIKE %s ESCAPE '\\')")
        params.extend([pattern, pattern])

    sql.append("ORDER BY listed_at DESC, listing_id DESC")

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(" ".join(sql), params)
            listings = [_serialize_listing(r) for r in cur.fetchall()]
        return jsonify({"success": True, "listings": listings}), 200
    except Exception:
        return error_response("Unable to load listings", 500)


@app.route("/api/admin/listings/<int:listing_id>", methods=["PATCH"])
@require_admin
def admin_update_listing(_admin, listing_id):
    data = request.get_json(silent=True) or {}
    new_status = data.get("status")
    if new_status not in ("Removed", "Available"):
        return error_response("Admin can only set listing status to Removed or Available", 400)

    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute(
                """
                UPDATE public.listings
                SET status = %s
                WHERE listing_id = %s
                RETURNING listing_id, status
                """,
                (new_status, listing_id),
            )
            updated = cur.fetchone()
            if not updated:
                return error_response("Listing not found", 404)
        return jsonify({
            "success": True,
            "message": f"Listing status updated to {new_status}",
            "listing": updated,
        }), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to update listing status")


@app.route("/api/admin/requests", methods=["GET"])
@require_admin
def admin_requests(_admin):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute("SELECT * FROM public.v_request_details ORDER BY requested_at DESC")
            rows = [
                {
                    **r,
                    "requested_at": r["requested_at"].isoformat() if r["requested_at"] else None,
                    "updated_at": r["updated_at"].isoformat() if r["updated_at"] else None,
                }
                for r in cur.fetchall()
            ]
        return jsonify({"success": True, "requests": rows}), 200
    except Exception:
        return error_response("Unable to load requests", 500)


@app.route("/api/admin/transactions", methods=["GET"])
@require_admin
def admin_transactions(_admin):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute("SELECT * FROM public.v_transaction_details ORDER BY transaction_date DESC")
            rows = [
                {
                    **r,
                    "transaction_date": r["transaction_date"].isoformat() if r["transaction_date"] else None,
                    "owner_confirmed_at": r["owner_confirmed_at"].isoformat() if r["owner_confirmed_at"] else None,
                    "requester_confirmed_at": r["requester_confirmed_at"].isoformat() if r["requester_confirmed_at"] else None,
                    "completed_at": r["completed_at"].isoformat() if r["completed_at"] else None,
                }
                for r in cur.fetchall()
            ]
        return jsonify({"success": True, "transactions": rows}), 200
    except Exception:
        return error_response("Unable to load transactions", 500)


@app.route("/api/admin/reviews", methods=["GET"])
@require_admin
def admin_reviews(_admin):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute("SELECT * FROM public.v_review_details ORDER BY created_at DESC")
            rows = [
                {
                    **r,
                    "created_at": r["created_at"].isoformat() if r["created_at"] else None,
                }
                for r in cur.fetchall()
            ]
        return jsonify({"success": True, "reviews": rows}), 200
    except Exception:
        return error_response("Unable to load reviews", 500)


# ---------------------------------------------------------------------
# REPORTING: Materialized Views & Stored Procedures (Files 08 & 09)
# ---------------------------------------------------------------------

@app.route("/api/admin/reports/refresh", methods=["POST"])
@require_admin
def admin_refresh_reports(_admin):
    try:
        with get_cursor() as cur:
            cur.execute("CALL public.sp_refresh_reusehub_materialized_views()")
        return jsonify({"success": True, "message": "Materialized views refreshed"}), 200
    except PsycopgError as exc:
        return pg_error_response(exc, "Unable to refresh reports")


@app.route("/api/admin/reports/monthly-transactions", methods=["GET"])
@require_admin
def admin_monthly_report(_admin):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute("CALL public.sp_generate_monthly_transaction_report('monthly_report')")
            cur.execute("FETCH ALL FROM monthly_report")
            rows = [
                {
                    **r,
                    "transaction_month": r["transaction_month"].isoformat() if r["transaction_month"] else None,
                }
                for r in cur.fetchall()
            ]
        return jsonify({"success": True, "report": rows}), 200
    except Exception:
        return error_response("Unable to generate monthly transaction report", 500)


@app.route("/api/admin/reports/categories", methods=["GET"])
@require_admin
def admin_category_report(_admin):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute("CALL public.sp_generate_category_report('category_report')")
            cur.execute("FETCH ALL FROM category_report")
            rows = cur.fetchall()
        return jsonify({"success": True, "report": rows}), 200
    except Exception:
        return error_response("Unable to generate category report", 500)


@app.route("/api/admin/reports/user-activity", methods=["GET"])
@require_admin
def admin_user_activity_report(_admin):
    try:
        with get_cursor(dict_cursor=True) as cur:
            cur.execute("CALL public.sp_generate_user_activity_report('user_activity_report')")
            cur.execute("FETCH ALL FROM user_activity_report")
            rows = cur.fetchall()
        return jsonify({"success": True, "report": rows}), 200
    except Exception:
        return error_response("Unable to generate user activity report", 500)


if __name__ == "__main__":
    app.run(debug=os.getenv("FLASK_DEBUG", "false").lower() == "true", port=int(os.getenv("PORT", "5000")))
