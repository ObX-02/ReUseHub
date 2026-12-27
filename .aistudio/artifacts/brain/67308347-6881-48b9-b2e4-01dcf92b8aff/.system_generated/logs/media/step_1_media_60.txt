-- =====================================================================
-- 06_relationship_queries.sql
-- ReUseHub - JOIN, reporting, search and integrity queries (PostgreSQL 18)
-- Run inside re_use_hub_db after 04_seed_data.sql. Read-only (SELECT only).
-- Run one query at a time in pgAdmin (select it, press F5), because the
-- Query Tool only displays the result of the last statement in a script.
-- "Expected" notes describe the result on the unmodified seed data.
-- Backend note: in application code, replace literals with %s / :param
-- placeholders (parameterized queries); never build SQL by string concat.
-- =====================================================================

-- Q01  All registered users                                (expected: 9 rows)
SELECT user_id, full_name, email, role, account_status, location, created_at
FROM users
ORDER BY user_id;

-- Q02  All available listings (browse page)                (expected: 5 rows)
SELECT l.listing_id, i.item_name, l.listing_type, l.location, l.listed_at
FROM listings l
JOIN items i ON i.item_id = l.item_id
WHERE l.status = 'Available'
ORDER BY l.listed_at DESC, l.listing_id;

-- Q03  Listings with category names                        (expected: 12 rows)
SELECT l.listing_id, i.item_name, c.category_name, i.condition, l.listing_type, l.status
FROM listings l
JOIN items i      ON i.item_id = l.item_id
JOIN categories c ON c.category_id = i.category_id
ORDER BY c.category_name, i.item_name;

-- Q04  Listings with owner details                         (expected: 12 rows)
SELECT l.listing_id, i.item_name, l.listing_type, l.status,
       u.user_id AS owner_id, u.full_name AS owner_name, u.email AS owner_email, u.location AS owner_location
FROM listings l
JOIN items i ON i.item_id = l.item_id
JOIN users u ON u.user_id = i.user_id
ORDER BY l.listing_id;

-- Q05  All Pending requests with requester and owner       (expected: 5 rows)
SELECT r.request_id, i.item_name, req.full_name AS requester, own.full_name AS owner,
       r.request_message, r.requested_at
FROM requests r
JOIN listings l   ON l.listing_id = r.listing_id
JOIN items i      ON i.item_id = l.item_id
JOIN users req    ON req.user_id = r.requester_id
JOIN users own    ON own.user_id = i.user_id
WHERE r.status = 'Pending'
ORDER BY r.requested_at, r.request_id;

-- Q06  Accepted requests and their transaction status      (expected: 6 rows)
SELECT r.request_id, i.item_name, req.full_name AS requester, own.full_name AS owner,
       t.transaction_id, t.status AS transaction_status
FROM requests r
JOIN listings l      ON l.listing_id = r.listing_id
JOIN items i         ON i.item_id = l.item_id
JOIN users req       ON req.user_id = r.requester_id
JOIN users own       ON own.user_id = i.user_id
JOIN transactions t  ON t.request_id = r.request_id
WHERE r.status = 'Accepted'
ORDER BY r.request_id;

-- Q07  Completed transactions                              (expected: 4 rows)
SELECT t.transaction_id, i.item_name, l.listing_type,
       own.full_name AS giver, req.full_name AS receiver,
       t.transaction_date, t.confirmation_date, t.completed_at
FROM transactions t
JOIN requests r  ON r.request_id = t.request_id
JOIN listings l  ON l.listing_id = r.listing_id
JOIN items i     ON i.item_id = l.item_id
JOIN users req   ON req.user_id = r.requester_id
JOIN users own   ON own.user_id = i.user_id
WHERE t.status = 'Completed'
ORDER BY t.completed_at, t.transaction_id;

-- Q08  Reviews with reviewer and reviewee names            (expected: 7 rows)
SELECT rv.review_id, i.item_name,
       a.full_name AS reviewer, b.full_name AS reviewee, rv.rating, rv.comment, rv.created_at
FROM reviews rv
JOIN users a        ON a.user_id = rv.reviewer_id
JOIN users b        ON b.user_id = rv.reviewee_id
JOIN transactions t ON t.transaction_id = rv.transaction_id
JOIN requests r     ON r.request_id = t.request_id
JOIN listings l     ON l.listing_id = r.listing_id
JOIN items i        ON i.item_id = l.item_id
ORDER BY rv.review_id;

-- Q09  Transaction history of one user (as giver or receiver)
--      Expected for priya.nair@example.com: 3 rows
--      (calculator = Receiver, jacket = Giver, novels = Receiver)
SELECT t.transaction_id, i.item_name, l.listing_type, t.status,
       CASE WHEN me.user_id = req.user_id THEN 'Receiver' ELSE 'Giver' END AS my_role,
       CASE WHEN me.user_id = req.user_id THEN own.full_name ELSE req.full_name END AS other_party,
       t.transaction_date, t.completed_at
FROM transactions t
JOIN requests r  ON r.request_id = t.request_id
JOIN listings l  ON l.listing_id = r.listing_id
JOIN items i     ON i.item_id = l.item_id
JOIN users req   ON req.user_id = r.requester_id
JOIN users own   ON own.user_id = i.user_id
JOIN users me    ON me.email = 'priya.nair@example.com'
                AND me.user_id IN (req.user_id, own.user_id)
ORDER BY t.transaction_date DESC, t.transaction_id DESC;

