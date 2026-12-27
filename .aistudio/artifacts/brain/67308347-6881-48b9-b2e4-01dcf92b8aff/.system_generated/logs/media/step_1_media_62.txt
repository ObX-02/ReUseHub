-- =========================================================
-- ReUseHub - Materialized Views
-- Database: re_use_hub_db
-- PostgreSQL 18+
-- Total Materialized Views: 5
-- =========================================================

-- Safety check: make sure we are using the correct database.
DO $$
BEGIN
    IF current_database() <> 're_use_hub_db' THEN
        RAISE EXCEPTION
            'Wrong database! Expected re_use_hub_db.';
    END IF;
END $$;


-- =========================================================
-- 1. USER RATING SUMMARY
-- Average rating and total reviews for each user.
-- Source: existing normal view v_user_rating_summary
-- =========================================================

DROP MATERIALIZED VIEW IF EXISTS mv_user_rating_summary;

CREATE MATERIALIZED VIEW mv_user_rating_summary AS
SELECT
    user_id,
    full_name,
    average_rating,
    review_count
FROM v_user_rating_summary
WITH DATA;

CREATE UNIQUE INDEX idx_mv_user_rating_summary_user_id
ON mv_user_rating_summary (user_id);


-- =========================================================
-- 2. CATEGORY LISTING STATISTICS
-- Items and listing counts for every category.
-- =========================================================

DROP MATERIALIZED VIEW IF EXISTS mv_category_listing_stats;

CREATE MATERIALIZED VIEW mv_category_listing_stats AS
SELECT
    c.category_id,
    c.category_name,

    COUNT(DISTINCT i.item_id) AS total_items,

    COUNT(DISTINCT l.listing_id) AS total_listings,

    COUNT(DISTINCT l.listing_id)
        FILTER (WHERE l.status = 'Available')
        AS available_listings,

    COUNT(DISTINCT l.listing_id)
        FILTER (WHERE l.status = 'Reserved')
        AS reserved_listings,

    COUNT(DISTINCT l.listing_id)
        FILTER (WHERE l.status = 'Completed')
        AS completed_listings,

    COUNT(DISTINCT l.listing_id)
        FILTER (WHERE l.status = 'Removed')
        AS removed_listings

FROM categories c
LEFT JOIN items i
    ON i.category_id = c.category_id
LEFT JOIN listings l
    ON l.item_id = i.item_id

GROUP BY
    c.category_id,
    c.category_name

WITH DATA;

CREATE UNIQUE INDEX idx_mv_category_listing_stats_category_id
ON mv_category_listing_stats (category_id);


-- =========================================================
-- 3. USER ACTIVITY SUMMARY
-- Activity statistics for every registered user.
-- =========================================================

DROP MATERIALIZED VIEW IF EXISTS mv_user_activity_summary;

CREATE MATERIALIZED VIEW mv_user_activity_summary AS
SELECT
    u.user_id,
    u.full_name,
    u.role,
    u.account_status,

    (
        SELECT COUNT(*)
        FROM items i
        WHERE i.user_id = u.user_id
    ) AS total_items,

    (
        SELECT COUNT(*)
        FROM items i
        INNER JOIN listings l
            ON l.item_id = i.item_id
        WHERE i.user_id = u.user_id
    ) AS total_listings,

    (
        SELECT COUNT(*)
        FROM requests r
        WHERE r.requester_id = u.user_id
    ) AS total_requests,

    (
        SELECT COUNT(DISTINCT t.transaction_id)
        FROM transactions t
        INNER JOIN requests r
            ON r.request_id = t.request_id
        INNER JOIN listings l
            ON l.listing_id = r.listing_id
        INNER JOIN items i
            ON i.item_id = l.item_id
        WHERE
            r.requester_id = u.user_id
            OR i.user_id = u.user_id
    ) AS total_transactions,

    (
        SELECT COUNT(*)
        FROM reviews rv
        WHERE rv.reviewer_id = u.user_id
    ) AS reviews_written,

    (
        SELECT COUNT(*)
        FROM reviews rv
        WHERE rv.reviewee_id = u.user_id
    ) AS reviews_received

FROM users u
WITH DATA;

CREATE UNIQUE INDEX idx_mv_user_activity_summary_user_id
ON mv_user_activity_summary (user_id);


