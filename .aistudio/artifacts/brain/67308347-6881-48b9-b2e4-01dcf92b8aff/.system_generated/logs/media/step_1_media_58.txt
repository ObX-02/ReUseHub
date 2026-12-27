-- =====================================================================
-- 04_seed_data.sql
-- ReUseHub - realistic sample data (PostgreSQL 18)
-- Run inside re_use_hub_db AFTER files 02 and 03. Safe to re-run:
-- every insert is guarded (ON CONFLICT / NOT EXISTS / state checks).
--
-- Requests are created and decided through the same workflow functions
-- the backend uses (accept_request, reject_request, ...), so the seed
-- data also demonstrates the full lifecycle.
--
-- PASSWORDS: password_hash holds a NON-LOGIN placeholder, not a real hash
-- and not a real password. Seed accounts cannot log in until a hash made
-- by the backend (e.g. werkzeug generate_password_hash) is written, see
-- the backend integration guide. No credentials are stored here.
--
-- Resulting state (used by the expected values in 05_test_queries.sql):
--   9 users, 8 categories, 13 items (12 listed, 1 unlisted), 12 listings
--   Listings: 5 Available, 2 Reserved, 4 Completed, 1 Removed
--   Requests: 5 Pending, 6 Accepted, 3 Rejected, 1 Cancelled (15 total)
--   Transactions: 1 Pending, 1 Confirmed, 4 Completed
--   Reviews: 7
-- =====================================================================

BEGIN;

DO $$
BEGIN
    IF current_database() <> 're_use_hub_db' THEN
        RAISE EXCEPTION 'Wrong database: connected to "%", expected "re_use_hub_db"', current_database();
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. Categories
-- ---------------------------------------------------------------------
INSERT INTO categories (category_name, description) VALUES
    ('Books',            'Textbooks, novels and reference books'),
    ('Electronics',      'Gadgets, chargers, speakers and small appliances'),
    ('Clothing',         'Clothes, shoes and accessories'),
    ('Furniture',        'Shelves, chairs, tables and storage'),
    ('Household Items',  'Kitchenware, lamps and everyday home goods'),
    ('Stationery',       'Calculators, notebooks and study supplies'),
    ('Sports Equipment', 'Fitness gear, protective equipment and outdoor sports items'),
    ('Other',            'Anything that does not fit another category')
ON CONFLICT (category_name) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. Users (1 admin, 6 active users, 1 suspended, 1 inactive)
-- ---------------------------------------------------------------------
INSERT INTO users (full_name, email, password_hash, phone, location, role, account_status)
SELECT v.full_name, v.email, 'SEED_PLACEHOLDER_HASH__REPLACE_BEFORE_LOGIN',
       v.phone, v.location, v.role, v.account_status
FROM (VALUES
    ('Alice Morgan',  'admin@reusehub.example',       '+1-555-0100', 'University District', 'admin', 'active'),
    ('Maya Chen',     'maya.chen@example.com',        '+1-555-0101', 'Riverside',           'user',  'active'),
    ('Omar Haddad',   'omar.haddad@example.com',      '+1-555-0102', 'Maple Heights',       'user',  'active'),
    ('Priya Nair',    'priya.nair@example.com',       '+1-555-0103', 'Old Town',            'user',  'active'),
    ('Lucas Meyer',   'lucas.meyer@example.com',      '+1-555-0104', 'Lakeview',            'user',  'active'),
    ('Sofia Rossi',   'sofia.rossi@example.com',      '+1-555-0105', 'University District', 'user',  'active'),
    ('Daniel Okoye',  'daniel.okoye@example.com',     '+1-555-0106', 'Riverside',           'user',  'active'),
    ('Ethan Brooks',  'ethan.brooks@example.com',     '+1-555-0107', 'Old Town',            'user',  'suspended'),
    ('Hannah Lee',    'hannah.lee@example.com',       '+1-555-0108', 'Lakeview',            'user',  'inactive')
) AS v(full_name, email, phone, location, role, account_status)
ON CONFLICT (email) DO NOTHING;

