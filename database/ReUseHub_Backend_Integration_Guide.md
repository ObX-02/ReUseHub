# ReUseHub — Backend Integration Guide and Frontend Handover

For: Student 2 (auth, profiles, items, listings, search), Student 3 (requests, transactions, reviews, admin), Student 4(frontend).
Database: `re_use_hub_db`, PostgreSQL 18.6, Port 5432. Full column definitions: `ReUseHub_Database_Documentation.md`, section 6.


> **Database status:** SQL scripts 01–07 have been executed successfully against PostgreSQL 18.6. The automated test suite passed all 66 checks (66 PASS, 0 FAIL). All six relationship-query sections and five database views were also verified. The database is ready for backend integration. The Python code examples in this guide are reference examples and still need to be integrated and tested within the backend application.


## 1. Rules of the shared database

1. **One database, one application login.** Both backend developers connect to the same `re_use_hub_db` with the application role `reuse_app`, each with their own local `.env`. Nobody creates a second database.
2. **The schema is the single source of truth.** Use the exact table/column names and status values in section 4. Do not rename, add or drop columns. Ask Student 1 for schema changes; they are made in the SQL files, not by hand in pgAdmin.
3. **Use the workflow functions** (section 5) for accept, reject, cancel, confirm and complete. Do not re-implement those steps with separate `UPDATE`s.
4. **Authorization comes from the server, never from the request body.** The acting user id is taken from the verified session/JWT. Admin rights are checked against `users.role` in the database.
5. **Parameterized SQL only** (`%s` / `:name` placeholders). No string concatenation of user input.
6. `reuse_app` cannot `DELETE` or change the schema. Retire data with statuses (`Removed`, `Cancelled`, `inactive`, …).

## 2. Setup

```text
# .env  (never commit; add to .gitignore)
DB_HOST=localhost
DB_PORT=5432
DB_NAME=re_use_hub_db
DB_USER=reuse_app
DB_PASSWORD=<your local password>
SECRET_KEY=<random value>
```
Commit a `.env.example` with the same keys and empty values. Install: `pip install flask psycopg2-binary python-dotenv werkzeug` (add `sqlalchemy` if you use it).

The DBA creates the application role once (see `01_create_database.sql`) and executes the database scripts in the documented order. Files 03 and 07 configure permissions for the application role on tables and normal views. Permissions for materialized views and stored procedures must also be verified and granted where required before the backend uses them.

## 3. Connecting from Flask

### 3.1 psycopg2 with a connection pool (example)
```python
# db.py
import os
from contextlib import contextmanager
from dotenv import load_dotenv
from psycopg2.pool import ThreadedConnectionPool
from psycopg2.extras import RealDictCursor

load_dotenv()
_pool = ThreadedConnectionPool(
    minconn=1, maxconn=10,
    host=os.environ["DB_HOST"], port=os.environ["DB_PORT"],
    dbname=os.environ["DB_NAME"], user=os.environ["DB_USER"],
    password=os.environ["DB_PASSWORD"],
)

@contextmanager
def get_cursor():
    """One request = one transaction: commit on success, roll back on any error."""
    conn = _pool.getconn()
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            yield cur
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        _pool.putconn(conn)
```

### 3.2 SQLAlchemy configuration (alternative)
```python
# config.py
import os
from urllib.parse import quote_plus

def database_url() -> str:
    return (f"postgresql+psycopg2://{os.environ['DB_USER']}:{quote_plus(os.environ['DB_PASSWORD'])}"
            f"@{os.environ['DB_HOST']}:{os.environ['DB_PORT']}/{os.environ['DB_NAME']}")

# app.py
from sqlalchemy import create_engine, text
engine = create_engine(database_url(), pool_pre_ping=True)

with engine.begin() as conn:                      # begin() = automatic commit/rollback
    row = conn.execute(text("SELECT user_id FROM users WHERE email = :e"), {"e": "a@b.com"}).first()
```
Pick **one** approach per team (agree in advance) and share one `db.py`. If you use SQLAlchemy models, map them to the existing tables exactly (`__tablename__` and column names from section 4) and **never** call `create_all()` against this database.

## 4. Names and values contract