-- Q10  Average rating per user (profile pages)
--      Expected: Omar 5.00 (1), Daniel 5.00 (1), Priya 4.00 (3), Lucas 4.00 (1),
--                Sofia 3.00 (1), everyone else NULL / 0 reviews
SELECT u.user_id, u.full_name,
       round(avg(rv.rating), 2) AS average_rating,
       count(rv.review_id)      AS review_count
FROM users u
LEFT JOIN reviews rv ON rv.reviewee_id = u.user_id
GROUP BY u.user_id, u.full_name
ORDER BY average_rating DESC NULLS LAST, u.full_name;

-- Q11  Search and filter (combined filters from the browse page)
--      Example: Available, name contains 'lamp', any category/type/location.
--      Expected: 1 row (Adjustable Desk Lamp). Drop filters you do not need.
SELECT l.listing_id, i.item_name, c.category_name, i.condition, l.listing_type, l.location
FROM listings l
JOIN items i      ON i.item_id = l.item_id
JOIN categories c ON c.category_id = i.category_id
WHERE l.status = 'Available'
  AND i.item_name ILIKE '%' || 'lamp' || '%'          -- name search (uses idx_items_name_trgm)
  -- AND c.category_name = 'Household Items'           -- category filter
  -- AND i.condition = 'Like New'                      -- condition filter
  -- AND l.listing_type = 'Exchange'                   -- Donation / Exchange filter
  -- AND lower(l.location) = 'riverside'               -- location filter (idx_listings_location)
ORDER BY l.listed_at DESC;

-- Q12  Owner's incoming requests (owner = Maya Chen)       (expected: 2 rows, both for the textbook)
SELECT r.request_id, i.item_name, req.full_name AS requester, r.status, r.request_message, r.requested_at
FROM requests r
JOIN listings l ON l.listing_id = r.listing_id
JOIN items i    ON i.item_id = l.item_id
JOIN users req  ON req.user_id = r.requester_id
JOIN users own  ON own.user_id = i.user_id
WHERE own.email = 'maya.chen@example.com'
ORDER BY r.requested_at DESC, r.request_id DESC;

-- Q13  Requester's outgoing requests (requester = Maya Chen)
--      Expected: 3 rows (jacket Rejected, bookshelf Accepted, board games Cancelled)
SELECT r.request_id, i.item_name, own.full_name AS owner, r.status, r.requested_at
FROM requests r
JOIN listings l ON l.listing_id = r.listing_id
JOIN items i    ON i.item_id = l.item_id
JOIN users own  ON own.user_id = i.user_id
JOIN users me   ON me.user_id = r.requester_id
WHERE me.email = 'maya.chen@example.com'
ORDER BY r.requested_at DESC, r.request_id DESC;

-- Q14  Admin: platform activity summary
--      Expected: listings Available 5 / Reserved 2 / Completed 4 / Removed 1;
--      requests Pending 5 / Accepted 6 / Rejected 3 / Cancelled 1;
--      transactions Pending 1 / Confirmed 1 / Completed 4
SELECT 'listings' AS entity, status, count(*) AS total FROM listings GROUP BY status
UNION ALL
SELECT 'requests', status, count(*) FROM requests GROUP BY status
UNION ALL
SELECT 'transactions', status, count(*) FROM transactions GROUP BY status
ORDER BY entity, status;

-- Q15  Admin: users by role and account status
SELECT role, account_status, count(*) AS total
FROM users
GROUP BY role, account_status
ORDER BY role, account_status;

-- Q16  Items that are not published (item exists, no listing) (expected: 1 row, Spare Backpack)
SELECT i.item_id, i.item_name, u.full_name AS owner
FROM items i
LEFT JOIN listings l ON l.item_id = i.item_id
JOIN users u         ON u.user_id = i.user_id
WHERE l.listing_id IS NULL;

-- Q17  Integrity self-checks - EVERY query below must return 0 rows
-- 17a: a listing with more than one Accepted request
SELECT listing_id, count(*) FROM requests WHERE status = 'Accepted' GROUP BY listing_id HAVING count(*) > 1;
-- 17b: Accepted request without a transaction
SELECT r.request_id FROM requests r
WHERE r.status = 'Accepted' AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.request_id = r.request_id);
-- 17c: transaction whose request is neither Accepted nor Cancelled (cancel_transaction cancels both)
SELECT t.transaction_id FROM transactions t JOIN requests r ON r.request_id = t.request_id
WHERE r.status NOT IN ('Accepted', 'Cancelled');
-- 17d: Reserved/Completed listing without an Accepted request
SELECT l.listing_id FROM listings l
WHERE l.status IN ('Reserved', 'Completed')
  AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.listing_id = l.listing_id AND r.status = 'Accepted');
-- 17e: review whose transaction is not Completed
SELECT rv.review_id FROM reviews rv JOIN transactions t ON t.transaction_id = rv.transaction_id
WHERE t.status <> 'Completed';
-- 17f: request made by the owner of the listing
SELECT r.request_id FROM requests r
JOIN listings l ON l.listing_id = r.listing_id JOIN items i ON i.item_id = l.item_id
WHERE i.user_id = r.requester_id;

-- Q18  Index usage check for the item-name search (read the plan; on tiny tables
--      PostgreSQL may still choose a sequential scan, which is normal)
EXPLAIN SELECT item_id FROM items WHERE item_name ILIKE '%lamp%';