-- ---------------------------------------------------------------------
-- 3. Items (item_name is unique within the seed; used for lookups below)
-- ---------------------------------------------------------------------
INSERT INTO items (user_id, category_id, item_name, description, condition, image_url)
SELECT u.user_id, c.category_id, v.item_name, v.description, v.condition, v.image_url
FROM (VALUES
    ('maya.chen@example.com',    'Books',            'Introduction to Algorithms (3rd Edition)', 'Hardcover CS textbook, light highlighting in chapters 1-6.', 'Good',     '/uploads/items/intro-algorithms.jpg'),
    ('maya.chen@example.com',    'Household Items',  'Adjustable Desk Lamp',                     'LED desk lamp with three brightness levels.',               'Like New', '/uploads/items/desk-lamp.jpg'),
    ('maya.chen@example.com',    'Other',            'Spare Backpack',                           '25L backpack, not yet published as a listing.',             'Good',     '/uploads/items/backpack.jpg'),
    ('omar.haddad@example.com',  'Sports Equipment', 'Cycling Helmet',                           'Adult size M helmet, no crashes, new pads included.',       'Good',     '/uploads/items/cycling-helmet.jpg'),
    ('omar.haddad@example.com',  'Stationery',       'Casio fx-991 Scientific Calculator',       'Fully working, includes cover.',                            'Like New', '/uploads/items/calculator.jpg'),
    ('priya.nair@example.com',   'Clothing',         'Winter Jacket (Size M)',                   'Warm waterproof jacket, zipper works perfectly.',           'Good',     '/uploads/items/winter-jacket.jpg'),
    ('priya.nair@example.com',   'Electronics',      'Bluetooth Speaker',                        'Portable speaker, battery holds about 4 hours.',            'Fair',     '/uploads/items/bt-speaker.jpg'),
    ('lucas.meyer@example.com',  'Furniture',        'Oak Bookshelf',                            'Five-shelf solid oak bookshelf, 180 cm tall. Pickup only.', 'Good',     '/uploads/items/oak-bookshelf.jpg'),
    ('lucas.meyer@example.com',  'Other',            'Strategy Board Game Collection',           'Three complete strategy games with all pieces.',            'Like New', '/uploads/items/board-games.jpg'),
    ('sofia.rossi@example.com',  'Sports Equipment', 'Yoga Mat',                                 '6 mm mat with carrying strap.',                             'Like New', '/uploads/items/yoga-mat.jpg'),
    ('sofia.rossi@example.com',  'Electronics',      'Old Laptop Charger',                       '65W charger, fits several older laptop models.',            'Fair',     '/uploads/items/laptop-charger.jpg'),
    ('daniel.okoye@example.com', 'Household Items',  'Non-stick Cookware Set',                   'Pots and pans, 5 pieces, coating still intact.',            'Good',     '/uploads/items/cookware.jpg'),
    ('daniel.okoye@example.com', 'Books',            'Fantasy Novel Collection (10 books)',      'Ten paperback fantasy novels in a box.',                    'Good',     '/uploads/items/fantasy-novels.jpg')
) AS v(owner_email, category_name, item_name, description, condition, image_url)
JOIN users      u ON u.email = v.owner_email
JOIN categories c ON c.category_name = v.category_name
WHERE NOT EXISTS (SELECT 1 FROM items i WHERE i.user_id = u.user_id AND i.item_name = v.item_name);