```python
# db_constants.py  — import from here; do not retype strings in routes
ROLE_USER, ROLE_ADMIN = "user", "admin"
ACCOUNT_STATUSES = ("active", "inactive", "suspended")
ITEM_CONDITIONS = ("New", "Like New", "Good", "Fair")
LISTING_TYPES = ("Donation", "Exchange")
LISTING_STATUSES = ("Available", "Reserved", "Completed", "Removed")
REQUEST_STATUSES = ("Pending", "Accepted", "Rejected", "Cancelled")
TRANSACTION_STATUSES = ("Pending", "Confirmed", "Completed", "Cancelled")
RATING_MIN, RATING_MAX = 1, 5
```
Values are **case-sensitive** (`'Pending'`, not `'pending'`; roles and account statuses are lower-case). Emails must be stored **lower-case** (`email.strip().lower()`), otherwise the CHECK rejects them.

| Table | Columns |
|---|---|
| users | user_id, full_name, email, password_hash, phone, location, profile_image, role, account_status, created_at, updated_at |
| categories | category_id, category_name, description, created_at |
| items | item_id, user_id, category_id, item_name, description, condition, image_url, created_at, updated_at |
| listings | listing_id, item_id, listing_type, exchange_preferences, location, status, listed_at, updated_at |
| requests | request_id, listing_id, requester_id, request_message, status, requested_at, updated_at |
|transactions | transaction_id, request_id, status, transaction_date, owner_confirmed_at, requester_confirmed_at, completed_at
| reviews | review_id, transaction_id, reviewer_id, reviewee_id, rating, comment, created_at |

Read-only views (file 07, shared joins): `v_listing_details`, `v_request_details`, `v_transaction_details`, `v_review_details`, `v_user_rating_summary`. `v_listing_details` deliberately omits the owner's e-mail and phone.

### Materialized Views and Stored Procedures

The database also provides five materialized views for reporting and summary data (file 08):

- `mv_user_rating_summary`
- `mv_category_listing_stats`
- `mv_platform_dashboard_summary`
- `mv_user_activity_summary`
- `mv_monthly_transaction_stats`

Four stored procedures are available in file 09:

- `sp_refresh_reusehub_materialized_views`
- `sp_generate_monthly_transaction_report`
- `sp_generate_category_report`
- `sp_generate_user_activity_report`

Reporting procedures that use REFCURSOR must be called and fetched within the same database transaction.

## 5. Workflow Functions

Call these functions with `SELECT function(...)` inside the request's transaction. The acting user's ID must come from the authenticated session/JWT, not directly from the request body.

| Function | Who may call | Effect | Returns |
|---|---|---|---|
| `accept_request(request_id, owner_id)` | Listing owner | Request → Accepted; other Pending requests for the listing → Rejected; listing → Reserved; a Pending transaction is created. | New `transaction_id` |
| `reject_request(request_id, owner_id)` | Listing owner | Pending request → Rejected; listing remains Available. | — |
| `cancel_request(request_id, requester_id)` | Requester | Pending request → Cancelled. | — |
| `confirm_transaction(transaction_id, user_id)` | Requester or owner | Records participant confirmation. First confirmation → Confirmed; second confirmation → Completed, with `completed_at` set and listing → Completed. | — |
| `cancel_transaction(transaction_id, user_id)` | Requester or owner | Pending/Confirmed transaction → Cancelled; request → Cancelled; Reserved listing → Available. | — |

**Important:** A separate `complete_transaction()` function is not required. `confirm_transaction()` automatically completes the transaction when both participants have confirmed.


### Error mapping (psycopg2: `e.pgcode`; SQLAlchemy: `e.orig.pgcode`)

| SQLSTATE | Meaning | Suggested HTTP |
|---|---|---|
| 23505 | duplicate (email, listing for item, request, review) | 409 Conflict |
| 23503 | Unknown foreign-key reference | 400 Bad Request (or 404 if the ID came from the URL) |
| 23001 | Delete blocked by RESTRICT constraint | 409 Conflict |
| 23514 | invalid value or forbidden action (own listing, not available, invalid status change, not a participant of review, review before completion) | 422 Unprocessable (use the exception message for a clear text) |
| 42501 | caller is not the owner/participant | 403 Forbidden |
| 55000 | wrong current status for this operation | 409 Conflict |
| P0002 | id does not exist | 404 Not Found |
| 23502 | missing required field | 400 Bad Request |


Validate input in the backend first for friendly messages; the database is the last line of defence.

## 6. API-to-database mapping

Owner: **S2** = Student 2, **S3** = Student 3. "Session user" = id from the verified token.

