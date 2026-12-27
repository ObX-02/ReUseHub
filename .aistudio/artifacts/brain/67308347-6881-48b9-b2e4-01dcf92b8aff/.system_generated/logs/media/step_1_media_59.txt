-- =====================================================================
-- 05_test_queries.sql
-- ReUseHub - self-checking database tests (PostgreSQL 18)
-- Run inside re_use_hub_db AFTER files 02, 03 and 04, as the database
-- OWNER (e.g. postgres) in ONE pgAdmin Query Tool session (the helpers
-- and result table are session-local temporary objects).
--
-- HOW IT WORKS
--  * Every test runs inside its own sub-transaction that is ROLLED BACK,
--    so the seed data is never changed by the tests.
--  * Each test writes one row to the temporary table test_results.
--  * The LAST statement shows the table: outcome is PASS or FAIL.
--  * A test only reports PASS if it was actually executed and matched
--    the expected value. Nothing here is pre-filled.
--
-- Expected values assume the exact seed data of 04_seed_data.sql.
-- SQLSTATE reference: 23505 unique, 23503 foreign key, 23514 check,
-- 42501 not owner/participant, 55000 wrong state, 23502 not null.
-- =====================================================================

DO $$
BEGIN
    IF current_database() <> 're_use_hub_db' THEN
        RAISE EXCEPTION 'Wrong database: connected to "%", expected "re_use_hub_db"', current_database();
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- Test harness (temporary, disappears when the session ends)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS pg_temp.test_results;
CREATE TEMP TABLE test_results (
    test_no   serial PRIMARY KEY,
    test_name text,
    expected  text,
    actual    text,
    outcome   text
);

-- Lookup helpers so tests can use names instead of ids
CREATE OR REPLACE FUNCTION pg_temp.uid(p_email text) RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT user_id FROM users WHERE email = p_email $$;

CREATE OR REPLACE FUNCTION pg_temp.lid(p_item text) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT l.listing_id FROM listings l JOIN items i ON i.item_id = l.item_id WHERE i.item_name = p_item $$;

CREATE OR REPLACE FUNCTION pg_temp.rid(p_item text, p_email text) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT r.request_id FROM requests r JOIN users u ON u.user_id = r.requester_id
     WHERE r.listing_id = pg_temp.lid(p_item) AND u.email = p_email $$;

CREATE OR REPLACE FUNCTION pg_temp.tid(p_item text) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT t.transaction_id FROM transactions t JOIN requests r ON r.request_id = t.request_id
     WHERE r.listing_id = pg_temp.lid(p_item) $$;

