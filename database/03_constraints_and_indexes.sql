-- =====================================================================
-- 03_constraints_and_indexes.sql
-- ReUseHub - FKs, UNIQUE, CHECK, business-rule triggers, workflow
-- functions, indexes and privileges (PostgreSQL 18).
-- Run inside re_use_hub_db AFTER 02_create_tables.sql. Re-runnable.
--
-- Error codes raised by the business rules (for backend mapping):
--   23505 unique_violation            duplicate email / listing / request / review
--   23503 foreign_key_violation       bad reference, or delete blocked (RESTRICT)
--   23514 check_violation             invalid value or forbidden state change
--   42501 insufficient_privilege      caller is not the owner/participant
--   55000 object_not_in_prerequisite_state  wrong status for the operation
--   P0002 no_data_found               id does not exist
-- =====================================================================

BEGIN;

DO $$
BEGIN
    IF current_database() <> 're_use_hub_db' THEN
        RAISE EXCEPTION 'Wrong database: connected to "%", expected "re_use_hub_db"', current_database();
    END IF;
END $$;

-- pg_trgm: fast ILIKE '%text%' search on item names (trusted extension).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Helper (session-only) so this script can be re-run without errors.
CREATE OR REPLACE FUNCTION pg_temp.add_constraint(p_table text, p_name text, p_definition text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                   WHERE conname = p_name AND conrelid = p_table::regclass) THEN
        EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', p_table, p_name, p_definition);
    END IF;
END $$;

-- =====================================================================
-- A. CONSTRAINTS
-- Deletion strategy: every FK is ON DELETE RESTRICT so history (items,
-- requests, transactions, reviews) can never be wiped by a cascade.
-- Users are "deleted" by account_status; listings by status = 'Removed'.
-- ON UPDATE CASCADE is harmless (surrogate keys are never edited).
-- =====================================================================

