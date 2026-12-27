
import os

from flask import Flask, jsonify, request, send_from_directory
from config.db import get_db_connection
from werkzeug.security import generate_password_hash, check_password_hash
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
from psycopg2.errors import UniqueViolation

app = Flask(__name__)

# Project and frontend directory paths
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")


# Allow the local frontend to communicate with Flask
@app.after_request
def add_cors_headers(response):
    allowed_origins = [
        "http://127.0.0.1:5000",
        "http://localhost:5000",
        "http://127.0.0.1:5500",
        "http://localhost:5500"
    ]

    origin = request.headers.get("Origin")

    if origin in allowed_origins:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"

    return response


CONDITIONS = ["New", "Like New", "Good", "Fair"]
LISTING_TYPES = ["Donation", "Exchange"]
LISTING_STATUSES = ["Available", "Reserved", "Completed", "Removed"]


def get_serializer():
    secret = os.getenv("SECRET_KEY")

    if not secret:
        raise RuntimeError("SECRET_KEY is not configured")

    return URLSafeTimedSerializer(secret)


def get_authenticated_user():
    header = request.headers.get("Authorization", "")

    if not header.startswith("Bearer "):
        return None

    token = header.split(" ", 1)[1].strip()

    try:
        token_data = get_serializer().loads(
            token,
            max_age=86400
        )
    except (BadSignature, SignatureExpired, RuntimeError) as exc:
        print("TOKEN VERIFICATION ERROR:", type(exc).__name__)
        return None

    conn = None
    cur = None

    try:
        conn = get_db_connection()
        cur = conn.cursor()

        cur.execute("""
            SELECT user_id, full_name, email, phone, location,
                   profile_image, role, created_at, account_status
            FROM public.users
            WHERE user_id = %s
        """, (token_data.get("user_id"),))

        user = cur.fetchone()

        # Correct index: account_status is user[8]
        if not user or user[8] != "active":
            return None

        return {
            "user_id": user[0],
            "full_name": user[1],
            "email": user[2],
            "phone": user[3],
            "location": user[4],
            "profile_image": user[5],
            "role": user[6],
            "joined_at": user[7].isoformat() if user[7] else None
        }

    finally:
        if cur:
            cur.close()
        if conn:
            conn.close()


def error_response(message, status):
    return jsonify({
        "success": False,
        "message": message
    }), status


# FRONTEND ROUTES

@app.route("/", methods=["GET"])
def home():
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/<path:filename>", methods=["GET"])
def serve_frontend_files(filename):
    return send_from_directory(FRONTEND_DIR, filename)


# BACKEND HEALTH ROUTES

@app.route("/api/health", methods=["GET"])
def health_check():
    return jsonify({
        "success": True,
        "message": "ReUseHub API is healthy"
    }), 200


@app.route("/api/health/database", methods=["GET"])
def database_health_check():
    conn = None
    cur = None

    try:
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("SELECT 1")

        return jsonify({
            "success": True,
            "database": "connected",
            "message": "ReUseHub database connection is healthy"
        }), 200

    except Exception:
        return error_response("Database connection failed", 503)

    finally:
        if cur:
            cur.close()
        if conn:
            conn.close()


# AUTHENTICATION