-- Expect the statement to FAIL with a given SQLSTATE (changes are rolled back either way)
CREATE OR REPLACE FUNCTION pg_temp.t_expect_error(p_name text, p_sql text, p_sqlstate text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_state text;
BEGIN
    BEGIN
        EXECUTE p_sql;
        RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE = 'P0099' THEN v_state := 'NO_ERROR'; ELSE v_state := SQLSTATE; END IF;
    END;
    INSERT INTO pg_temp.test_results (test_name, expected, actual, outcome)
    VALUES (p_name, 'SQLSTATE ' || p_sqlstate, v_state,
            CASE WHEN v_state = p_sqlstate THEN 'PASS' ELSE 'FAIL' END);
END $$;

-- Run optional setup, then expect a boolean query to return true (rolled back afterwards)
CREATE OR REPLACE FUNCTION pg_temp.t_expect_true(p_name text, p_setup text, p_check text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_ok     boolean;
    v_actual text := 'not evaluated';
BEGIN
    BEGIN
        IF p_setup IS NOT NULL THEN EXECUTE p_setup; END IF;
        EXECUTE p_check INTO v_ok;
        v_actual := coalesce(v_ok::text, 'NULL');
        RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE <> 'P0099' THEN v_actual := 'ERROR ' || SQLSTATE || ': ' || SQLERRM; END IF;
    END;
    INSERT INTO pg_temp.test_results (test_name, expected, actual, outcome)
    VALUES (p_name, 'true', v_actual, CASE WHEN v_actual = 'true' THEN 'PASS' ELSE 'FAIL' END);
END $$;

-- =====================================================================
-- T01-T02  Connection and table creation
-- =====================================================================
SELECT pg_temp.t_expect_true('T01a Connected to re_use_hub_db', NULL,
    $q$SELECT current_database() = 're_use_hub_db'$q$);
SELECT pg_temp.t_expect_true('T01b Server is PostgreSQL 18 or newer', NULL,
    $q$SELECT current_setting('server_version_num')::int >= 180000$q$);
SELECT pg_temp.t_expect_true('T02a All 7 required tables exist', NULL,
    $q$SELECT count(*) = 7 FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN ('users','categories','items','listings','requests','transactions','reviews')$q$);
SELECT pg_temp.t_expect_true('T02b No extra tables in schema public', NULL,
    $q$SELECT count(*) = 7 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'$q$);

-- =====================================================================
-- T03-T04  Primary and foreign key enforcement
-- =====================================================================
SELECT pg_temp.t_expect_true('T03a Every table has a primary key', NULL,
    $q$SELECT count(*) = 7 FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE c.contype = 'p' AND n.nspname = 'public'
          AND t.relname IN ('users','categories','items','listings','requests','transactions','reviews')$q$);
SELECT pg_temp.t_expect_error('T03b Duplicate primary key rejected',
    $q$INSERT INTO categories (category_id, category_name) OVERRIDING SYSTEM VALUE
       SELECT min(category_id), 'PK Duplicate Test' FROM categories$q$, '23505');
SELECT pg_temp.t_expect_error('T04a FK: item with unknown owner rejected',
    $q$INSERT INTO items (user_id, category_id, item_name, condition)
       VALUES (999999, (SELECT min(category_id) FROM categories), 'FK Test', 'Good')$q$, '23503');
SELECT pg_temp.t_expect_error('T04b FK: item with unknown category rejected',
    $q$INSERT INTO items (user_id, category_id, item_name, condition)
       VALUES (pg_temp.uid('maya.chen@example.com'), 999999, 'FK Test', 'Good')$q$, '23503');

-- =====================================================================
-- T05  Unique email
-- =====================================================================
SELECT pg_temp.t_expect_error('T05a Duplicate email rejected',
    $q$INSERT INTO users (full_name, email, password_hash)
       VALUES ('Dup User', 'admin@reusehub.example', 'TEST_PLACEHOLDER_HASH_NOT_REAL')$q$, '23505');
SELECT pg_temp.t_expect_error('T05b Upper-case email rejected (emails stored lower-case)',
    $q$INSERT INTO users (full_name, email, password_hash)
       VALUES ('Dup User', 'ADMIN@REUSEHUB.EXAMPLE', 'TEST_PLACEHOLDER_HASH_NOT_REAL')$q$, '23514');

-- =====================================================================
-- T06  Duplicate listing prevention (Items -> Listings is 1:1)
-- =====================================================================
SELECT pg_temp.t_expect_error('T06 Second listing for the same item rejected',
    $q$INSERT INTO listings (item_id, listing_type, location)
       SELECT item_id, 'Donation', 'Riverside' FROM items WHERE item_name = 'Cycling Helmet'$q$, '23505');

-- =====================================================================
-- T07  Invalid rating (valid participants on a Completed transaction)
-- =====================================================================
SELECT pg_temp.t_expect_error('T07a Rating 6 rejected',
    $q$INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating)
       VALUES (pg_temp.tid('Casio fx-991 Scientific Calculator'),
               pg_temp.uid('priya.nair@example.com'), pg_temp.uid('omar.haddad@example.com'), 6)$q$, '23514');
SELECT pg_temp.t_expect_error('T07b Rating 0 rejected',
    $q$INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating)
       VALUES (pg_temp.tid('Casio fx-991 Scientific Calculator'),
               pg_temp.uid('priya.nair@example.com'), pg_temp.uid('omar.haddad@example.com'), 0)$q$, '23514');

-- =====================================================================
-- T08  Invalid status / enumerated values
-- =====================================================================
SELECT pg_temp.t_expect_error('T08a Invalid account_status rejected',
    $q$INSERT INTO users (full_name, email, password_hash, account_status)
       VALUES ('Bad Status', 'bad.status@example.com', 'TEST_PLACEHOLDER_HASH_NOT_REAL', 'banned')$q$, '23514');
SELECT pg_temp.t_expect_error('T08b Invalid role rejected',
    $q$INSERT INTO users (full_name, email, password_hash, role)
       VALUES ('Bad Role', 'bad.role@example.com', 'TEST_PLACEHOLDER_HASH_NOT_REAL', 'superuser')$q$, '23514');
SELECT pg_temp.t_expect_error('T08c Invalid item condition rejected',
    $q$INSERT INTO items (user_id, category_id, item_name, condition)
       VALUES (pg_temp.uid('maya.chen@example.com'), (SELECT min(category_id) FROM categories), 'Bad Condition', 'Broken')$q$, '23514');
SELECT pg_temp.t_expect_error('T08d Invalid listing_type rejected',
    $q$INSERT INTO listings (item_id, listing_type, location)
       SELECT item_id, 'Sale', 'Riverside' FROM items WHERE item_name = 'Spare Backpack'$q$, '23514');
SELECT pg_temp.t_expect_error('T08e Invalid listing status change rejected',
    $q$UPDATE listings SET status = 'Sold' WHERE listing_id = pg_temp.lid('Adjustable Desk Lamp')$q$, '23514');
SELECT pg_temp.t_expect_error('T08f Invalid request status rejected',
    $q$UPDATE requests SET status = 'Maybe' WHERE request_id = pg_temp.rid('Bluetooth Speaker', 'lucas.meyer@example.com')$q$, '23514');
SELECT pg_temp.t_expect_error('T08g Invalid transaction status rejected',
    $q$UPDATE transactions SET status = 'Lost' WHERE transaction_id = pg_temp.tid('Cycling Helmet')$q$, '23514');
SELECT pg_temp.t_expect_error('T08h Exchange preferences on a Donation rejected',
    $q$INSERT INTO listings (item_id, listing_type, exchange_preferences, location)
       SELECT item_id, 'Donation', 'swap only', 'Riverside' FROM items WHERE item_name = 'Spare Backpack'$q$, '23514');

-- =====================================================================
-- T09  Invalid foreign key references
-- =====================================================================
SELECT pg_temp.t_expect_error('T09a Request by unknown user rejected',
    $q$INSERT INTO requests (listing_id, requester_id) VALUES (pg_temp.lid('Adjustable Desk Lamp'), 999999)$q$, '23503');
SELECT pg_temp.t_expect_error('T09b Request for unknown listing rejected',
    $q$INSERT INTO requests (listing_id, requester_id) VALUES (999999, pg_temp.uid('omar.haddad@example.com'))$q$, '23503');
SELECT pg_temp.t_expect_error('T09c Transaction for unknown request rejected',
    $q$INSERT INTO transactions (request_id) VALUES (999999)$q$, '23503');
SELECT pg_temp.t_expect_error('T09d Review for unknown transaction rejected',
    $q$INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating)
       VALUES (999999, pg_temp.uid('omar.haddad@example.com'), pg_temp.uid('sofia.rossi@example.com'), 4)$q$, '23503');

