
-- =========================================================
-- ReUseHub - Stored Procedures
-- Database: re_use_hub_db
-- PostgreSQL 18+
-- Total Procedures: 4
-- =========================================================

-- Verify correct database
DO $$
BEGIN
    IF current_database() <> 're_use_hub_db' THEN
        RAISE EXCEPTION
            'Wrong database! Expected re_use_hub_db.';
    END IF;
END;
$$;


-- =========================================================
-- SP-01: Refresh All Materialized Views
-- =========================================================

CREATE OR REPLACE PROCEDURE
sp_refresh_reusehub_materialized_views()
LANGUAGE plpgsql
AS $$
BEGIN

    REFRESH MATERIALIZED VIEW mv_user_rating_summary;

    REFRESH MATERIALIZED VIEW mv_category_listing_stats;

    REFRESH MATERIALIZED VIEW mv_platform_dashboard_summary;

    REFRESH MATERIALIZED VIEW mv_user_activity_summary;

    REFRESH MATERIALIZED VIEW mv_monthly_transaction_stats;

    RAISE NOTICE
        'All 5 materialized views refreshed successfully.';

END;
$$;


-- =========================================================
-- SP-02: Generate Monthly Transaction Report
-- =========================================================

CREATE OR REPLACE PROCEDURE
sp_generate_monthly_transaction_report(
    INOUT p_result REFCURSOR
)
LANGUAGE plpgsql
AS $$
BEGIN

    OPEN p_result FOR
    SELECT
        transaction_month,
        total_transactions,
        pending_transactions,
        confirmed_transactions,
        completed_transactions,
        cancelled_transactions
    FROM mv_monthly_transaction_stats
    ORDER BY transaction_month DESC;

END;
$$;


-- =========================================================
-- SP-03: Generate Category Report
-- =========================================================

CREATE OR REPLACE PROCEDURE
sp_generate_category_report(
    INOUT p_result REFCURSOR
)
LANGUAGE plpgsql
AS $$
BEGIN

    OPEN p_result FOR
    SELECT
        category_id,
        category_name,
        total_items,
        total_listings,
        available_listings,
        reserved_listings,
        completed_listings,
        removed_listings
    FROM mv_category_listing_stats
    ORDER BY category_name;

END;
$$;


-- =========================================================
-- SP-04: Generate User Activity Report
-- =========================================================

CREATE OR REPLACE PROCEDURE
sp_generate_user_activity_report(
    INOUT p_result REFCURSOR
)
LANGUAGE plpgsql
AS $$
BEGIN

    OPEN p_result FOR
    SELECT
        user_id,
        full_name,
        role,
        account_status,
        total_items,
        total_listings,
        total_requests,
        total_transactions,
        reviews_written,
        reviews_received
    FROM mv_user_activity_summary
    ORDER BY user_id;

END;
$$;


-- =========================================================
-- End of ReUseHub Stored Procedures
-- =========================================================