@app.route("/api/auth/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}

    full_name = str(data.get("full_name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    phone = str(data.get("phone", "")).strip() or None
    password = data.get("password", "")

    if not full_name or not email or not password:
        return error_response(
            "Full name, email and password are required", 400
        )

    if not 2 <= len(full_name) <= 100:
        return error_response("Invalid full name length", 400)

    if "@" not in email or "." not in email:
        return error_response("Please enter a valid email", 400)

    if not isinstance(password, str) or len(password) < 8:
        return error_response(
            "Password must contain at least 8 characters", 400
        )

    if phone and len(phone) > 30:
        return error_response("Phone number is too long", 400)

    conn = None
    cur = None

    try:
        conn = get_db_connection()
        cur = conn.cursor()

        cur.execute("""
            INSERT INTO public.users
                (full_name, email, phone, password_hash)
            VALUES (%s, %s, %s, %s)
            RETURNING user_id, full_name, email, phone, role,
                      account_status, created_at
        """, (
            full_name,
            email,
            phone,
            generate_password_hash(password)
        ))

        user = cur.fetchone()
        conn.commit()

        return jsonify({
            "success": True,
            "message": "Registration successful",
            "user": {
                "user_id": user[0],
                "full_name": user[1],
                "email": user[2],
                "phone": user[3],
                "role": user[4],
                "account_status": user[5],
                "created_at": user[6].isoformat()
            }
        }), 201

    except UniqueViolation:
        if conn:
            conn.rollback()

        return error_response(
            "Email address is already registered", 409
        )

    except Exception:
        if conn:
            conn.rollback()

        return error_response("Registration failed", 500)

    finally:
        if cur:
            cur.close()
        if conn:
            conn.close()


@app.route("/api/auth/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}

    email = str(data.get("email", "")).strip().lower()
    password = data.get("password", "")
    login_as = data.get("login_as")

    if not email or not password:
        return error_response("Email and password are required", 400)

    if login_as and login_as not in ("user", "admin"):
        return error_response("Invalid login role", 400)

    conn = get_db_connection()
    cur = conn.cursor()

    try:
        cur.execute("""
            SELECT user_id, full_name, email, password_hash,
                   role, account_status
            FROM public.users
            WHERE email = %s
        """, (email,))

        user = cur.fetchone()

        if not user or not check_password_hash(user[3], password):
            return error_response("Invalid email or password", 401)

        if user[5] != "active":
            return error_response("Your account is not active", 403)

        if login_as and login_as != user[4]:
            return error_response("Unauthorized login role", 403)

        secret = os.getenv("SECRET_KEY")

        if not secret:
            return error_response(
                "Server authentication is not configured", 500
            )

        token = URLSafeTimedSerializer(secret).dumps({
            "user_id": user[0],
            "role": user[4]
        })

        return jsonify({
            "success": True,
            "message": "Login successful",
            "token": token,
            "user": {
                "user_id": user[0],
                "full_name": user[1],
                "email": user[2],
                "role": user[4]
            }
        }), 200

    finally:
        cur.close()
        conn.close()


# USER PROFILE

@app.route("/api/users/me", methods=["GET"])
def get_my_profile():
    try:
        user = get_authenticated_user()

        if not user:
            return error_response("Authentication required", 401)

        return jsonify({
            "success": True,
            "user": user
        }), 200

    except Exception:
        return error_response("Unable to retrieve profile", 500)


@app.route("/api/users/me", methods=["PUT"])
def update_my_profile():
    data = request.get_json(silent=True) or {}

    try:
        user = get_authenticated_user()

        if not user:
            return error_response("Authentication required", 401)

        allowed = [
            "full_name",
            "phone",
            "location",
            "profile_image"
        ]

        updates = {
            key: data[key]
            for key in allowed
            if key in data
        }

        if not updates:
            return error_response(
                "No valid profile fields provided", 400
            )

        if "full_name" in updates:
            if not isinstance(updates["full_name"], str):
                return error_response("Invalid full name", 400)

            updates["full_name"] = updates["full_name"].strip()

            if not 2 <= len(updates["full_name"]) <= 100:
                return error_response("Invalid full name length", 400)

        limits = {
            "phone": 30,
            "location": 120,
            "profile_image": 500
        }

        for field, maximum in limits.items():
            if field in updates and updates[field] is not None:
                if len(str(updates[field])) > maximum:
                    return error_response(field + " is too long", 400)

        assignments = ", ".join(
            field + " = %s" for field in updates
        )

        conn = get_db_connection()
        cur = conn.cursor()

        try:
            cur.execute(
                "UPDATE public.users SET " + assignments +
                " WHERE user_id = %s",
                list(updates.values()) + [user["user_id"]]
            )

            conn.commit()

        finally:
            cur.close()
            conn.close()

        return jsonify({
            "success": True,
            "message": "Profile updated successfully"
        }), 200

    except Exception:
        return error_response("Unable to update profile", 500)


# CATEGORIES

@app.route("/api/categories", methods=["GET"])
def get_categories():
    conn = get_db_connection()
    cur = conn.cursor()

    try:
        cur.execute("""
            SELECT category_id, category_name, description
            FROM public.categories
            ORDER BY category_id
        """)

        categories = [
            {
                "category_id": row[0],
                "category_name": row[1],
                "description": row[2]
            }
            for row in cur.fetchall()
        ]

        return jsonify({
            "success": True,
            "categories": categories
        }), 200

    finally:
        cur.close()
        conn.close()


# ITEMS

@app.route("/api/items", methods=["POST"])
def create_item():
    user = get_authenticated_user()

    if not user:
        return error_response("Authentication required", 401)

    data = request.get_json(silent=True) or {}

    item_name = str(data.get("item_name", "")).strip()
    description = data.get("description")
    category_id = data.get("category_id")
    condition = data.get("condition")
    image_url = data.get("image_url")

    if not item_name or not category_id or not condition:
        return error_response(
            "Item name, category and condition are required", 400
        )

    if len(item_name) > 100 or condition not in CONDITIONS:
        return error_response("Invalid item name or condition", 400)

    try:
        category_id = int(category_id)

    except (ValueError, TypeError):
        return error_response("Invalid category ID", 400)

    conn = get_db_connection()
    cur = conn.cursor()

    try:
        cur.execute("""
            INSERT INTO public.items
                (user_id, category_id, item_name, description,
                 condition, image_url)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING item_id, user_id, category_id, item_name,
                      description, condition, image_url, created_at
        """, (
            user["user_id"],
            category_id,
            item_name,
            description,
            condition,
            image_url
        ))

        item = cur.fetchone()
        conn.commit()

        return jsonify({
            "success": True,
            "message": "Item created successfully",
            "item": {
                "item_id": item[0],
                "user_id": item[1],
                "category_id": item[2],
                "item_name": item[3],
                "description": item[4],
                "condition": item[5],
                "image_url": item[6],
                "created_at": item[7].isoformat()
            }
        }), 201

    except Exception:
        conn.rollback()

        return error_response(
            "Unable to create item. Check category ID.", 400
        )

    finally:
        cur.close()
        conn.close()


@app.route("/api/items/mine", methods=["GET"])
def get_my_items():
    user = get_authenticated_user()

    if not user:
        return error_response("Authentication required", 401)

    conn = get_db_connection()
    cur = conn.cursor()

    try:
        cur.execute("""
            SELECT item_id, category_id, item_name, description,
                   condition, image_url, created_at
            FROM public.items
            WHERE user_id = %s
            ORDER BY created_at DESC
        """, (user["user_id"],))

        items = [
            {
                "item_id": r[0],
                "category_id": r[1],
                "item_name": r[2],
                "description": r[3],
                "condition": r[4],
                "image_url": r[5],
                "created_at": r[6].isoformat()
            }
            for r in cur.fetchall()
        ]

        return jsonify({
            "success": True,
            "items": items
        }), 200

    finally:
        cur.close()
        conn.close()


@app.route("/api/items/<int:item_id>", methods=["PUT"])
def update_item(item_id):
    user = get_authenticated_user()

    if not user:
        return error_response("Authentication required", 401)

    data = request.get_json(silent=True) or {}

    allowed = [
        "category_id",
        "item_name",
        "description",
        "condition",
        "image_url"
    ]

    updates = {
        key: data[key]
        for key in allowed
        if key in data
    }

    if not updates:
        return error_response("No valid item fields provided", 400)

    if "condition" in updates and updates["condition"] not in CONDITIONS:
        return error_response("Invalid item condition", 400)

    if "item_name" in updates:
        if not isinstance(updates["item_name"], str):
            return error_response("Invalid item name", 400)

        updates["item_name"] = updates["item_name"].strip()

        if not updates["item_name"] or len(updates["item_name"]) > 100:
            return error_response("Invalid item name", 400)

    if "category_id" in updates:
        try:
            updates["category_id"] = int(updates["category_id"])

        except (ValueError, TypeError):
            return error_response("Invalid category ID", 400)

    conn = get_db_connection()
    cur = conn.cursor()

    try:
        assignments = ", ".join(
            field + " = %s" for field in updates
        )

        cur.execute(
            "UPDATE public.items SET " + assignments +
            " WHERE item_id = %s AND user_id = %s RETURNING item_id",
            list(updates.values()) + [item_id, user["user_id"]]
        )

        if not cur.fetchone():
            conn.rollback()

            return error_response(
                "Item not found or not owned by you", 404
            )

        conn.commit()

        return jsonify({
            "success": True,
            "message": "Item updated successfully"
        }), 200

    except Exception:
        conn.rollback()

        return error_response("Unable to update item", 400)

    finally:
        cur.close()
        conn.close()


# LISTINGS

@app.route("/api/listings", methods=["POST"])
def create_listing():
    user = get_authenticated_user()

    if not user:
        return error_response("Authentication required", 401)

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
        if (
            not isinstance(exchange_preferences, str)
            or not exchange_preferences.strip()
        ):
            return error_response(
                "Exchange preferences are required", 400
            )

        exchange_preferences = exchange_preferences.strip()

    else:
        exchange_preferences = None

    conn = get_db_connection()
    cur = conn.cursor()

    try:
        cur.execute("""
            SELECT user_id FROM public.items
            WHERE item_id = %s
        """, (item_id,))

        item = cur.fetchone()

        if not item or item[0] != user["user_id"]:
            return error_response(
                "Item not found or not owned by you", 403
            )

        cur.execute("""
            INSERT INTO public.listings
                (item_id, listing_type, exchange_preferences, location)
            VALUES (%s, %s, %s, %s)
            RETURNING listing_id, item_id, listing_type,
                      exchange_preferences, location, status, listed_at
        """, (
            item_id,
            listing_type,
            exchange_preferences,
            location
        ))

        listing = cur.fetchone()
        conn.commit()

        return jsonify({
            "success": True,
            "message": "Listing created successfully",
            "listing": {
                "listing_id": listing[0],
                "item_id": listing[1],
                "listing_type": listing[2],
                "exchange_preferences": listing[3],
                "location": listing[4],
                "status": listing[5],
                "listed_at": listing[6].isoformat()
            }
        }), 201

    except UniqueViolation:
        conn.rollback()

        return error_response(
            "This item already has a listing", 409
        )

    except Exception:
        conn.rollback()

        return error_response("Unable to create listing", 400)

    finally:
        cur.close()
        conn.close()


@app.route("/api/listings", methods=["GET"])
def get_listings():
    category_id = request.args.get("category_id")
    condition = request.args.get("condition")
    listing_type = request.args.get("type")
    location = request.args.get("location")
    search = request.args.get("q")

    query = """
        SELECT l.listing_id, l.item_id, l.listing_type,
               l.exchange_preferences, l.location, l.status,
               l.listed_at, i.item_name, i.description,
               i.condition, i.image_url, i.category_id,
               c.category_name, i.user_id
        FROM public.listings l
        JOIN public.items i ON l.item_id = i.item_id
        JOIN public.categories c ON i.category_id = c.category_id
        WHERE l.status = 'Available'
    """

    params = []

    if category_id:
        try:
            category_id = int(category_id)

        except ValueError:
            return error_response(
                "Invalid category ID filter", 400
            )

        query += " AND i.category_id = %s"
        params.append(category_id)

    if condition:
        if condition not in CONDITIONS:
            return error_response(
                "Invalid condition filter", 400
            )

        query += " AND i.condition = %s"
        params.append(condition)

    if listing_type:
        if listing_type not in LISTING_TYPES:
            return error_response(
                "Invalid listing type filter", 400
            )

        query += " AND l.listing_type = %s"
        params.append(listing_type)

    if location:
        query += " AND l.location ILIKE %s"
        params.append("%" + location + "%")

    if search:
        query += """
            AND (i.item_name ILIKE %s OR i.description ILIKE %s)
        """

        params.extend([
            "%" + search + "%",
            "%" + search + "%"
        ])

    query += " ORDER BY l.listed_at DESC"

    conn = get_db_connection()
    cur = conn.cursor()

    try:
        cur.execute(query, params)

        listings = [
            {
                "listing_id": r[0],
                "item_id": r[1],
                "listing_type": r[2],
                "exchange_preferences": r[3],
                "location": r[4],
                "status": r[5],
                "listed_at": r[6].isoformat(),
                "item_name": r[7],
                "description": r[8],
                "condition": r[9],
                "image_url": r[10],
                "category_id": r[11],
                "category_name": r[12],
                "owner_user_id": r[13]
            }
            for r in cur.fetchall()
        ]

        return jsonify({
            "success": True,
            "count": len(listings),
            "listings": listings
        }), 200

    finally:
        cur.close()
        conn.close()


@app.route("/api/listings/mine", methods=["GET"])
def get_my_listings():
    user = get_authenticated_user()

    if not user:
        return error_response("Authentication required", 401)

    conn = get_db_connection()
    cur = conn.cursor()

    try:
        cur.execute("""
            SELECT l.listing_id, l.item_id, l.listing_type,
                   l.exchange_preferences, l.location, l.status,
                   l.listed_at, i.item_name, i.description,
                   i.condition, i.image_url, i.category_id,
                   c.category_name, i.user_id
            FROM public.listings l
            JOIN public.items i ON l.item_id = i.item_id
            JOIN public.categories c ON i.category_id = c.category_id
            WHERE i.user_id = %s
            ORDER BY l.listed_at DESC
        """, (user["user_id"],))

        listings = [
            {
                "listing_id": r[0],
                "item_id": r[1],
                "listing_type": r[2],
                "exchange_preferences": r[3],
                "location": r[4],
                "status": r[5],
                "listed_at": r[6].isoformat(),
                "item_name": r[7],
                "description": r[8],
                "condition": r[9],
                "image_url": r[10],
                "category_id": r[11],
                "category_name": r[12],
                "owner_user_id": r[13]
            }
            for r in cur.fetchall()
        ]

        return jsonify({
            "success": True,
            "count": len(listings),
            "listings": listings
        }), 200

    finally:
        cur.close()
        conn.close()


@app.route("/api/listings/<int:listing_id>", methods=["GET"])
def get_listing(listing_id):
    conn = get_db_connection()
    cur = conn.cursor()

    try:
        cur.execute("""
            SELECT l.listing_id, l.item_id, l.listing_type,
                   l.exchange_preferences, l.location, l.status,
                   l.listed_at, i.item_name, i.description,
                   i.condition, i.image_url, i.category_id,
                   c.category_name, i.user_id
            FROM public.listings l
            JOIN public.items i ON l.item_id = i.item_id
            JOIN public.categories c ON i.category_id = c.category_id
            WHERE l.listing_id = %s
        """, (listing_id,))

        r = cur.fetchone()

        if not r:
            return error_response("Listing not found", 404)

        return jsonify({
            "success": True,
            "listing": {
                "listing_id": r[0],
                "item_id": r[1],
                "listing_type": r[2],
                "exchange_preferences": r[3],
                "location": r[4],
                "status": r[5],
                "listed_at": r[6].isoformat(),
                "item_name": r[7],
                "description": r[8],
                "condition": r[9],
                "image_url": r[10],
                "category_id": r[11],
                "category_name": r[12],
                "owner_user_id": r[13]
            }
        }), 200

    finally:
        cur.close()
        conn.close()


@app.route("/api/listings/<int:listing_id>", methods=["PATCH"])
def update_listing(listing_id):
    user = get_authenticated_user()

    if not user:
        return error_response("Authentication required", 401)

    data = request.get_json(silent=True) or {}

    allowed_fields = {
        "status",
        "location",
        "exchange_preferences"
    }

    if not data or not set(data.keys()).issubset(allowed_fields):
        return error_response(
            "Invalid listing update fields", 400
        )

    updates = {}

    if "status" in data:
        status = data["status"]

        if status not in LISTING_STATUSES:
            return error_response(
                "Invalid listing status", 400
            )

        updates["status"] = status

    if "location" in data:
        location = data["location"]

        if not isinstance(location, str) or not location.strip():
            return error_response(
                "Location cannot be empty", 400
            )

        if len(location.strip()) > 120:
            return error_response(
                "Location is too long", 400
            )

        updates["location"] = location.strip()

    if "exchange_preferences" in data:
        preferences = data["exchange_preferences"]

        if preferences is not None and not isinstance(preferences, str):
            return error_response(
                "Invalid exchange preferences", 400
            )

        updates["exchange_preferences"] = (
            preferences.strip() if preferences else None
        )

    if not updates:
        return error_response(
            "No valid fields to update", 400
        )

    conn = get_db_connection()
    cur = conn.cursor()

    try:
        cur.execute("""
            SELECT l.listing_type, l.exchange_preferences
            FROM public.listings l
            JOIN public.items i ON i.item_id = l.item_id
            WHERE l.listing_id = %s AND i.user_id = %s
        """, (listing_id, user["user_id"]))

        existing = cur.fetchone()

        if not existing:
            return error_response(
                "Listing not found or not owned by you", 404
            )

        listing_type = existing[0]
        current_preferences = existing[1]

        if listing_type == "Donation":
            if updates.get("exchange_preferences") is not None:
                return error_response(
                    "Donation listings cannot have exchange preferences",
                    400
                )

        if listing_type == "Exchange":
            final_preferences = updates.get(
                "exchange_preferences",
                current_preferences
            )

            if not final_preferences:
                return error_response(
                    "Exchange preferences cannot be empty", 400
                )

        fields = list(updates.keys())

        assignments = ", ".join(
            field + " = %s" for field in fields
        )

        cur.execute("""
            UPDATE public.listings
            SET """ + assignments + """
            WHERE listing_id = %s
            RETURNING listing_id, listing_type, status, location,
                      exchange_preferences
        """, list(updates.values()) + [listing_id])

        result = cur.fetchone()
        conn.commit()

        return jsonify({
            "success": True,
            "message": "Listing updated successfully",
            "listing": {
                "listing_id": result[0],
                "listing_type": result[1],
                "status": result[2],
                "location": result[3],
                "exchange_preferences": result[4]
            }
        }), 200

    except Exception:
        conn.rollback()

        return error_response(
            "Unable to update listing", 400
        )

    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    app.run(debug=True, port=5000)