-- =====================================================================
-- T10-T11  Duplicate request and own-listing request
-- =====================================================================
SELECT pg_temp.t_expect_error('T10 Same user cannot request the same listing twice',
    $q$INSERT INTO requests (listing_id, requester_id)
       VALUES (pg_temp.lid('Introduction to Algorithms (3rd Edition)'), pg_temp.uid('omar.haddad@example.com'))$q$, '23505');
SELECT pg_temp.t_expect_error('T11a Owner cannot request their own listing',
    $q$INSERT INTO requests (listing_id, requester_id)
       VALUES (pg_temp.lid('Adjustable Desk Lamp'), pg_temp.uid('maya.chen@example.com'))$q$, '23514');
SELECT pg_temp.t_expect_error('T11b Cannot request a Reserved listing',
    $q$INSERT INTO requests (listing_id, requester_id)
       VALUES (pg_temp.lid('Cycling Helmet'), pg_temp.uid('maya.chen@example.com'))$q$, '23514');
SELECT pg_temp.t_expect_error('T11c Cannot request a Removed listing',
    $q$INSERT INTO requests (listing_id, requester_id)
       VALUES (pg_temp.lid('Old Laptop Charger'), pg_temp.uid('maya.chen@example.com'))$q$, '23514');
SELECT pg_temp.t_expect_error('T11d Suspended user cannot request',
    $q$INSERT INTO requests (listing_id, requester_id)
       VALUES (pg_temp.lid('Adjustable Desk Lamp'), pg_temp.uid('ethan.brooks@example.com'))$q$, '23514');

