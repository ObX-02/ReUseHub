-- =====================================================================
-- 02_create_tables.sql
-- ReUseHub - table structures (PostgreSQL 18)
-- Run inside re_use_hub_db. Re-runnable (CREATE TABLE IF NOT EXISTS).
--
-- This file defines columns, data types, NOT NULL, DEFAULTs and
-- PRIMARY KEYs. Foreign keys, UNIQUE, CHECK, triggers, functions and
-- indexes are added in 03_constraints_and_indexes.sql.
-- Conventions: snake_case, plural table names, <entity>_id primary keys,
-- timestamptz for all timestamps, IDENTITY instead of SERIAL.
-- =====================================================================

BEGIN;

-- Safety: refuse to run anywhere except the intended database.
DO $$
BEGIN
    IF current_database() <> 're_use_hub_db' THEN
        RAISE EXCEPTION 'Wrong database: connected to "%", expected "re_use_hub_db"', current_database();
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. USERS - registered users and administrators
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    user_id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name       varchar(100)  NOT NULL,
    email           varchar(255)  NOT NULL,                 -- stored lower-case (see CHECK in file 03)
    password_hash   varchar(255)  NOT NULL,                 -- hash only, never a plain password
    phone           varchar(30),
    location        varchar(120),
    profile_image   varchar(500),                           -- path or URL of the avatar
    role            varchar(10)   NOT NULL DEFAULT 'user',  -- 'user' | 'admin'
    account_status  varchar(10)   NOT NULL DEFAULT 'active',-- 'active' | 'inactive' | 'suspended'
    created_at      timestamptz   NOT NULL DEFAULT now(),
    updated_at      timestamptz   NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 2. CATEGORIES - item classification
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS categories (
    category_id    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_name  varchar(60)  NOT NULL,
    description    varchar(255),
    created_at     timestamptz  NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 3. ITEMS - the physical thing, owned by one user
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS items (
    item_id      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      integer       NOT NULL,                    -- owner
    category_id  integer       NOT NULL,
    item_name    varchar(150)  NOT NULL,
    description  text,
    condition    varchar(10)   NOT NULL DEFAULT 'Good',     -- New | Like New | Good | Fair
    image_url    varchar(500),
    created_at   timestamptz   NOT NULL DEFAULT now(),
    updated_at   timestamptz   NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 4. LISTINGS - the public offer of an item (max one per item)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS listings (
    listing_id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_id              integer       NOT NULL,
    listing_type         varchar(10)   NOT NULL,                  -- Donation | Exchange
    exchange_preferences text,                                    -- only meaningful for Exchange
    location             varchar(120)  NOT NULL,                  -- pickup area for this listing
    status               varchar(10)   NOT NULL DEFAULT 'Available', -- Available | Reserved | Completed | Removed
    listed_at            timestamptz   NOT NULL DEFAULT now(),
    updated_at           timestamptz   NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 5. REQUESTS - a user asks for a listing
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS requests (
    request_id       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    listing_id       integer      NOT NULL,
    requester_id     integer      NOT NULL,
    request_message  text,
    status           varchar(10)  NOT NULL DEFAULT 'Pending',   -- Pending | Accepted | Rejected | Cancelled
    requested_at     timestamptz  NOT NULL DEFAULT now(),
    updated_at       timestamptz  NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 6. TRANSACTIONS - the handover created from an accepted request
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS transactions (
    transaction_id     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id         integer      NOT NULL,
    status             varchar(10)  NOT NULL DEFAULT 'Pending', -- Pending | Confirmed | Completed | Cancelled
    transaction_date   timestamptz  NOT NULL DEFAULT now(),
    owner_confirmed_at     timestamptz,
    requester_confirmed_at timestamptz,
    completed_at           timestamptz
);

-- ---------------------------------------------------------------------
-- 7. REVIEWS - feedback after a completed transaction
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reviews (
    review_id       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    transaction_id  integer      NOT NULL,
    reviewer_id     integer      NOT NULL,
    reviewee_id     integer      NOT NULL,
    rating          smallint     NOT NULL,                      -- 1..5
    comment         text,
    created_at      timestamptz  NOT NULL DEFAULT now()
);

-- Table comments (visible in pgAdmin's Properties tab)
COMMENT ON TABLE users        IS 'Registered users and administrators; soft-deleted via account_status';
COMMENT ON TABLE categories   IS 'Item categories used for classification and filtering';
COMMENT ON TABLE items        IS 'Items owned by users (ownership = items.user_id)';
COMMENT ON TABLE listings     IS 'Public donation/exchange offer for an item; at most one per item';
COMMENT ON TABLE requests     IS 'Requests for listings; at most one Accepted per listing';
COMMENT ON TABLE transactions IS 'Handover record for an Accepted request; one per request';
COMMENT ON TABLE reviews      IS 'Ratings between the two participants of a Completed transaction';

COMMIT;

-- Verify: should list exactly 7 tables.
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY table_name;