| Feature | Endpoint (suggested) | Owner | Database operation |
|---|---|---|---|
| Registration | `POST /api/auth/register` | S2 | Validate; `generate_password_hash`; `INSERT INTO users (full_name, email, password_hash, phone, location) VALUES (%s, lower(%s), %s, %s, %s) RETURNING user_id`. `23505` → "email already registered". Role/status use defaults (`user`, `active`); never accept them from the client |
| Login | `POST /api/auth/login` | S2 | `SELECT user_id, password_hash, role, account_status FROM users WHERE email = lower(%s)`; verify with `check_password_hash`; reject unless `account_status = 'active'`; issue token with `user_id` (re-read `role` from DB when authorizing admin routes) |
| View/update profile | `GET/PUT /api/users/me` | S2 | `SELECT user_id, full_name, email, phone, location, profile_image, role, created_at FROM users WHERE user_id = %s`; `UPDATE users SET full_name=%s, phone=%s, location=%s, profile_image=%s WHERE user_id = %s` (whitelist these columns only; never role/status/email-from-body without verification) |
| Public profile + rating | `GET /api/users/<id>` | S2/S3 | `SELECT * FROM v_user_rating_summary WHERE user_id = %s` + reviews from `v_review_details WHERE reviewee_id = %s ORDER BY created_at DESC` |
| List categories | `GET /api/categories` | S2 | `SELECT category_id, category_name FROM categories ORDER BY category_name` |
| Create item | `POST /api/items` | S2 | `INSERT INTO items (user_id, category_id, item_name, description, condition, image_url) VALUES (<session user>, ...)`. Owner always from session |
| Update my item | `PUT /api/items/<id>` | S2 | `UPDATE items SET ... WHERE item_id = %s AND user_id = <session user>`; 0 rows → 404/403 |
| My items | `GET /api/items/mine` | S2 | `SELECT i.*, l.listing_id, l.status FROM items i LEFT JOIN listings l ON l.item_id = i.item_id WHERE i.user_id = %s` |
| Publish listing | `POST /api/listings` | S2 | Check the item belongs to the session user, then `INSERT INTO listings (item_id, listing_type, exchange_preferences, location) VALUES (...) RETURNING listing_id` (status defaults to Available). `23505` → already published. For `Donation` send no preferences |
| Remove / re-publish listing | `PATCH /api/listings/<id>` | S2 | Owner only: `UPDATE listings SET status = 'Removed'` (Available → Removed; pending requests are auto-rejected) or `'Available'` (Removed → Available). Other transitions are rejected by the DB (`23514`) |
| Browse / search / filter | `GET /api/listings?q=&category_id=&condition=&type=&location=&page=` | S2 | Query `v_listing_details` with `listing_status = 'Available'` and only the supplied filters (section 7.2) |
| Listing detail | `GET /api/listings/<id>` | S2 | `SELECT * FROM v_listing_details WHERE listing_id = %s` |
| Create request | `POST /api/listings/<id>/requests` | S3 | `INSERT INTO requests (listing_id, requester_id, request_message) VALUES (%s, <session user>, %s) RETURNING request_id`. `23505` duplicate, `23514` own/unavailable listing or inactive account |
| Owner's incoming requests | `GET /api/requests/incoming` | S3 | `SELECT * FROM v_request_details WHERE owner_id = %s ORDER BY requested_at DESC` (optionally `AND request_status = 'Pending'`) |
| My requests | `GET /api/requests/mine` | S3 | `SELECT * FROM v_request_details WHERE requester_id = %s` |
| Accept request | `POST /api/requests/<id>/accept` | S3 | `SELECT accept_request(%s, <session user>)` → returns `transaction_id` |
| Reject request | `POST /api/requests/<id>/reject` | S3 | `SELECT reject_request(%s, <session user>)` |
| Cancel request | `POST /api/requests/<id>/cancel` | S3 | `SELECT cancel_request(%s, <session user>)` |
| Transaction creation | (part of accept) | S3 | Created inside `accept_request`; do not `INSERT INTO transactions` from the API |
| My transaction history | `GET /api/transactions/mine` | S3 | `SELECT * FROM v_transaction_details WHERE receiver_id = %s OR giver_id = %s ORDER BY transaction_date DESC` |
| Transaction detail | `GET /api/transactions/<id>` | S3 | same view `WHERE transaction_id = %s`; return 403 unless the session user is `giver_id`/`receiver_id` (or admin) |
| Confirm transaction | POST /api/transactions/<id>/confirm | S3 | SELECT confirm_transaction(%s, <session user>). The function records the caller's confirmation and automatically completes the transaction when both participants have confirmed. |
| Cancel transaction | `POST /api/transactions/<id>/cancel` | S3 | `SELECT cancel_transaction(%s, <session user>)` |
| Submit review | `POST /api/transactions/<id>/reviews` | S3 | Determine `reviewee_id` = the *other* participant from `v_transaction_details`, then `INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating, comment) VALUES (%s, <session user>, %s, %s, %s)`. `23514` = not completed / not a participant / bad rating; `23505` = already reviewed |
| Reviews on a profile | `GET /api/users/<id>/reviews` | S3 | `v_review_details WHERE reviewee_id = %s` |
| Admin: list users | `GET /api/admin/users` | S3 | `SELECT user_id, full_name, email, role, account_status, created_at FROM users ORDER BY created_at DESC` |
| Admin: change account status | `PATCH /api/admin/users/<id>/status` | S3 | `UPDATE users SET account_status = %s WHERE user_id = %s` (value from `ACCOUNT_STATUSES`; do not let an admin suspend their own account) |
| Admin: all listings / requests / transactions / reviews | `GET /api/admin/listings`, `/requests`, `/transactions`, `/reviews` | S3 | `v_listing_details`, `v_request_details`, `v_transaction_details`, `v_review_details`, paginated |
| Admin: platform activity | `GET /api/admin/summary` | S3 | Q14 and Q15 in `06_relationship_queries.sql` |