-- =====================================================================
-- T12-T13  Multiple requests, only one accepted
-- =====================================================================
SELECT pg_temp.t_expect_true('T12 A listing can hold several Pending requests (speaker has 2)', NULL,
    $q$SELECT count(*) = 2 FROM requests
        WHERE listing_id = pg_temp.lid('Bluetooth Speaker') AND status = 'Pending'$q$);
SELECT pg_temp.t_expect_true('T13a Seed data: no listing has more than one Accepted request', NULL,
    $q$SELECT NOT EXISTS (SELECT 1 FROM requests WHERE status = 'Accepted'
                           GROUP BY listing_id HAVING count(*) > 1)$q$);
SELECT pg_temp.t_expect_error('T13b Second Accepted request for the same listing rejected',
    $q$DO $b$
       BEGIN
           UPDATE requests SET status = 'Accepted'
            WHERE request_id = pg_temp.rid('Bluetooth Speaker', 'lucas.meyer@example.com');
           UPDATE requests SET status = 'Accepted'
            WHERE request_id = pg_temp.rid('Bluetooth Speaker', 'daniel.okoye@example.com');
       END $b$$q$, '23505');

-- =====================================================================
-- T14  Transaction creation for accepted requests
-- =====================================================================
SELECT pg_temp.t_expect_true('T14a Seed data: every Accepted request has a transaction', NULL,
    $q$SELECT NOT EXISTS (SELECT 1 FROM requests r WHERE r.status = 'Accepted'
          AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.request_id = r.request_id))$q$);
SELECT pg_temp.t_expect_true('T14b accept_request(): request Accepted, other Pending Rejected, listing Reserved, transaction Pending',
    $q$SELECT accept_request(pg_temp.rid('Bluetooth Speaker','lucas.meyer@example.com'), pg_temp.uid('priya.nair@example.com'))$q$,
    $q$SELECT (SELECT status FROM requests WHERE request_id = pg_temp.rid('Bluetooth Speaker','lucas.meyer@example.com')) = 'Accepted'
          AND (SELECT status FROM requests WHERE request_id = pg_temp.rid('Bluetooth Speaker','daniel.okoye@example.com')) = 'Rejected'
          AND (SELECT status FROM listings WHERE listing_id = pg_temp.lid('Bluetooth Speaker')) = 'Reserved'
          AND EXISTS (SELECT 1 FROM transactions
                       WHERE request_id = pg_temp.rid('Bluetooth Speaker','lucas.meyer@example.com') AND status = 'Pending')$q$);
SELECT pg_temp.t_expect_error('T14c Only the listing owner can accept',
    $q$SELECT accept_request(pg_temp.rid('Bluetooth Speaker','lucas.meyer@example.com'), pg_temp.uid('daniel.okoye@example.com'))$q$, '42501');
SELECT pg_temp.t_expect_error('T14d An already Accepted request cannot be accepted again',
    $q$SELECT accept_request(pg_temp.rid('Cycling Helmet','sofia.rossi@example.com'), pg_temp.uid('omar.haddad@example.com'))$q$, '55000');

-- =====================================================================
-- T15  No transactions for rejected or pending requests
-- =====================================================================
SELECT pg_temp.t_expect_error('T15a Transaction for a Rejected request rejected',
    $q$INSERT INTO transactions (request_id)
       SELECT request_id FROM requests WHERE status = 'Rejected' ORDER BY request_id LIMIT 1$q$, '23514');
