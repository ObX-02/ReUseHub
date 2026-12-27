# ReUseHub

Community Reuse, Exchange & Donation Management System — built as a 4-student database project.

## Project Structure

```text
frontend/   Exact HTML pages, CSS stylesheets, images, and connected JS (including main.js)
backend/    Complete Python Flask REST API (Student 2A + Student 3 modules)
database/   PostgreSQL 18 SQL scripts (01_create_database.sql to 09_stored_procedures.sql) + docs
server.ts   Built-in Express runtime server (no PostgreSQL required to run/preview locally)
```

---

## Run on Any Laptop (After Cloning from GitHub)

### Option A — Quick Start (No PostgreSQL Needed)

Every teammate can run the full website immediately with Node.js:

```bash
git clone <your-repo-url>
cd <repo-folder>
npm install
npm run dev
```

Open **`http://localhost:3000`** in your browser.
Seed data from `database/04_seed_data.sql` loads automatically, and any changes save locally in `.reusehub_data.json` (ignored by Git).

### Option B — Full Local Setup (Python Flask + PostgreSQL 18)

1. **Create the database:** Run `database/01_create_database.sql` through `database/09_stored_procedures.sql` in order in pgAdmin or `psql`.
2. **Create your local `.env`:** Copy `backend/.env.example` to `backend/.env` and fill in your **own laptop's** PostgreSQL password and a random `SECRET_KEY`:
   ```env
   DB_HOST=localhost
   DB_PORT=5432
   DB_NAME=re_use_hub_db
   DB_USER=reuse_app
   DB_PASSWORD=<your-local-postgres-password>
   SECRET_KEY=<any-long-random-string>
   ```
   > Never commit `backend/.env` or real passwords to GitHub.
3. **Install Python packages:**
   - Windows PowerShell:
     ```powershell
     cd backend
     python -m venv venv
     .\venv\Scripts\Activate.ps1
     pip install -r requirements.txt
     ```
   - macOS / Linux:
     ```bash
     cd backend
     python3 -m venv venv
     source venv/bin/activate
     pip install -r requirements.txt
     ```
4. **Set local passwords for seeded users/admin:**
   - Windows PowerShell:
     ```powershell
     $env:DEV_SEED_PASSWORD="your-student-password"
     $env:DEV_ADMIN_PASSWORD="your-admin-password"
     python set_dev_passwords.py
     ```
   - macOS / Linux:
     ```bash
     DEV_SEED_PASSWORD="your-student-password" DEV_ADMIN_PASSWORD="your-admin-password" python3 set_dev_passwords.py
     ```
5. **Run Flask:**
   ```bash
   python app.py
   ```
   Open **`http://127.0.0.1:5000`**.

---

## Setting the Admin Password Safely

For security, passwords are **never hardcoded** in the source code or committed to GitHub.

- **In Option A (Node / Live Preview):** Open **`login.html`**, select the **Admin** radio button, and use the **First-time Admin Setup** box to set a password (minimum 8 characters) for `admin@reusehub.example`. You can also pass `ADMIN_PASSWORD` in your local `.env` file.
- **In Option B (Flask + PostgreSQL):** Set `DEV_ADMIN_PASSWORD` when running `backend/set_dev_passwords.py` (see step 4 above).
- **Regular users:** Any teammate can register a new account anytime on **`register.html`**.

---

## How the Backend Works (Overview)

```text
Browser (frontend/*.html + js/main.js)
   │  HTTP requests (JSON) + HttpOnly session cookie
   ▼
Backend API (backend/app.py in Flask  OR  server.ts in Express)
   │  Validates inputs, checks login & ownership/admin role, hashes passwords
   ▼
Database (PostgreSQL re_use_hub_db in Option B  OR  local seeded store in Option A)
```

### Main API Groups
- **Health:** `GET /api/health`, `GET /api/health/database`
- **Auth:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/setup-status`, `POST /api/auth/setup-admin`
- **Profiles:** `GET/PUT /api/users/me`, `GET /api/users/<id>`, `GET /api/users/<id>/reviews`
- **Categories & Uploads:** `GET /api/categories`, `POST /api/uploads/image`
- **Items & Listings:** `POST /api/items`, `GET /api/items/mine`, `PUT /api/items/<id>`, `GET/POST /api/listings`, `GET /api/listings/mine`, `GET/PATCH /api/listings/<id>`
- **Requests:** `POST /api/listings/<id>/requests`, `GET /api/requests/incoming`, `GET /api/requests/mine`, `POST /api/requests/<id>/accept|reject|cancel`
- **Transactions & Reviews:** `GET /api/transactions/mine`, `GET /api/transactions/<id>`, `POST /api/transactions/<id>/confirm|cancel`, `POST /api/transactions/<id>/reviews`, `GET /api/reviews/mine`
- **Dashboard & Admin:** `GET /api/dashboard/summary`, `GET /api/admin/summary|users|listings|requests|transactions|reviews`, `PATCH /api/admin/users/<id>/status`, `PATCH /api/admin/listings/<id>`, `POST /api/admin/reports/refresh`, `GET /api/admin/reports/*`

---

## Deploying Online (Vercel vs. Other Hosts)

- **Quickest team demo:** Share the live AI Studio app URL directly with your teammates.
- **Important note about Vercel:** `server.ts` stores preview changes in a local file (`.reusehub_data.json`) and uploaded images in `uploads/items/`. Vercel serverless functions do **not** keep local files permanently between requests, so deploying `server.ts` as-is to Vercel will lose saved data.
- **Best free permanent deployment:**
  1. Create a free hosted PostgreSQL database on **Neon** or **Supabase** and run `database/02`–`09`.
  2. Deploy the Flask backend (`backend/`) on **Render** or **Railway** with `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, and `SECRET_KEY` set as Environment Variables.
  3. Serve `frontend/` from the same Flask app (already configured) or deploy it separately pointing to your live backend URL.