-- =========================================================
-- 4. MONTHLY TRANSACTION STATISTICS
-- Monthly transaction counts grouped by status.
-- =========================================================

DROP MATERIALIZED VIEW IF EXISTS mv_monthly_transaction_stats;

CREATE MATERIALIZED VIEW mv_monthly_transaction_stats AS
SELECT
    DATE_TRUNC('month', transaction_date) AS transaction_month,

    COUNT(*) AS total_transactions,

    COUNT(*)
        FILTER (WHERE status = 'Pending')
        AS pending_transactions,

    COUNT(*)
        FILTER (WHERE status = 'Confirmed')
        AS confirmed_transactions,

    COUNT(*)
        FILTER (WHERE status = 'Completed')
        AS completed_transactions,

    COUNT(*)
        FILTER (WHERE status = 'Cancelled')
        AS cancelled_transactions

FROM transactions

GROUP BY DATE_TRUNC('month', transaction_date)

WITH DATA;

CREATE UNIQUE INDEX idx_mv_monthly_transaction_stats_month
ON mv_monthly_transaction_stats (transaction_month);


-- =========================================================
-- 5. PLATFORM DASHBOARD SUMMARY
-- Overall statistics for the ReUseHub admin dashboard.
-- This materialized view returns one summary row.
-- =========================================================

DROP MATERIALIZED VIEW IF EXISTS mv_platform_dashboard_summary;

CREATE MATERIALIZED VIEW mv_platform_dashboard_summary AS
SELECT
    1 AS dashboard_id,

    (SELECT COUNT(*)
     FROM users) AS total_users,

    (SELECT COUNT(*)
     FROM users
     WHERE account_status = 'active') AS active_users,

    (SELECT COUNT(*)
     FROM users
     WHERE account_status = 'inactive') AS inactive_users,

    (SELECT COUNT(*)
     FROM users
     WHERE account_status = 'suspended') AS suspended_users,

    (SELECT COUNT(*)
     FROM users
     WHERE role = 'admin') AS total_admins,

    (SELECT COUNT(*)
     FROM items) AS total_items,

    (SELECT COUNT(*)
     FROM listings) AS total_listings,

    (SELECT COUNT(*)
     FROM listings
     WHERE status = 'Available') AS available_listings,

    (SELECT COUNT(*)
     FROM listings
     WHERE status = 'Reserved') AS reserved_listings,

    (SELECT COUNT(*)
     FROM listings
     WHERE status = 'Completed') AS completed_listings,

    (SELECT COUNT(*)
     FROM listings
     WHERE status = 'Removed') AS removed_listings,

    (SELECT COUNT(*)
     FROM requests) AS total_requests,

    (SELECT COUNT(*)
     FROM requests
     WHERE status = 'Pending') AS pending_requests,

    (SELECT COUNT(*)
     FROM transactions) AS total_transactions,

    (SELECT COUNT(*)
     FROM transactions
     WHERE status = 'Pending') AS pending_transactions,

    (SELECT COUNT(*)
     FROM transactions
     WHERE status = 'Confirmed') AS confirmed_transactions,

    (SELECT COUNT(*)
     FROM transactions
     WHERE status = 'Completed') AS completed_transactions,

    (SELECT COUNT(*)
     FROM transactions
     WHERE status = 'Cancelled') AS cancelled_transactions,

    (SELECT COUNT(*)
     FROM reviews) AS total_reviews

WITH DATA;

CREATE UNIQUE INDEX idx_mv_platform_dashboard_summary_id
ON mv_platform_dashboard_summary (dashboard_id);


-- =========================================================
-- PERMISSIONS
-- Give the application role read access, if it exists.
-- =========================================================

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE rolname = 'reuse_app'
    ) THEN

        GRANT SELECT ON
            mv_user_rating_summary,
            mv_category_listing_stats,
            mv_user_activity_summary,
            mv_monthly_transaction_stats,
            mv_platform_dashboard_summary
        TO reuse_app;

    END IF;
END $$;


-- =========================================================
-- VERIFICATION
-- =========================================================

SELECT
    schemaname,
    matviewname
FROM pg_matviews
WHERE schemaname = 'public'
ORDER BY matviewname;