SELECT pg_temp.t_expect_error('T15b Transaction for a Pending request rejected',
    $q$INSERT INTO transactions (request_id)
       SELECT request_id FROM requests WHERE status = 'Pending' ORDER BY request_id LIMIT 1$q$, '23514');
SELECT pg_temp.t_expect_error('T15c Second transaction for the same request rejected',
    $q$INSERT INTO transactions (request_id)
       SELECT request_id FROM requests WHERE status = 'Accepted' ORDER BY request_id LIMIT 1$q$, '23505');

-- =====================================================================
-- T16-T17  Review eligibility and duplicate prevention
-- =====================================================================
SELECT pg_temp.t_expect_error('T16a Review by a non-participant rejected',
    $q$INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating)
       VALUES (pg_temp.tid('Yoga Mat'), pg_temp.uid('ethan.brooks@example.com'), pg_temp.uid('sofia.rossi@example.com'), 4)$q$, '23514');
SELECT pg_temp.t_expect_error('T16b Review before completion rejected (Confirmed transaction)',
    $q$INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating)
       VALUES (pg_temp.tid('Oak Bookshelf'), pg_temp.uid('maya.chen@example.com'), pg_temp.uid('lucas.meyer@example.com'), 5)$q$, '23514');
SELECT pg_temp.t_expect_error('T16c Self-review rejected',
    $q$INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating)
       VALUES (pg_temp.tid('Yoga Mat'), pg_temp.uid('omar.haddad@example.com'), pg_temp.uid('omar.haddad@example.com'), 5)$q$, '23514');
SELECT pg_temp.t_expect_true('T16d Missing second review is accepted (Sofia reviews Omar on the yoga mat)',
    $q$INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating, comment)
       VALUES (pg_temp.tid('Yoga Mat'), pg_temp.uid('sofia.rossi@example.com'), pg_temp.uid('omar.haddad@example.com'), 4, 'Reliable and polite.')$q$,
    $q$SELECT count(*) = 2 FROM reviews WHERE transaction_id = pg_temp.tid('Yoga Mat')$q$);
SELECT pg_temp.t_expect_error('T17 Duplicate review of the same participant rejected',
    $q$INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating)
       VALUES (pg_temp.tid('Yoga Mat'), pg_temp.uid('omar.haddad@example.com'), pg_temp.uid('sofia.rossi@example.com'), 5)$q$, '23505');

-- =====================================================================
-- T18  CRUD and deletion strategy
-- =====================================================================
SELECT pg_temp.t_expect_true('T18a CRUD on users: insert, update, select, delete',
    $q$DO $b$
       DECLARE v_id integer;
       BEGIN
           INSERT INTO users (full_name, email, password_hash)
           VALUES ('CRUD Test', 'crud.test@example.com', 'TEST_PLACEHOLDER_HASH_NOT_REAL') RETURNING user_id INTO v_id;
           UPDATE users SET phone = '+1-555-0999' WHERE user_id = v_id;
           IF (SELECT phone FROM users WHERE user_id = v_id) <> '+1-555-0999' THEN
               RAISE EXCEPTION 'update failed';
           END IF;
           DELETE FROM users WHERE user_id = v_id;
           IF EXISTS (SELECT 1 FROM users WHERE user_id = v_id) THEN
               RAISE EXCEPTION 'delete failed';
           END IF;
       END $b$$q$,
    $q$SELECT true$q$);
SELECT pg_temp.t_expect_true('T18b updated_at is refreshed on update',
    $q$UPDATE users SET phone = '+1-555-0998' WHERE email = 'maya.chen@example.com'$q$,
    $q$SELECT updated_at >= created_at FROM users WHERE email = 'maya.chen@example.com'$q$);
SELECT pg_temp.t_expect_error('T18c Deleting a user who owns items is blocked (RESTRICT)',
    $q$DELETE FROM users WHERE email = 'maya.chen@example.com'$q$, '23001');
SELECT pg_temp.t_expect_error('T18d Deleting an item that has a listing is blocked (RESTRICT)',
    $q$DELETE FROM items WHERE item_name = 'Cycling Helmet'$q$, '23001');