-- users
SELECT pg_temp.add_constraint('users','uq_users_email',        'UNIQUE (email)');
SELECT pg_temp.add_constraint('users','chk_users_role',        $$CHECK (role IN ('user','admin'))$$);
SELECT pg_temp.add_constraint('users','chk_users_status',      $$CHECK (account_status IN ('active','inactive','suspended'))$$);
SELECT pg_temp.add_constraint('users','chk_users_email',       $$CHECK (email = lower(email) AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')$$);
SELECT pg_temp.add_constraint('users','chk_users_full_name',   $$CHECK (btrim(full_name) <> '')$$);
SELECT pg_temp.add_constraint('users','chk_users_pw_hash',     $$CHECK (length(password_hash) >= 20)$$);

-- categories
SELECT pg_temp.add_constraint('categories','uq_categories_name',  'UNIQUE (category_name)');
SELECT pg_temp.add_constraint('categories','chk_categories_name', $$CHECK (btrim(category_name) <> '')$$);

-- items
SELECT pg_temp.add_constraint('items','fk_items_user',     'FOREIGN KEY (user_id) REFERENCES users (user_id) ON UPDATE CASCADE ON DELETE RESTRICT');
SELECT pg_temp.add_constraint('items','fk_items_category', 'FOREIGN KEY (category_id) REFERENCES categories (category_id) ON UPDATE CASCADE ON DELETE RESTRICT');
SELECT pg_temp.add_constraint('items','chk_items_name',    $$CHECK (btrim(item_name) <> '')$$);
SELECT pg_temp.add_constraint('items','chk_items_condition',$$CHECK (condition IN ('New','Like New','Good','Fair'))$$);

-- listings
SELECT pg_temp.add_constraint('listings','fk_listings_item',   'FOREIGN KEY (item_id) REFERENCES items (item_id) ON UPDATE CASCADE ON DELETE RESTRICT');
SELECT pg_temp.add_constraint('listings','uq_listings_item',   'UNIQUE (item_id)');   -- Items -> Listings is 1:1
SELECT pg_temp.add_constraint('listings','chk_listings_type',  $$CHECK (listing_type IN ('Donation','Exchange'))$$);
SELECT pg_temp.add_constraint('listings','chk_listings_status',$$CHECK (status IN ('Available','Reserved','Completed','Removed'))$$);
SELECT pg_temp.add_constraint('listings','chk_listings_location',$$CHECK (btrim(location) <> '')$$);
SELECT pg_temp.add_constraint('listings','chk_listings_exchange_pref',$$CHECK (listing_type = 'Exchange' OR exchange_preferences IS NULL)$$);

-- requests
SELECT pg_temp.add_constraint('requests','fk_requests_listing',  'FOREIGN KEY (listing_id) REFERENCES listings (listing_id) ON UPDATE CASCADE ON DELETE RESTRICT');
SELECT pg_temp.add_constraint('requests','fk_requests_requester','FOREIGN KEY (requester_id) REFERENCES users (user_id) ON UPDATE CASCADE ON DELETE RESTRICT');
SELECT pg_temp.add_constraint('requests','uq_requests_listing_requester','UNIQUE (listing_id, requester_id)'); -- no repeat requests
SELECT pg_temp.add_constraint('requests','chk_requests_status',  $$CHECK (status IN ('Pending','Accepted','Rejected','Cancelled'))$$);

-- transactions
SELECT pg_temp.add_constraint('transactions','fk_transactions_request','FOREIGN KEY (request_id) REFERENCES requests (request_id) ON UPDATE CASCADE ON DELETE RESTRICT');
SELECT pg_temp.add_constraint('transactions','uq_transactions_request','UNIQUE (request_id)');  -- Requests -> Transactions is 1:1
SELECT pg_temp.add_constraint('transactions','chk_transactions_status',$$CHECK (status IN ('Pending','Confirmed','Completed','Cancelled'))$$);
SELECT pg_temp.add_constraint('transactions','chk_transactions_lifecycle',$$CHECK (
       (status = 'Pending'
        AND owner_confirmed_at IS NULL
        AND requester_confirmed_at IS NULL
        AND completed_at IS NULL)

    OR (status = 'Confirmed'
        AND (
            (owner_confirmed_at IS NOT NULL AND requester_confirmed_at IS NULL)
            OR
            (owner_confirmed_at IS NULL AND requester_confirmed_at IS NOT NULL)
        )
        AND completed_at IS NULL)

    OR (status = 'Completed'
        AND owner_confirmed_at IS NOT NULL
        AND requester_confirmed_at IS NOT NULL
        AND completed_at IS NOT NULL)

    OR (status = 'Cancelled' AND completed_at IS NULL)
)$$);
SELECT pg_temp.add_constraint('transactions','chk_transactions_dates',$$CHECK (
       (owner_confirmed_at IS NULL OR owner_confirmed_at >= transaction_date)
    AND (requester_confirmed_at IS NULL OR requester_confirmed_at >= transaction_date)
    AND (completed_at IS NULL OR completed_at >= transaction_date)
)$$);

-- reviews
SELECT pg_temp.add_constraint('reviews','fk_reviews_transaction','FOREIGN KEY (transaction_id) REFERENCES transactions (transaction_id) ON UPDATE CASCADE ON DELETE RESTRICT');
SELECT pg_temp.add_constraint('reviews','fk_reviews_reviewer',   'FOREIGN KEY (reviewer_id) REFERENCES users (user_id) ON UPDATE CASCADE ON DELETE RESTRICT');
SELECT pg_temp.add_constraint('reviews','fk_reviews_reviewee',   'FOREIGN KEY (reviewee_id) REFERENCES users (user_id) ON UPDATE CASCADE ON DELETE RESTRICT');
SELECT pg_temp.add_constraint('reviews','uq_reviews_txn_reviewer_reviewee','UNIQUE (transaction_id, reviewer_id, reviewee_id)');
SELECT pg_temp.add_constraint('reviews','chk_reviews_rating',    $$CHECK (rating BETWEEN 1 AND 5)$$);
SELECT pg_temp.add_constraint('reviews','chk_reviews_not_self',  $$CHECK (reviewer_id <> reviewee_id)$$);

-- Only ONE Accepted request per listing, enforced by the database itself.
CREATE UNIQUE INDEX IF NOT EXISTS uq_requests_one_accepted_per_listing
    ON requests (listing_id) WHERE status = 'Accepted';

-- =====================================================================
-- B. BUSINESS-RULE TRIGGERS (rules that span more than one table)
-- =====================================================================

-- B1. Keep updated_at current
CREATE OR REPLACE FUNCTION fn_set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
DROP TRIGGER IF EXISTS trg_items_updated_at ON items;
CREATE TRIGGER trg_items_updated_at BEFORE UPDATE ON items
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
DROP TRIGGER IF EXISTS trg_listings_updated_at ON listings;
CREATE TRIGGER trg_listings_updated_at BEFORE UPDATE ON listings
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
DROP TRIGGER IF EXISTS trg_requests_updated_at ON requests;
CREATE TRIGGER trg_requests_updated_at BEFORE UPDATE ON requests
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- B2. Listing state machine
--   new listing: Available.  Available -> Reserved | Removed
--   Reserved -> Available | Completed.  Removed -> Available.  Completed is final.
CREATE OR REPLACE FUNCTION fn_listings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'Available' THEN
            RAISE EXCEPTION 'A new listing must start as Available (got %)', NEW.status
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.item_id <> OLD.item_id THEN
        RAISE EXCEPTION 'listings.item_id cannot be changed' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status <> OLD.status AND NOT (
           (OLD.status = 'Available' AND NEW.status IN ('Reserved','Removed'))
        OR (OLD.status = 'Reserved'  AND NEW.status IN ('Available','Completed'))
        OR (OLD.status = 'Removed'   AND NEW.status = 'Available')) THEN
        RAISE EXCEPTION 'Invalid listing status change: % -> %', OLD.status, NEW.status
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_listings_guard ON listings;
CREATE TRIGGER trg_listings_guard BEFORE INSERT OR UPDATE ON listings
    FOR EACH ROW EXECUTE FUNCTION fn_listings_guard();

-- B3. Removing a listing rejects its still-pending requests (consistent handling)
CREATE OR REPLACE FUNCTION fn_listings_after_removed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE requests SET status = 'Rejected'
     WHERE listing_id = NEW.listing_id AND status = 'Pending';
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_listings_after_removed ON listings;
CREATE TRIGGER trg_listings_after_removed AFTER UPDATE OF status ON listings
    FOR EACH ROW WHEN (NEW.status = 'Removed' AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION fn_listings_after_removed();

-- B4. Request rules
--   INSERT: listing must be Available, requester must not own it, requester
--           must be active, status must be Pending.
--   UPDATE: Pending -> Accepted | Rejected | Cancelled ; Accepted -> Cancelled.
CREATE OR REPLACE FUNCTION fn_requests_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_listing_status   varchar;
    v_owner            integer;
    v_requester_status varchar;
BEGIN
    IF TG_OP = 'INSERT' THEN
        -- FOR SHARE serialises with accept_request(), which locks the listing FOR UPDATE.
        SELECT l.status, i.user_id INTO v_listing_status, v_owner
          FROM listings l JOIN items i ON i.item_id = l.item_id
         WHERE l.listing_id = NEW.listing_id
           FOR SHARE OF l;
        IF NOT FOUND THEN
            RETURN NEW;  -- the foreign key will raise 23503
        END IF;
        IF v_owner = NEW.requester_id THEN
            RAISE EXCEPTION 'You cannot request your own listing' USING ERRCODE = 'check_violation';
        END IF;
        IF v_listing_status <> 'Available' THEN
            RAISE EXCEPTION 'Listing % is not available for requests (status: %)', NEW.listing_id, v_listing_status
                USING ERRCODE = 'check_violation';
        END IF;
        SELECT account_status INTO v_requester_status FROM users WHERE user_id = NEW.requester_id;
        IF FOUND AND v_requester_status <> 'active' THEN
            RAISE EXCEPTION 'Only active accounts can submit requests' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.status <> 'Pending' THEN
            RAISE EXCEPTION 'A new request must start as Pending (got %)', NEW.status
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    -- UPDATE
    IF NEW.listing_id <> OLD.listing_id OR NEW.requester_id <> OLD.requester_id THEN
        RAISE EXCEPTION 'requests.listing_id and requests.requester_id cannot be changed'
            USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status <> OLD.status AND NOT (
           (OLD.status = 'Pending'  AND NEW.status IN ('Accepted','Rejected','Cancelled'))
        OR (OLD.status = 'Accepted' AND NEW.status = 'Cancelled')) THEN
        RAISE EXCEPTION 'Invalid request status change: % -> %', OLD.status, NEW.status
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_requests_guard ON requests;
CREATE TRIGGER trg_requests_guard BEFORE INSERT OR UPDATE ON requests
    FOR EACH ROW EXECUTE FUNCTION fn_requests_guard();

-- B4b. An Accepted request must have its transaction by COMMIT time
--      (deferred, so accept_request() can update the request first).
CREATE OR REPLACE FUNCTION fn_requests_accepted_needs_txn() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'Accepted'
       AND NOT EXISTS (SELECT 1 FROM transactions WHERE request_id = NEW.request_id) THEN
        RAISE EXCEPTION 'Accepted request % has no transaction; use accept_request()', NEW.request_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_requests_accepted_needs_txn ON requests;
CREATE CONSTRAINT TRIGGER trg_requests_accepted_needs_txn
    AFTER INSERT OR UPDATE OF status ON requests
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION fn_requests_accepted_needs_txn();

-- B5. Transaction rules
--   INSERT: request must be Accepted, status Pending.
--   UPDATE: Pending -> Confirmed | Cancelled ; Confirmed -> Completed | Cancelled.
CREATE OR REPLACE FUNCTION fn_transactions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_request_status varchar;
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT status INTO v_request_status FROM requests WHERE request_id = NEW.request_id;
        IF FOUND AND v_request_status <> 'Accepted' THEN
            RAISE EXCEPTION 'A transaction requires an Accepted request (request % is %)', NEW.request_id, v_request_status
                USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.status <> 'Pending' THEN
            RAISE EXCEPTION 'A new transaction must start as Pending (got %)', NEW.status
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.request_id <> OLD.request_id THEN
        RAISE EXCEPTION 'transactions.request_id cannot be changed' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status <> OLD.status AND NOT (
           (OLD.status = 'Pending'   AND NEW.status IN ('Confirmed','Cancelled'))
        OR (OLD.status = 'Confirmed' AND NEW.status IN ('Completed','Cancelled'))) THEN
        RAISE EXCEPTION 'Invalid transaction status change: % -> %', OLD.status, NEW.status
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_transactions_guard ON transactions;
CREATE TRIGGER trg_transactions_guard BEFORE INSERT OR UPDATE ON transactions
    FOR EACH ROW EXECUTE FUNCTION fn_transactions_guard();

-- B6. Review rules
--   Transaction must be Completed; reviewer/reviewee must be the two
--   participants (requester and listing owner) in either direction.
CREATE OR REPLACE FUNCTION fn_reviews_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_status    varchar;
    v_requester integer;
    v_owner     integer;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.transaction_id <> OLD.transaction_id
           OR NEW.reviewer_id <> OLD.reviewer_id
           OR NEW.reviewee_id <> OLD.reviewee_id THEN
            RAISE EXCEPTION 'Review transaction/reviewer/reviewee cannot be changed'
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    SELECT t.status, r.requester_id, i.user_id INTO v_status, v_requester, v_owner
      FROM transactions t
      JOIN requests r ON r.request_id = t.request_id
      JOIN listings l ON l.listing_id = r.listing_id
      JOIN items    i ON i.item_id    = l.item_id
     WHERE t.transaction_id = NEW.transaction_id;
    IF NOT FOUND THEN
        RETURN NEW;  -- the foreign key will raise 23503
    END IF;
    IF v_status <> 'Completed' THEN
        RAISE EXCEPTION 'Reviews are only allowed after the transaction is Completed (now: %)', v_status
            USING ERRCODE = 'check_violation';
    END IF;
    IF NOT ((NEW.reviewer_id = v_requester AND NEW.reviewee_id = v_owner)
         OR (NEW.reviewer_id = v_owner     AND NEW.reviewee_id = v_requester)) THEN
        RAISE EXCEPTION 'Reviewer and reviewee must be the two participants of the transaction'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_reviews_guard ON reviews;
CREATE TRIGGER trg_reviews_guard BEFORE INSERT OR UPDATE ON reviews
    FOR EACH ROW EXECUTE FUNCTION fn_reviews_guard();

-- =====================================================================
-- C. WORKFLOW FUNCTIONS (each call is ONE atomic database transaction)
-- Backends call these instead of hand-writing multi-statement logic, so
-- both Flask developers get identical, race-safe behaviour.
-- The caller's user id comes from the authenticated session/JWT, never
-- from the request body.
-- =====================================================================

-- C1. Owner accepts a request -> request Accepted, other Pending requests
--     Rejected, listing Reserved, transaction created (Pending).
--     Returns the new transaction_id.
CREATE OR REPLACE FUNCTION accept_request(p_request_id integer, p_owner_id integer)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    v_listing_id     integer;
    v_owner          integer;
    v_listing_status varchar;
    v_request_status varchar;
    v_txn_id         integer;
BEGIN
    SELECT r.listing_id, i.user_id, l.status, r.status
      INTO v_listing_id, v_owner, v_listing_status, v_request_status
      FROM requests r
      JOIN listings l ON l.listing_id = r.listing_id
      JOIN items    i ON i.item_id    = l.item_id
     WHERE r.request_id = p_request_id
       FOR UPDATE OF l, r;              -- lock listing + request: serialises competing accepts
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Request % not found', p_request_id USING ERRCODE = 'no_data_found';
    END IF;
    IF v_owner <> p_owner_id THEN
        RAISE EXCEPTION 'Only the listing owner can accept a request' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF v_request_status <> 'Pending' THEN
        RAISE EXCEPTION 'Request is % and cannot be accepted', v_request_status USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;
    IF v_listing_status <> 'Available' THEN
        RAISE EXCEPTION 'Listing is % and cannot accept a request', v_listing_status USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;

    UPDATE requests SET status = 'Accepted' WHERE request_id = p_request_id;
    UPDATE requests SET status = 'Rejected'
     WHERE listing_id = v_listing_id AND status = 'Pending' AND request_id <> p_request_id;
    UPDATE listings SET status = 'Reserved' WHERE listing_id = v_listing_id;
    INSERT INTO transactions (request_id) VALUES (p_request_id) RETURNING transaction_id INTO v_txn_id;
    RETURN v_txn_id;
END $$;

-- C2. Owner rejects one Pending request (listing stays Available)
CREATE OR REPLACE FUNCTION reject_request(p_request_id integer, p_owner_id integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_owner  integer;
    v_status varchar;
BEGIN
    SELECT i.user_id, r.status INTO v_owner, v_status
      FROM requests r
      JOIN listings l ON l.listing_id = r.listing_id
      JOIN items    i ON i.item_id    = l.item_id
     WHERE r.request_id = p_request_id
       FOR UPDATE OF r;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Request % not found', p_request_id USING ERRCODE = 'no_data_found';
    END IF;
    IF v_owner <> p_owner_id THEN
        RAISE EXCEPTION 'Only the listing owner can reject a request' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF v_status <> 'Pending' THEN
        RAISE EXCEPTION 'Request is % and cannot be rejected', v_status USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;
    UPDATE requests SET status = 'Rejected' WHERE request_id = p_request_id;
END $$;

-- C3. Requester cancels their own Pending request
CREATE OR REPLACE FUNCTION cancel_request(p_request_id integer, p_requester_id integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_requester integer;
    v_status    varchar;
BEGIN
    SELECT requester_id, status INTO v_requester, v_status
      FROM requests WHERE request_id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Request % not found', p_request_id USING ERRCODE = 'no_data_found';
    END IF;
    IF v_requester <> p_requester_id THEN
        RAISE EXCEPTION 'Only the requester can cancel a request' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF v_status <> 'Pending' THEN
        RAISE EXCEPTION 'Request is % and cannot be cancelled here (use cancel_transaction for accepted deals)', v_status
            USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;
    UPDATE requests SET status = 'Cancelled' WHERE request_id = p_request_id;
END $$;


-- C4. Owner/requester confirms separately.
-- First confirmation -> Confirmed.
-- Second confirmation -> Completed; listing -> Completed.
CREATE OR REPLACE FUNCTION confirm_transaction(
    p_transaction_id integer,
    p_user_id integer
)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_status varchar;
    v_requester integer;
    v_owner integer;
    v_owner_confirmed_at timestamptz;
    v_requester_confirmed_at timestamptz;
    v_listing_id integer;
BEGIN
    SELECT t.status,
           r.requester_id,
           i.user_id,
           t.owner_confirmed_at,
           t.requester_confirmed_at,
           r.listing_id
      INTO v_status,
           v_requester,
           v_owner,
           v_owner_confirmed_at,
           v_requester_confirmed_at,
           v_listing_id
      FROM transactions t
      JOIN requests r ON r.request_id = t.request_id
      JOIN listings l ON l.listing_id = r.listing_id
      JOIN items i ON i.item_id = l.item_id
     WHERE t.transaction_id = p_transaction_id
       FOR UPDATE OF t;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transaction % not found', p_transaction_id
            USING ERRCODE = 'no_data_found';
    END IF;

    IF p_user_id NOT IN (v_requester, v_owner) THEN
        RAISE EXCEPTION 'Only transaction participants can confirm'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF v_status NOT IN ('Pending', 'Confirmed') THEN
        RAISE EXCEPTION 'Transaction is % and cannot be confirmed', v_status
            USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;

    IF p_user_id = v_owner THEN
        IF v_owner_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION 'Owner has already confirmed';
        END IF;

        UPDATE transactions
           SET owner_confirmed_at = now(),
               status = CASE
                   WHEN requester_confirmed_at IS NOT NULL
                   THEN 'Completed'
                   ELSE 'Confirmed'
               END,
               completed_at = CASE
                   WHEN requester_confirmed_at IS NOT NULL
                   THEN now()
                   ELSE NULL
               END
         WHERE transaction_id = p_transaction_id;

    ELSE
        IF v_requester_confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION 'Requester has already confirmed';
        END IF;

        UPDATE transactions
           SET requester_confirmed_at = now(),
               status = CASE
                   WHEN owner_confirmed_at IS NOT NULL
                   THEN 'Completed'
                   ELSE 'Confirmed'
               END,
               completed_at = CASE
                   WHEN owner_confirmed_at IS NOT NULL
                   THEN now()
                   ELSE NULL
               END
         WHERE transaction_id = p_transaction_id;
    END IF;

    IF v_owner_confirmed_at IS NOT NULL
       OR v_requester_confirmed_at IS NOT NULL THEN
        UPDATE listings
           SET status = 'Completed'
         WHERE listing_id = v_listing_id
           AND EXISTS (
               SELECT 1
                 FROM transactions
                WHERE transaction_id = p_transaction_id
                  AND status = 'Completed'
           );
    END IF;
END $$;

-- C5. Separate complete_transaction() is no longer required.
-- confirm_transaction() automatically completes the transaction
-- when both owner and requester have confirmed.
DROP FUNCTION IF EXISTS complete_transaction(integer, integer);

-- C6. Participant cancels: Pending/Confirmed -> Cancelled; request -> Cancelled;
--     listing Reserved -> Available (other requests were already Rejected).
CREATE OR REPLACE FUNCTION cancel_transaction(p_transaction_id integer, p_user_id integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_status     varchar;
    v_requester  integer;
    v_owner      integer;
    v_listing_id integer;
    v_request_id integer;
BEGIN
    SELECT t.status, r.requester_id, i.user_id, r.listing_id, r.request_id
      INTO v_status, v_requester, v_owner, v_listing_id, v_request_id
      FROM transactions t
      JOIN requests r ON r.request_id = t.request_id
      JOIN listings l ON l.listing_id = r.listing_id
      JOIN items    i ON i.item_id    = l.item_id
     WHERE t.transaction_id = p_transaction_id
       FOR UPDATE OF t;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transaction % not found', p_transaction_id USING ERRCODE = 'no_data_found';
    END IF;
    IF p_user_id NOT IN (v_requester, v_owner) THEN
        RAISE EXCEPTION 'Only transaction participants can cancel' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF v_status NOT IN ('Pending','Confirmed') THEN
        RAISE EXCEPTION 'Transaction is % and cannot be cancelled', v_status USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;
    UPDATE transactions SET status = 'Cancelled' WHERE transaction_id = p_transaction_id;
    UPDATE requests     SET status = 'Cancelled' WHERE request_id = v_request_id;
    UPDATE listings     SET status = 'Available' WHERE listing_id = v_listing_id AND status = 'Reserved';
END $$;

-- =====================================================================
-- D. INDEXES
-- Already provided by constraints (do not duplicate):
--   users.email            -> uq_users_email
--   listings.item_id       -> uq_listings_item
--   requests.listing_id    -> leading column of uq_requests_listing_requester
--   transactions.request_id-> uq_transactions_request
--   reviews.transaction_id -> leading column of uq_reviews_txn_reviewer_reviewee
-- =====================================================================
-- users: tiny partial indexes for the admin screens (low-selectivity columns)
CREATE INDEX IF NOT EXISTS idx_users_role_nonuser  ON users (role) WHERE role <> 'user';
CREATE INDEX IF NOT EXISTS idx_users_status_notactive ON users (account_status) WHERE account_status <> 'active';

-- items
CREATE INDEX IF NOT EXISTS idx_items_user_id     ON items (user_id);       -- "my items", FK lookups
CREATE INDEX IF NOT EXISTS idx_items_category_id ON items (category_id);   -- category filter, FK lookups
CREATE INDEX IF NOT EXISTS idx_items_name_trgm   ON items USING gin (item_name gin_trgm_ops); -- ILIKE '%text%'

-- listings: one index serves status, status+type and "newest first" browsing
CREATE INDEX IF NOT EXISTS idx_listings_status_type ON listings (status, listing_type, listed_at DESC);
CREATE INDEX IF NOT EXISTS idx_listings_location    ON listings (lower(location) text_pattern_ops);

-- requests
CREATE INDEX IF NOT EXISTS idx_requests_requester_id     ON requests (requester_id);
CREATE INDEX IF NOT EXISTS idx_requests_status_requested ON requests (status, requested_at DESC);

-- transactions
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions (status, transaction_date DESC);

-- reviews
CREATE INDEX IF NOT EXISTS idx_reviews_reviewer_id ON reviews (reviewer_id);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewee_id ON reviews (reviewee_id, created_at DESC); -- profile pages + averages

-- =====================================================================
-- E. PRIVILEGES (least privilege) - applied only if role reuse_app exists
-- No DELETE is granted: nothing is physically deleted by the application.
-- =====================================================================
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'reuse_app') THEN
        GRANT CONNECT ON DATABASE re_use_hub_db TO reuse_app;
        GRANT USAGE ON SCHEMA public TO reuse_app;
        GRANT SELECT, INSERT, UPDATE ON users, categories, items, listings,
                                        requests, transactions, reviews TO reuse_app;
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO reuse_app;
    ELSE
        RAISE NOTICE 'Role reuse_app not found - privileges not granted. See 01_create_database.sql.';
    END IF;
END $$;

COMMIT;
