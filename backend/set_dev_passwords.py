"""Local development helper to assign real password hashes to seed users.

Usage:
    DEV_SEED_PASSWORD=your-local-password python backend/set_dev_passwords.py
    DEV_ADMIN_PASSWORD=your-admin-password python backend/set_dev_passwords.py
"""
import os
import sys
from werkzeug.security import generate_password_hash
from config.db import get_cursor


def main():
    seed_password = os.environ.get("DEV_SEED_PASSWORD")
    admin_password = os.environ.get("DEV_ADMIN_PASSWORD")

    if not seed_password and not admin_password:
        print("Set DEV_SEED_PASSWORD and/or DEV_ADMIN_PASSWORD before running.", file=sys.stderr)
        sys.exit(1)

    with get_cursor() as cur:
        if seed_password:
            pw_hash = generate_password_hash(seed_password)
            cur.execute(
                "UPDATE public.users SET password_hash = %s WHERE email LIKE %s",
                (pw_hash, "%@example.com"),
            )
            print(f"Updated {cur.rowcount} seeded user password(s).")

        if admin_password:
            admin_hash = generate_password_hash(admin_password)
            cur.execute(
                "UPDATE public.users SET password_hash = %s WHERE email = %s",
                (admin_hash, "admin@reusehub.example"),
            )
            print(f"Updated {cur.rowcount} admin password.")


if __name__ == "__main__":
    main()
