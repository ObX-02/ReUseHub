-- =====================================================================
-- 07_database_views.sql
-- ReUseHub - read-only views (PostgreSQL 18)
-- Run inside re_use_hub_db after 02-04. Re-runnable (CREATE OR REPLACE).
--
-- Why views: the same joins are needed by both backend developers and by
-- the admin screens. Views give them ONE shared definition and stable
-- column names. Views are NOT extra business tables: the database still
-- has exactly seven tables. They hold no data of their own.
-- =====================================================================

BEGIN;

DO $$
BEGIN
    IF current_database() <> 're_use_hub_db' THEN
        RAISE EXCEPTION 'Wrong database: connected to "%", expected "re_use_hub_db"', current_database();
    END IF;
END $$;

-- V1. Browse page: public listing data (no owner e-mail/phone on purpose)
CREATE OR REPLACE VIEW v_listing_details AS
SELECT l.listing_id,
       l.status           AS listing_status,
       l.listing_type,
       l.exchange_preferences,
       l.location,
       l.listed_at,
       i.item_id,
       i.item_name,
       i.description,
       i.condition,
       i.image_url,
       c.category_id,
       c.category_name,
       u.user_id          AS owner_id,
       u.full_name        AS owner_name,
       u.profile_image    AS owner_profile_image
FROM listings l
JOIN items i      ON i.item_id = l.item_id
JOIN categories c ON c.category_id = i.category_id
JOIN users u      ON u.user_id = i.user_id;

-- V2. Requests with item, requester and owner (owner/requester dashboards, admin)
CREATE OR REPLACE VIEW v_request_details AS
SELECT r.request_id,
       r.status           AS request_status,
       r.request_message,
       r.requested_at,
       r.updated_at,
       l.listing_id,
       l.status           AS listing_status,
       i.item_id,
       i.item_name,
       req.user_id        AS requester_id,
       req.full_name      AS requester_name,
       own.user_id        AS owner_id,
       own.full_name      AS owner_name
FROM requests r
JOIN listings l ON l.listing_id = r.listing_id
JOIN items i    ON i.item_id = l.item_id
JOIN users req  ON req.user_id = r.requester_id
JOIN users own  ON own.user_id = i.user_id;

-- V3. Transactions with both participants (history pages, admin monitoring)
CREATE OR REPLACE VIEW v_transaction_details AS
SELECT t.transaction_id,
       t.status           AS transaction_status,
       t.transaction_date,
       t.owner_confirmed_at,
       t.requester_confirmed_at,
       (t.owner_confirmed_at IS NOT NULL) AS owner_confirmed,
       (t.requester_confirmed_at IS NOT NULL) AS requester_confirmed,
       t.completed_at,
       r.request_id,
       l.listing_id,
       l.listing_type,
       i.item_id,
       i.item_name,
       req.user_id        AS receiver_id,
       req.full_name      AS receiver_name,
       own.user_id        AS giver_id,
       own.full_name      AS giver_name
FROM transactions t
JOIN requests r ON r.request_id = t.request_id
JOIN listings l ON l.listing_id = r.listing_id
JOIN items i    ON i.item_id = l.item_id
JOIN users req  ON req.user_id = r.requester_id
JOIN users own  ON own.user_id = i.user_id;

-- V4. Reviews with names (profile pages, admin)
CREATE OR REPLACE VIEW v_review_details AS
SELECT rv.review_id,
       rv.transaction_id,
       rv.rating,
       rv.comment,
       rv.created_at,
       rv.reviewer_id,
       a.full_name        AS reviewer_name,
       rv.reviewee_id,
       b.full_name        AS reviewee_name,
       i.item_name
FROM reviews rv
JOIN users a        ON a.user_id = rv.reviewer_id
JOIN users b        ON b.user_id = rv.reviewee_id
JOIN transactions t ON t.transaction_id = rv.transaction_id
JOIN requests r     ON r.request_id = t.request_id
JOIN listings l     ON l.listing_id = r.listing_id
JOIN items i        ON i.item_id = l.item_id;

-- V5. Average rating per user (users without reviews: NULL average, 0 count)
CREATE OR REPLACE VIEW v_user_rating_summary AS
SELECT u.user_id,
       u.full_name,
       round(avg(rv.rating), 2) AS average_rating,
       count(rv.review_id)      AS review_count
FROM users u
LEFT JOIN reviews rv ON rv.reviewee_id = u.user_id
GROUP BY u.user_id, u.full_name;

COMMENT ON VIEW v_listing_details       IS 'Browse/detail pages: listing + item + category + owner (public fields only)';
COMMENT ON VIEW v_request_details       IS 'Requests with item, requester and owner names';
COMMENT ON VIEW v_transaction_details   IS 'Transactions with item, receiver (requester) and giver (owner)';
COMMENT ON VIEW v_review_details        IS 'Reviews with reviewer, reviewee and item names';
COMMENT ON VIEW v_user_rating_summary   IS 'Average rating and review count per user';

-- Least privilege: the application role may read the views
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'reuse_app') THEN
        GRANT SELECT ON v_listing_details, v_request_details, v_transaction_details,
                        v_review_details, v_user_rating_summary TO reuse_app;
    END IF;
END $$;

COMMIT;

-- Verify (expected on seed data: 12, 15, 6, 7, 9 rows)
SELECT (SELECT count(*) FROM v_listing_details)     AS listings,
       (SELECT count(*) FROM v_request_details)     AS requests,
       (SELECT count(*) FROM v_transaction_details) AS transactions,
       (SELECT count(*) FROM v_review_details)      AS reviews,
       (SELECT count(*) FROM v_user_rating_summary) AS users;