-- ---------------------------------------------------------------------
-- 4. Listings (12 of the 13 items; 'Spare Backpack' stays unlisted to
--    show the item/listing distinction). All start as Available.
-- ---------------------------------------------------------------------
INSERT INTO listings (item_id, listing_type, exchange_preferences, location)
SELECT i.item_id, v.listing_type, v.exchange_preferences, v.location
FROM (VALUES
    ('Introduction to Algorithms (3rd Edition)', 'Donation', NULL,                                        'Riverside'),
    ('Adjustable Desk Lamp',                     'Exchange', 'Looking for stationery or a small shelf',   'Riverside'),
    ('Cycling Helmet',                           'Donation', NULL,                                        'Maple Heights'),
    ('Casio fx-991 Scientific Calculator',       'Exchange', 'Open to a notebook set or a USB drive',     'Maple Heights'),
    ('Winter Jacket (Size M)',                   'Donation', NULL,                                        'Old Town'),
    ('Bluetooth Speaker',                        'Exchange', 'Interested in books or board games',        'Old Town'),
    ('Oak Bookshelf',                            'Donation', NULL,                                        'Lakeview'),
    ('Strategy Board Game Collection',           'Exchange', 'Happy to swap for puzzles or card games',   'Lakeview'),
    ('Yoga Mat',                                 'Donation', NULL,                                        'University District'),
    ('Old Laptop Charger',                       'Donation', NULL,                                        'University District'),
    ('Non-stick Cookware Set',                   'Donation', NULL,                                        'Riverside'),
    ('Fantasy Novel Collection (10 books)',      'Exchange', 'Would like science-fiction paperbacks',     'Riverside')
) AS v(item_name, listing_type, exchange_preferences, location)
JOIN items i ON i.item_name = v.item_name
ON CONFLICT (item_id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 5. Seed helpers (session-only; vanish when the connection closes)
-- ---------------------------------------------------------------------
-- Creates the request if missing, then applies an action while it is Pending.
-- p_action: 'none' | 'accept' | 'reject' | 'cancel'
CREATE OR REPLACE FUNCTION pg_temp.seed_request(p_item text, p_requester_email text,
                                                p_message text, p_action text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_listing   integer;
    v_owner     integer;
    v_requester integer;
    v_req       integer;
    v_status    varchar;
BEGIN
    SELECT l.listing_id, i.user_id INTO v_listing, v_owner
      FROM listings l JOIN items i ON i.item_id = l.item_id
     WHERE i.item_name = p_item;
    SELECT user_id INTO v_requester FROM users WHERE email = p_requester_email;
    IF v_listing IS NULL OR v_requester IS NULL THEN
        RAISE EXCEPTION 'Seed lookup failed for item "%" / requester "%"', p_item, p_requester_email;
    END IF;

    SELECT request_id INTO v_req FROM requests
     WHERE listing_id = v_listing AND requester_id = v_requester;
    IF v_req IS NULL THEN
        INSERT INTO requests (listing_id, requester_id, request_message)
        VALUES (v_listing, v_requester, p_message) RETURNING request_id INTO v_req;
    END IF;

    SELECT status INTO v_status FROM requests WHERE request_id = v_req;
    IF v_status = 'Pending' THEN
        IF    p_action = 'accept' THEN PERFORM accept_request(v_req, v_owner);
        ELSIF p_action = 'reject' THEN PERFORM reject_request(v_req, v_owner);
        ELSIF p_action = 'cancel' THEN PERFORM cancel_request(v_req, v_requester);
        END IF;
    END IF;
END $$;

-- Moves a transaction forward using owner and requester confirmations.
CREATE OR REPLACE FUNCTION pg_temp.seed_advance(p_item text, p_target text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_txn       integer;
    v_owner     integer;
    v_requester integer;
    v_status    varchar;
BEGIN
    SELECT t.transaction_id, i.user_id, r.requester_id, t.status
      INTO v_txn, v_owner, v_requester, v_status
      FROM items i
      JOIN listings l ON l.item_id = i.item_id
      JOIN requests r ON r.listing_id = l.listing_id AND r.status = 'Accepted'
      JOIN transactions t ON t.request_id = r.request_id
     WHERE i.item_name = p_item;

    IF v_txn IS NULL THEN
        RAISE EXCEPTION 'No transaction found for item "%"', p_item;
    END IF;

    IF v_status = 'Pending' THEN
        PERFORM confirm_transaction(v_txn, v_owner);
        v_status := 'Confirmed';
    END IF;

    IF p_target = 'Completed' AND v_status = 'Confirmed' THEN
        PERFORM confirm_transaction(v_txn, v_requester);
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- 6. Requests and their decisions
-- ---------------------------------------------------------------------
-- Maya's textbook: two Pending requests
SELECT pg_temp.seed_request('Introduction to Algorithms (3rd Edition)', 'omar.haddad@example.com',  'Hi Maya, I am taking an algorithms course this term and would really use this book.', 'none');
SELECT pg_temp.seed_request('Introduction to Algorithms (3rd Edition)', 'priya.nair@example.com',   'Hello! I would love this textbook for self-study. I can pick it up this weekend.', 'none');

-- Omar's helmet: Daniel (auto-Rejected) and Sofia (Accepted, transaction stays Pending)
SELECT pg_temp.seed_request('Cycling Helmet', 'daniel.okoye@example.com', 'Hi, I just started cycling to work. Is the helmet still free?', 'none');
SELECT pg_temp.seed_request('Cycling Helmet', 'sofia.rossi@example.com',  'I would really appreciate the helmet, I can collect it tomorrow.', 'accept');

-- Omar's calculator (Exchange): Priya accepted -> Completed
SELECT pg_temp.seed_request('Casio fx-991 Scientific Calculator', 'priya.nair@example.com', 'I can offer a pack of notebooks in exchange.', 'accept');

-- Priya's jacket: Maya (auto-Rejected) and Lucas (Accepted -> Completed)
SELECT pg_temp.seed_request('Winter Jacket (Size M)', 'maya.chen@example.com',  'It would be perfect for the coming winter, thank you!', 'none');
SELECT pg_temp.seed_request('Winter Jacket (Size M)', 'lucas.meyer@example.com','Hi Priya, I am looking for a warm jacket and this fits what I need.', 'accept');

-- Priya's speaker (Exchange): two Pending requests
SELECT pg_temp.seed_request('Bluetooth Speaker', 'lucas.meyer@example.com',  'I can offer two paperback novels for it.', 'none');
SELECT pg_temp.seed_request('Bluetooth Speaker', 'daniel.okoye@example.com', 'Would you swap it for a board game?', 'none');

-- Lucas's bookshelf: Maya accepted -> Confirmed
SELECT pg_temp.seed_request('Oak Bookshelf', 'maya.chen@example.com', 'I have a van and can pick the shelf up on Saturday.', 'accept');

-- Lucas's board games (Exchange): Sofia Rejected, Maya Cancelled, Omar Pending
SELECT pg_temp.seed_request('Strategy Board Game Collection', 'sofia.rossi@example.com', 'Could I swap a card game collection for these?', 'reject');
SELECT pg_temp.seed_request('Strategy Board Game Collection', 'maya.chen@example.com',   'Interested, but I may not be able to collect it this month.', 'cancel');
SELECT pg_temp.seed_request('Strategy Board Game Collection', 'omar.haddad@example.com', 'I have two puzzles to swap if you are interested.', 'none');

-- Sofia's yoga mat: Omar accepted -> Completed
SELECT pg_temp.seed_request('Yoga Mat', 'omar.haddad@example.com', 'I would like to start yoga, could I have the mat?', 'accept');

-- Daniel's novels (Exchange): Priya accepted -> Completed
SELECT pg_temp.seed_request('Fantasy Novel Collection (10 books)', 'priya.nair@example.com', 'I can swap five science-fiction paperbacks.', 'accept');

-- Sofia's old charger: owner removes the listing (no requests were made)
UPDATE listings SET status = 'Removed'
 WHERE status = 'Available'
   AND item_id = (SELECT item_id FROM items WHERE item_name = 'Old Laptop Charger');

-- ---------------------------------------------------------------------
-- 7. Transaction progress
-- ---------------------------------------------------------------------
SELECT pg_temp.seed_advance('Casio fx-991 Scientific Calculator', 'Completed');
SELECT pg_temp.seed_advance('Winter Jacket (Size M)',             'Completed');
SELECT pg_temp.seed_advance('Oak Bookshelf',                      'Confirmed');
SELECT pg_temp.seed_advance('Yoga Mat',                           'Completed');
SELECT pg_temp.seed_advance('Fantasy Novel Collection (10 books)','Completed');
-- Cycling Helmet transaction intentionally stays Pending.

-- ---------------------------------------------------------------------
-- 8. Reviews (only possible on Completed transactions)
-- ---------------------------------------------------------------------
INSERT INTO reviews (transaction_id, reviewer_id, reviewee_id, rating, comment)
SELECT t.transaction_id, ru.user_id, eu.user_id, v.rating::smallint, v.comment
FROM (VALUES
    ('Casio fx-991 Scientific Calculator',  'priya.nair@example.com',   'omar.haddad@example.com',  5, 'Calculator was exactly as described and Omar was very friendly.'),
    ('Casio fx-991 Scientific Calculator',  'omar.haddad@example.com',  'priya.nair@example.com',   4, 'Smooth exchange, the notebooks were a nice touch.'),
    ('Winter Jacket (Size M)',              'lucas.meyer@example.com',  'priya.nair@example.com',   5, 'Great jacket, thank you so much for the donation!'),
    ('Winter Jacket (Size M)',              'priya.nair@example.com',   'lucas.meyer@example.com',  4, 'Easy pickup, polite and on time.'),
    ('Yoga Mat',                            'omar.haddad@example.com',  'sofia.rossi@example.com',  3, 'The mat was fine, but pickup was delayed by an hour.'),
    ('Fantasy Novel Collection (10 books)', 'priya.nair@example.com',   'daniel.okoye@example.com', 5, 'The books were in excellent condition. Very happy with the swap.'),
    ('Fantasy Novel Collection (10 books)', 'daniel.okoye@example.com', 'priya.nair@example.com',   3, 'Friendly, but it took two weeks to arrange the handover.')
) AS v(item_name, reviewer_email, reviewee_email, rating, comment)
JOIN items        i  ON i.item_name = v.item_name
JOIN listings     l  ON l.item_id = i.item_id
JOIN requests     r  ON r.listing_id = l.listing_id AND r.status = 'Accepted'
JOIN transactions t  ON t.request_id = r.request_id
JOIN users        ru ON ru.email = v.reviewer_email
JOIN users        eu ON eu.email = v.reviewee_email
ON CONFLICT (transaction_id, reviewer_id, reviewee_id) DO NOTHING;

COMMIT;

-- Quick verification of row counts (expected: 9, 8, 13, 12, 15, 6, 7)
SELECT (SELECT count(*) FROM users)        AS users,
       (SELECT count(*) FROM categories)   AS categories,
       (SELECT count(*) FROM items)        AS items,
       (SELECT count(*) FROM listings)     AS listings,
       (SELECT count(*) FROM requests)     AS requests,
       (SELECT count(*) FROM transactions) AS transactions,
       (SELECT count(*) FROM reviews)      AS reviews;