**Admin authorization:** a decorator re-reads `SELECT role, account_status FROM users WHERE user_id = %s` for the session user and allows the route only if `role = 'admin' AND account_status = 'active'`. Never trust a role sent by the frontend or stored only in a client-side token.


## 7. Backend Code Examples (Reference — Application Testing Pending)

### 7.1 Registration
```python
from werkzeug.security import generate_password_hash
from psycopg2 import errors

def register(full_name, email, password, phone=None, location=None):
    pw_hash = generate_password_hash(password)           # scrypt/pbkdf2 hash, ~100-160 chars
    try:
        with get_cursor() as cur:
            cur.execute(
                """INSERT INTO users (full_name, email, password_hash, phone, location)
                   VALUES (%s, lower(btrim(%s)), %s, %s, %s) RETURNING user_id""",
                (full_name.strip(), email, pw_hash, phone, location))
            return cur.fetchone()["user_id"]
    except errors.UniqueViolation:
        raise ValueError("Email already registered")      # -> HTTP 409
```

### 7.2 Search with optional filters (parameterized; only fixed SQL fragments are concatenated)
```python
def search_listings(q=None, category_id=None, condition=None, ltype=None, location=None,
                    limit=20, offset=0):
    sql = ["SELECT * FROM v_listing_details WHERE listing_status = 'Available'"]
    args = []
    if q:           sql.append("AND item_name ILIKE %s");        args.append(f"%{q}%")
    if category_id: sql.append("AND category_id = %s");          args.append(category_id)
    if condition:   sql.append("AND condition = %s");            args.append(condition)
    if ltype:       sql.append("AND listing_type = %s");         args.append(ltype)
    if location:    sql.append("AND lower(location) = lower(%s)"); args.append(location)
    sql.append("ORDER BY listed_at DESC LIMIT %s OFFSET %s");    args += [limit, offset]
    with get_cursor() as cur:
        cur.execute(" ".join(sql), args)
        return cur.fetchall()
```
Escape `%` and `_` in `q` if exact-literal matching matters; validate `condition` and `ltype` against `db_constants` first.

### 7.3 Accept a request (one atomic call)
```python
from psycopg2 import errors
def accept(request_id, session_user_id):
    try:
        with get_cursor() as cur:
            cur.execute("SELECT accept_request(%s, %s) AS transaction_id", (request_id, session_user_id))
            return cur.fetchone()["transaction_id"]
    except Exception as e:
        code = getattr(e, "pgcode", None)               # 42501 -> 403, 55000 -> 409, P0002 -> 404
        raise
```