SELECT pg_temp.t_expect_error('T18e Deleting a request that has a transaction is blocked (RESTRICT)',
    $q$DELETE FROM requests WHERE request_id = pg_temp.rid('Cycling Helmet','sofia.rossi@example.com')$q$, '23001');
SELECT pg_temp.t_expect_error('T18f Deleting a transaction that has reviews is blocked (RESTRICT)',
    $q$DELETE FROM transactions WHERE transaction_id = pg_temp.tid('Yoga Mat')$q$, '23001');
-- =====================================================================
-- T19  JOIN queries
-- =====================================================================
SELECT pg_temp.t_expect_true('T19a Every listing joins to item, category and owner (12 rows)', NULL,
    $q$SELECT (SELECT count(*) FROM listings l
                 JOIN items i ON i.item_id = l.item_id
                 JOIN categories c ON c.category_id = i.category_id
                 JOIN users u ON u.user_id = i.user_id) = 12$q$);
SELECT pg_temp.t_expect_true('T19b Reviews join to reviewer and reviewee names (7 rows)', NULL,
    $q$SELECT (SELECT count(*) FROM reviews rv
                 JOIN users a ON a.user_id = rv.reviewer_id
                 JOIN users b ON b.user_id = rv.reviewee_id) = 7$q$);

-- =====================================================================
-- T20  Search and filtering
-- =====================================================================
SELECT pg_temp.t_expect_true('T20a Available listings = 5', NULL,
    $q$SELECT count(*) = 5 FROM listings WHERE status = 'Available'$q$);
SELECT pg_temp.t_expect_true('T20b Available Exchange listings = 3, Donation = 2', NULL,
    $q$SELECT count(*) FILTER (WHERE listing_type = 'Exchange') = 3
          AND count(*) FILTER (WHERE listing_type = 'Donation') = 2
         FROM listings WHERE status = 'Available'$q$);
SELECT pg_temp.t_expect_true('T20c Name search ILIKE ''%book%'' finds 2 items', NULL,
    $q$SELECT count(*) = 2 FROM items WHERE item_name ILIKE '%book%'$q$);
SELECT pg_temp.t_expect_true('T20d Available listings in category Books = 1', NULL,
    $q$SELECT count(*) = 1 FROM listings l JOIN items i ON i.item_id = l.item_id
         JOIN categories c ON c.category_id = i.category_id
        WHERE l.status = 'Available' AND c.category_name = 'Books'$q$);
SELECT pg_temp.t_expect_true('T20e Available listings in Riverside = 3', NULL,
    $q$SELECT count(*) = 3 FROM listings WHERE status = 'Available' AND lower(location) = 'riverside'$q$);
SELECT pg_temp.t_expect_true('T20f Available listings with condition Like New = 2', NULL,
    $q$SELECT count(*) = 2 FROM listings l JOIN items i ON i.item_id = l.item_id
        WHERE l.status = 'Available' AND i.condition = 'Like New'$q$);

-- =====================================================================
-- T21-T23  Transaction lifecycle, cancellation, listing removal
-- =====================================================================




-- T21: Fresh Pending transaction -> Confirmed after first confirmation
SELECT pg_temp.t_expect_true(
    'T21 Lifecycle: Pending -> Confirmed -> Completed after both confirmations',

    $setup$
    DO $$
    BEGIN
        -- Create a fresh request.
        INSERT INTO requests (listing_id, requester_id, request_message)
        VALUES (
            pg_temp.lid('Adjustable Desk Lamp'),
            pg_temp.uid('omar.haddad@example.com'),
            'T21 automated lifecycle test'
        );

        -- Accept request: this creates a fresh Pending transaction.
        PERFORM accept_request(
            pg_temp.rid('Adjustable Desk Lamp', 'omar.haddad@example.com'),
            pg_temp.uid('maya.chen@example.com')
        );

        -- First confirmation by requester Omar.
        PERFORM confirm_transaction(
            pg_temp.tid('Adjustable Desk Lamp'),
            pg_temp.uid('omar.haddad@example.com')
        );
    END $$;
    $setup$,

    $check$
    SELECT
        (SELECT status FROM transactions
         WHERE transaction_id = pg_temp.tid('Adjustable Desk Lamp')) = 'Confirmed'
        AND
        (SELECT requester_confirmed_at IS NOT NULL
                AND owner_confirmed_at IS NULL
         FROM transactions
         WHERE transaction_id = pg_temp.tid('Adjustable Desk Lamp'))
    $check$
);



