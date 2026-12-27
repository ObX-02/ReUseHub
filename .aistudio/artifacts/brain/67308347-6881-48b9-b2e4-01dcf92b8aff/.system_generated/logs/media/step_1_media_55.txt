-- =====================================================================
-- 01_create_database.sql
-- ReUseHub - Community Reuse, Exchange & Donation Management System
-- Target: PostgreSQL 18
--
-- RUN THIS FILE WHILE CONNECTED TO THE MAINTENANCE DATABASE "postgres"
-- (pgAdmin 4: right-click "postgres" > Query Tool).
-- CREATE DATABASE cannot run inside a transaction block, so this file
-- has no BEGIN/COMMIT. It is intentionally NOT re-runnable: if the
-- database already exists, PostgreSQL raises "already exists" and
-- nothing is changed.
--
-- The database name is exactly:  re_use_hub_db
-- =====================================================================

CREATE DATABASE re_use_hub_db
    ENCODING 'UTF8';
-- If this fails with an encoding/locale error, run plain:
--   CREATE DATABASE re_use_hub_db;
-- (the cluster default is UTF8 on standard PostgreSQL 18 installers).

COMMENT ON DATABASE re_use_hub_db IS
    'ReUseHub shared project database (7 tables: users, categories, items, listings, requests, transactions, reviews)';

-- ---------------------------------------------------------------------
-- VERIFY (run in the "postgres" database):
--   SELECT datname FROM pg_database WHERE datname = 're_use_hub_db';
--   -> must return exactly one row.
--
-- NEXT STEP: disconnect, then open a Query Tool on re_use_hub_db and run
-- 02_create_tables.sql. Every later script checks current_database()
-- and aborts if it is connected to any other database.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- LEAST-PRIVILEGE APPLICATION ROLE (run MANUALLY, once, by the DBA)
-- Roles are cluster-wide, so they are created here and not in file 03.
-- Do NOT commit a real password to Git. Replace the placeholder below
-- when you run it, or use psql:  \password reuse_app
--
--   CREATE ROLE reuse_app LOGIN PASSWORD '<<choose-a-strong-password>>'
--       NOSUPERUSER NOCREATEDB NOCREATEROLE;
--
-- Both Flask developers use this ONE role (same database, same
-- credentials via their own local .env file). The DBA/owner account
-- (e.g. postgres) is used only for running these scripts and backups.
-- File 03 grants reuse_app its table privileges if the role exists.
-- ---------------------------------------------------------------------