### 7.4 Making seed accounts usable in development
Seed users have a non-login placeholder hash. For local testing only, set a password from an environment variable (do not hardcode it or commit it):
```python
# set_dev_passwords.py   usage: DEV_SEED_PASSWORD=... python set_dev_passwords.py
import os
from werkzeug.security import generate_password_hash
pw = generate_password_hash(os.environ["DEV_SEED_PASSWORD"])
with get_cursor() as cur:
    cur.execute("UPDATE users SET password_hash = %s WHERE email LIKE %s", (pw, "%@example.com"))
```
(Run as a role allowed to update users; admin account `admin@reusehub.example` is not matched by this pattern and should get its own value.)

## 8. Security checklist

- Passwords: only `generate_password_hash` output in `users.password_hash`; plain passwords never logged or stored.
- Parameterized queries everywhere; whitelist dynamic column names (there should be none) and validate enum values.
- Application login `reuse_app` has no `DELETE`, no DDL, is not a superuser; the owner/DBA account is never used by Flask.
- Credentials only in environment variables / `.env` (gitignored). Never in frontend code or in SQL files.
- Every endpoint derives the acting user from the verified token; every ownership/participant check also happens in the database through the workflow functions.
- Do not return `password_hash` or other users' email/phone in API responses unless needed (use `v_listing_details`, which omits them).
- Use HTTPS in deployment and `sslmode=require` for non-local database connections.
- **Backups:** scheduled `pg_dump -Fc -h <host> -U <owner> re_use_hub_db > re_use_hub_db_YYYYMMDD.dump` run with the owner role, stored encrypted and off the database machine, with a periodic restore test into a *scratch* database (never over `re_use_hub_db`). Restore with `pg_restore`. Backups contain personal data; restrict access.

## 9. Frontend handover (Student 4)

The frontend never talks to the database. It calls the Flask APIs and must use these exact values.

| UI element | Allowed values (case-sensitive) |
|---|---|
| Item condition dropdown | `New`, `Like New`, `Good`, `Fair` |
| Listing type toggle | `Donation`, `Exchange` |
| Listing status badge | `Available`, `Reserved`, `Completed`, `Removed` |
| Request status badge | `Pending`, `Accepted`, `Rejected`, `Cancelled` |
| Transaction status badge | `Pending`, `Confirmed`, `Completed`, `Cancelled` |
| Rating widget | integer 1–5 |
| Account status (admin) | `active`, `inactive`, `suspended` |

JSON field names should equal database column names (e.g. `item_name`, `listing_type`, `request_message`, `requested_at`, `owner_name`, `category_name`) so nobody invents a second vocabulary.

UI rules that mirror the database (the backend enforces them regardless):
- Show **Request** only when the listing is `Available` and the viewer is logged in and is not the owner.
- Show **Accept/Reject** only to the owner for `Pending` requests; show **Cancel** only to the requester for their `Pending` requests.
- After accepting, other requests for that listing become `Rejected` automatically; refresh the list.
- Show Confirm only to a participant who has not confirmed yet and only while the transaction is Pending or Confirmed. After    both participants confirm, the transaction becomes Completed automatically. Show Cancel only to participants while the transaction is Pending or Confirmed.
- Use owner_confirmed and requester_confirmed boolean fields to show each participant's confirmation state.
- Show **Review** only when the transaction is `Completed` and the viewer has not reviewed yet; a rating outside 1–5 is rejected.
- A user cannot request the same listing twice, and after a Rejected/Cancelled request cannot re-request it.
- Item images: the database stores only a path/URL string in `items.image_url` / `users.profile_image`; files are stored by the backend (upload handling is a backend task).
- Timestamps arrive in UTC (`timestamptz`); format them in the browser's time zone.
- Error handling: show the backend's message for HTTP 403/409/422 (see error mapping).

## 10. Team Coordination

- **Student 1 – Database Developer:** Responsible for database design, PostgreSQL schema, tables, relationships, constraints, SQL scripts, views, materialized views, stored procedures, and database documentation.
- **Student 2 – Backend Developer Part A:** Responsible for Flask setup, PostgreSQL connection, authentication, user profiles, items, listings, and search/filter functionality.
- **Student 3 – Backend Developer Part B:** Responsible for requests, transaction workflows, confirmations, reviews, ratings, and admin backend functionality.
- **Student 4 – Frontend Developer:** Responsible for the user interface, frontend pages, styling, responsive design, and integration with Flask APIs.

Both backend developers (Students 2 and 3) work with the same PostgreSQL database through the Flask backend. Student 4 consumes backend APIs and does not connect directly to PostgreSQL. Student 1 manages database schema changes and coordinates them with both backend developers.