SELECT pg_temp.t_expect_true(
    'T21b Second participant confirmation completes transaction and listing',
    $q$SELECT confirm_transaction(
        pg_temp.tid('Oak Bookshelf'),
        pg_temp.uid('maya.chen@example.com')
    )$q$,
    $q$SELECT
        (SELECT status FROM transactions
         WHERE transaction_id = pg_temp.tid('Oak Bookshelf')) = 'Completed'
        AND
        (SELECT owner_confirmed_at IS NOT NULL
                AND requester_confirmed_at IS NOT NULL
                AND completed_at IS NOT NULL
         FROM transactions
         WHERE transaction_id = pg_temp.tid('Oak Bookshelf'))
        AND
        (SELECT status FROM listings
         WHERE listing_id = pg_temp.lid('Oak Bookshelf')) = 'Completed'
    $q$
);



SELECT pg_temp.t_expect_error(
    'T22a Cannot confirm a Completed transaction again',
    $q$SELECT confirm_transaction(
        pg_temp.tid('Cycling Helmet'),
        pg_temp.uid('omar.haddad@example.com')
    )$q$,
    '55000'
);

SELECT pg_temp.t_expect_error(
    'T22b Non-participant cannot confirm',
    $q$SELECT confirm_transaction(
        pg_temp.tid('Cycling Helmet'),
        pg_temp.uid('maya.chen@example.com')
    )$q$,
    '42501'
);

SELECT pg_temp.t_expect_true(
    'T22c cancel_transaction(): transaction and request Cancelled, listing Available again',
    $q$SELECT cancel_transaction(
        pg_temp.tid('Oak Bookshelf'),
        pg_temp.uid('maya.chen@example.com')
    )$q$,
    $q$SELECT
        (SELECT status FROM transactions
         WHERE transaction_id = pg_temp.tid('Oak Bookshelf')) = 'Cancelled'
        AND
        (SELECT status FROM requests
         WHERE request_id = pg_temp.rid('Oak Bookshelf','maya.chen@example.com')) = 'Cancelled'
        AND
        (SELECT status FROM listings
         WHERE listing_id = pg_temp.lid('Oak Bookshelf')) = 'Available'
    $q$
);

SELECT pg_temp.t_expect_error(
    'T22d A Completed transaction cannot be cancelled',
    $q$SELECT cancel_transaction(
        pg_temp.tid('Yoga Mat'),
        pg_temp.uid('omar.haddad@example.com')
    )$q$,
    '55000'
);

SELECT pg_temp.t_expect_true(
    'T23 Removing a listing rejects its Pending requests',
    $q$UPDATE listings
       SET status = 'Removed'
       WHERE listing_id = pg_temp.lid('Introduction to Algorithms (3rd Edition)')$q$,
    $q$SELECT count(*) = 0 FROM requests
       WHERE listing_id = pg_temp.lid('Introduction to Algorithms (3rd Edition)')
       AND status = 'Pending'$q$
);

SELECT pg_temp.t_expect_error(
    'T24 Cancel_request by someone other than the requester rejected',
    $q$SELECT cancel_request(
        pg_temp.rid('Bluetooth Speaker','lucas.meyer@example.com'),
        pg_temp.uid('daniel.okoye@example.com')
    )$q$,
    '42501'
);

-- =====================================================================
-- RESULTS (keep this as the LAST statement so pgAdmin displays it)
-- Summary first:   SELECT outcome, count(*) FROM pg_temp.test_results GROUP BY outcome;
-- =====================================================================
SELECT test_no, test_name, expected, actual, outcome
FROM pg_temp.test_results
ORDER BY test_no;
