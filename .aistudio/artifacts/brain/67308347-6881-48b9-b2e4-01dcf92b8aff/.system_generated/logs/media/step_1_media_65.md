# ReUseHub — Database Documentation

**Database:** `re_use_hub_db`
**DBMS:** PostgreSQL 18.6
**Database Administration Tool:** pgAdmin 4 (Version 9.17)
**Port:** 5432
**Backend:** Python Flask
**Tools:** pgAdmin 4, VS Code
**Scope:** Student 1 — complete database (schema, ERD, normalization, SQL scripts, seed data, tests, documentation)

**Testing status:** All seven SQL scripts (01–07) have been executed against PostgreSQL 18.6 in database `re_use_hub_db`. The automated test suite completed with **66 PASS and 0 FAIL**. All six relationship-query sections were executed successfully, and all five database views were created and verified. See Section 14 for the verification summary.

---

## 1. Project Introduction

ReUseHub connects people who have usable items they no longer need with people who need them. Users register, publish items for **donation** or **exchange**, browse and request items, accept or reject requests, confirm and complete handovers, and review each other. Administrators monitor users and platform activity.

## 2. Database Objectives

1. Store all platform data in **one shared database** used by both Flask backend developers.
2. Keep the design in **3NF** with exactly **seven tables**.
3. Enforce business rules **inside the database**, so no backend bug can create invalid states (self-requests, two accepted requests, reviews on unfinished transactions, …).
4. Preserve transaction and review history (no destructive cascades).
5. Support fast browsing, searching and filtering.
6. Provide a single source of truth for table names, column names and status values.

## 3. Database Architecture

Frontend (Student 4)
    → Flask APIs (Student 2 + Student 3)
    → PostgreSQL Database (Student 1)
```

| Layer | Content |
|---|---|
| Tables (7) | `users`, `categories`, `items`, `listings`, `requests`, `transactions`, `reviews` |
| Constraints | PK, FK, UNIQUE, NOT NULL, CHECK, DEFAULT  |
| Business-rule triggers | 6 guard triggers + 1 deferred constraint trigger (file 03) |
| Workflow functions | `accept_request`, `reject_request`, `cancel_request`, `confirm_transaction`, `cancel_transaction` (file 03) |
| Views (optional, no data) | `v_listing_details`, `v_request_details`, `v_transaction_details`, `v_review_details`, `v_user_rating_summary` (file 07) |
| Views (5) | `v_listing_details`, `v_request_details`, `v_transaction_details`, `v_review_details`, `v_user_rating_summary` (file 07) |
| Materialized Views (5) | `mv_user_rating_summary`, `mv_category_listing_stats`, `mv_platform_dashboard_summary`, `mv_user_activity_summary`, `mv_monthly_transaction_stats` (file 08) |
| Stored Procedures (4) | `sp_refresh_reusehub_materialized_views`, `sp_generate_monthly_transaction_report`, `sp_generate_category_report`, `sp_generate_user_activity_report` (file 09) |

Triggers, functions and views are **not business tables**; they exist because several required rules (e.g. "cannot request your own listing") span more than one table and cannot be expressed by a `CHECK`.

## 4. Database Configuration

| Setting | Value |
|---|---|
| Database name | `re_use_hub_db` (exact spelling; every script aborts if connected elsewhere) |
| Version | PostgreSQL 18.6 |
| Port | 5432 |
| Schema | `public` |
| Extension | `pg_trgm` (fast `ILIKE '%text%'` search) |
| Owner/DBA role | e.g. `postgres` — runs scripts and backups only |
| Application role | `reuse_app` — `SELECT, INSERT, UPDATE` only, **no DELETE**, no DDL |
| Credentials | environment variables `DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD`; never in code or SQL |

**Script execution order** (pgAdmin 4 → Query Tool):

| # | File | Connect to | Notes |
|---|---|---|---|
| 1 | `01_create_database.sql` | `postgres` | not re-runnable (database already exists on 2nd run) |
| 2 | `02_create_tables.sql` | `re_use_hub_db` | re-runnable |
| 3 | `03_constraints_and_indexes.sql` | `re_use_hub_db` | re-runnable |
| 4 | `04_seed_data.sql` | `re_use_hub_db` | re-runnable (no duplicates) |
| 5 | `05_test_queries.sql` | `re_use_hub_db` | run as owner, one session; last statement shows results |
| 6 | `06_relationship_queries.sql` | `re_use_hub_db` | run one query at a time |
| 7 | `07_database_views.sql` | `re_use_hub_db` | re-runnable |
| 8 | `08_materialized_views.sql` | `re_use_hub_db` | Creates 5 materialized views for reporting and summary data |
| 9 | `09_stored_procedures.sql` | `re_use_hub_db` | Creates 4 stored procedures for refreshing materialized views and generating reports |

## 5. The Seven Tables and Their Purpose

| Table | Purpose |
|---|---|
| `users` | Accounts for regular users and administrators; soft-deleted through `account_status` |
| `categories` | Item classification for browsing and filtering |
| `items` | The physical object and its owner (`items.user_id`) |
| `listings` | The public offer of one item (Donation/Exchange) and its availability |
| `requests` | A user's request for a listing |
| `transactions` | The handover created when a request is accepted |
| `reviews` | Ratings between the two participants of a completed transaction |

**Item vs. listing:** an item can exist without being published (e.g. *Spare Backpack* in the seed data). Ownership lives only in `items.user_id`; the owner of a listing is found through `listings → items → users`. This avoids storing the owner twice.

## 6. Complete Table Structures

Types are PostgreSQL types. All `*_id` primary keys are `integer GENERATED ALWAYS AS IDENTITY`. All timestamps are `timestamptz`.

### 6.1 `users`
| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| user_id | integer identity | NO | | **PK** |
| full_name | varchar(100) | NO | | not blank |
| email | varchar(255) | NO | | **UNIQUE** `uq_users_email`; lower-case + format CHECK |
| password_hash | varchar(255) | NO | | length ≥ 20 (hash only) |
| phone | varchar(30) | YES | | |
| location | varchar(120) | YES | | |
| profile_image | varchar(500) | YES | | |
| role | varchar(10) | NO | `'user'` | `user`, `admin` |
| account_status | varchar(10) | NO | `'active'` | `active`, `inactive`, `suspended` |
| created_at | timestamptz | NO | `now()` | |
| updated_at | timestamptz | NO | `now()` | refreshed by trigger |

### 6.2 `categories`
| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| category_id | integer identity | NO | | **PK** |
| category_name | varchar(60) | NO | | **UNIQUE**, not blank |
| description | varchar(255) | YES | | |
| created_at | timestamptz | NO | `now()` | |

### 6.3 `items`
| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| item_id | integer identity | NO | | **PK** |
| user_id | integer | NO | | **FK → users** (RESTRICT) |
| category_id | integer | NO | | **FK → categories** (RESTRICT) |
| item_name | varchar(150) | NO | | not blank |
| description | text | YES | | |
| condition | varchar(10) | NO | `'Good'` | `New`, `Like New`, `Good`, `Fair` |
| image_url | varchar(500) | YES | | |
| created_at / updated_at | timestamptz | NO | `now()` | |

### 6.4 `listings`
| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| listing_id | integer identity | NO | | **PK** |
| item_id | integer | NO | | **FK → items** (RESTRICT), **UNIQUE** `uq_listings_item` |
| listing_type | varchar(10) | NO | | `Donation`, `Exchange` |
| exchange_preferences | text | YES | | only allowed when type = `Exchange` |
| location | varchar(120) | NO | | not blank |
| status | varchar(10) | NO | `'Available'` | `Available`, `Reserved`, `Completed`, `Removed` |
| listed_at / updated_at | timestamptz | NO | `now()` | |

### 6.5 `requests`

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| request_id | integer identity | NO | | **PK** |
| listing_id | integer | NO | | **FK → listings** (RESTRICT) |
| requester_id | integer | NO | | **FK → users** (RESTRICT) |
| request_message | text | YES | | |
| status | varchar(10) | NO | `'Pending'` | `Pending`, `Accepted`, `Rejected`, `Cancelled` |
| requested_at / updated_at | timestamptz | NO | `now()` | |
| | | | | **UNIQUE** `(listing_id, requester_id)`; partial unique index: one `Accepted` per `listing_id` |

### 6.6 `transactions`
| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| transaction_id | integer identity | NO | | **PK** |
| request_id | integer | NO | | **FK → requests** (RESTRICT), **UNIQUE** `uq_transactions_request` |
| status | varchar(10) | NO | `'Pending'` | `Pending`, `Confirmed`, `Completed`, `Cancelled` |
| transaction_date | timestamptz | NO | `now()` | |
| owner_confirmed_at | timestamptz | YES | | Owner's confirmation timestamp |
| requester_confirmed_at | timestamptz | YES | | Requester's confirmation timestamp |
| completed_at | timestamptz | YES | | set only when `Completed` |

`chk_transactions_lifecycle` ensures that Pending transactions have no confirmations, Confirmed transactions have exactly one participant confirmation, Completed transactions have both confirmations and a completion timestamp, and Cancelled transactions have no completion timestamp. `chk_transactions_dates` keeps all timestamps in chronological order.


### 6.7 `reviews`
| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| review_id | integer identity | NO | | **PK** |
| transaction_id | integer | NO | | **FK → transactions** (RESTRICT) |
| reviewer_id | integer | NO | | **FK → users** (RESTRICT) |
| reviewee_id | integer | NO | | **FK → users** (RESTRICT) |
| rating | smallint | NO | | 1 to 5 |
| comment | text | YES | | |
| created_at | timestamptz | NO | `now()` | |
| | | | | **UNIQUE** `(transaction_id, reviewer_id, reviewee_id)`; `reviewer_id <> reviewee_id` |

## 7. Primary Keys and Foreign Keys

| FK constraint | Column → Referenced | ON DELETE | ON UPDATE |
|---|---|---|---|
| fk_items_user | items.user_id → users.user_id | RESTRICT | CASCADE |
| fk_items_category | items.category_id → categories.category_id | RESTRICT | CASCADE |
| fk_listings_item | listings.item_id → items.item_id | RESTRICT | CASCADE |
| fk_requests_listing | requests.listing_id → listings.listing_id | RESTRICT | CASCADE |
| fk_requests_requester | requests.requester_id → users.user_id | RESTRICT | CASCADE |
| fk_transactions_request | transactions.request_id → requests.request_id | RESTRICT | CASCADE |
| fk_reviews_transaction | reviews.transaction_id → transactions.transaction_id | RESTRICT | CASCADE |
| fk_reviews_reviewer | reviews.reviewer_id → users.user_id | RESTRICT | CASCADE |
| fk_reviews_reviewee | reviews.reviewee_id → users.user_id | RESTRICT | CASCADE |

**Deletion strategy.** Every FK is `ON DELETE RESTRICT`, so deleting a user, item, listing, request or transaction that is referenced is refused by PostgreSQL instead of silently destroying history. Records are retired logically: users via `account_status` (`inactive`/`suspended`), listings via `status = 'Removed'`, requests via `Cancelled`/`Rejected`. `ON UPDATE CASCADE` is harmless because surrogate keys are never edited. The application role has no `DELETE` privilege at all.

## 8. Entity-Relationship Diagram

The same diagram is stored in `ReUseHub_ERD.mmd` (paste into mermaid.live, draw.io *Arrange → Insert → Advanced → Mermaid*, or any Mermaid renderer).

```mermaid
erDiagram
    users ||--o{ items        : "owns"
    categories ||--o{ items   : "classifies"
    items ||--o| listings     : "is published as"
    listings ||--o{ requests  : "receives"
    users ||--o{ requests     : "submits (requester)"
    requests ||--o| transactions : "results in"
    transactions ||--o{ reviews  : "is reviewed by"
    users ||--o{ reviews      : "writes (reviewer)"
    users ||--o{ reviews      : "receives (reviewee)"

    users { int user_id PK
            varchar email UK
            varchar role
            varchar account_status }
    categories { int category_id PK
                 varchar category_name UK }
    items { int item_id PK
            int user_id FK
            int category_id FK
            varchar condition }
    listings { int listing_id PK
               int item_id FK,UK
               varchar listing_type
               varchar status }
    requests { int request_id PK
               int listing_id FK
               int requester_id FK
               varchar status }
    transactions { int transaction_id PK
                   int request_id FK,UK
                   varchar status }
    reviews { int review_id PK
              int transaction_id FK
              int reviewer_id FK
              int reviewee_id FK
              smallint rating }
```

(The compact diagram above shows keys only; `ReUseHub_ERD.mmd` contains every column.)

## 9. Relationship Explanations and Cardinality

| # | Relationship | Cardinality | Mandatory / optional | How it is enforced |
|---|---|---|---|---|
| 1 | users → items | 1 : N | Item **must** have an owner; a user may own 0 items | `items.user_id NOT NULL` + FK |
| 2 | categories → items | 1 : N | Item **must** have a category; a category may be empty | `items.category_id NOT NULL` + FK |
| 3 | items → listings | 1 : 0..1 | Listing **must** have an item; an item may be unpublished | `listings.item_id NOT NULL` + FK + **UNIQUE** |
| 4 | listings → requests | 1 : 0..N | Request **must** target a listing; a listing may have no requests | `requests.listing_id NOT NULL` + FK |
| 5 | users → requests | 1 : 0..N | Request **must** have a requester | `requests.requester_id NOT NULL` + FK + UNIQUE(listing, requester) |
| 6 | requests → transactions | 1 : 0..1 | Transaction **must** have an Accepted request; most requests have none | `transactions.request_id NOT NULL` + FK + **UNIQUE** + trigger |
| 7 | transactions → reviews | 1 : 0..2 | Review **must** belong to a Completed transaction | FK + UNIQUE + trigger (max 2 = the two participants) |
| 8 | users → reviews | 1 : 0..N (twice) | Every review has one reviewer and one reviewee | two FKs + `reviewer_id <> reviewee_id` |

Explanations:
1. **Ownership** lives only in `items.user_id`; nothing else stores an owner.
2. **Classification** is one category per item; browsing filters by `category_id`.
3. **One-to-one** between item and listing is a `UNIQUE` constraint, so republishing an item means re-activating its single listing (`Removed → Available`), never creating a second one.
4–5. **Many requests per listing**, but a user may request a listing once (`UNIQUE(listing_id, requester_id)`). Owners cannot request their own listing (trigger `fn_requests_guard`).
6. **Only an Accepted request** can have a transaction (trigger `fn_transactions_guard`) and only one (`UNIQUE`). A partial unique index guarantees at most one Accepted request per listing.
7. **Reviews** are allowed only when the transaction is `Completed`, and only between the requester and the listing owner (trigger `fn_reviews_guard`).
8. `users` appears twice in `reviews` (reviewer and reviewee) — two independent FKs to the same table.

## 10. Normalization

Functional dependencies (FD), candidate keys (CK):

| Table | Candidate keys | Functional dependencies |
|---|---|---|
| users | `user_id`, `email` | user_id → all columns; email → all columns |
| categories | `category_id`, `category_name` | category_id → name, description, created_at |
| items | `item_id` | item_id → user_id, category_id, item_name, description, condition, image_url, timestamps |
| listings | `listing_id`, `item_id` | listing_id → item_id, type, preferences, location, status, timestamps (and item_id → the same) |
| requests | `request_id`, `(listing_id, requester_id)` | request_id → listing_id, requester_id, message, status, timestamps |
| transactions | `transaction_id`, `request_id` | transaction_id → request_id, status, owner_confirmed_at, requester_confirmed_at, completed_at |
| reviews | `review_id`, `(transaction_id, reviewer_id, reviewee_id)` | review_id → all; the triple → rating, comment, created_at |

### 10.1 First Normal Form (1NF)
- **Atomic values:** every column holds one value (one phone, one image URL per item, one rating). There are no arrays or comma-separated lists.
- **No repeating groups:** many images, many requests or many reviews are not stored as `request1, request2…` columns; they are rows in related tables.
- **Unique identification:** every table has a primary key.

### 10.2 Second Normal Form (2NF)
All tables are in 1NF, and every primary key is a **single column** (`*_id`), so a partial dependency on part of a key is impossible. For the composite candidate keys `(listing_id, requester_id)` and `(transaction_id, reviewer_id, reviewee_id)`, the non-key attributes (message/status, rating/comment) describe the whole combination, not one part of it: a request's message depends on *who* asked for *which* listing, and a rating depends on the whole review.

### 10.3 Third Normal Form (3NF)
All tables are in 2NF and no non-key attribute depends on another non-key attribute:
- `items` stores `category_id`, **not** the category name; `categories` is the only place the name lives.
- Owner name/email are never copied into `items`, `listings`, `requests` or `transactions`; they are reached by joins.
- `listings` does not repeat item data (name, condition, owner); only `item_id`.
- `transactions` does not repeat participants; they derive from `request_id → listing → item → owner` and `requester_id`.
- `reviews` stores user ids, not names.

**Points that need justification**
- `listings.location` vs. `users.location`: both may exist, but they are different facts — the *pickup area of this offer* and the *user's home area*. The listing location is not determined by the owner, so no transitive dependency.
- `reviews.reviewee_id` is determined by `(transaction_id, reviewer_id)` (the other participant). The determinant `(transaction_id, reviewer_id)` is itself a key of the review in practice (a participant reviews once), so this is not a 3NF violation; the column is kept because the requirements ask for it and it makes profile queries simple. The trigger `fn_reviews_guard` guarantees consistency.
- **Status mirroring** (e.g. listing `Reserved` while its transaction is `Pending`) is **controlled** state coordination, not duplicated data: each status describes a different entity. It is only changed together, inside `accept_request`, `complete_transaction` and `cancel_transaction`, in a single transaction.

## 11. Constraints and Integrity Rules

| Rule | Mechanism |
|---|---|
| Roles `user/admin`; account status `active/inactive/suspended` | `chk_users_role`, `chk_users_status` |
| Unique, lower-case, well-formed e-mail | `uq_users_email`, `chk_users_email` |
| Hash only, never blank names | `chk_users_pw_hash`, `chk_*_name` |
| Item condition `New/Like New/Good/Fair` | `chk_items_condition` |
| Listing type / status | `chk_listings_type`, `chk_listings_status` |
| Donation cannot carry exchange preferences | `chk_listings_exchange_pref` |
| One listing per item | `uq_listings_item` |
| Listing state machine: new = Available; Available→Reserved/Removed; Reserved→Available/Completed; Removed→Available; Completed final | trigger `fn_listings_guard` |
| Removing a listing rejects its Pending requests | trigger `fn_listings_after_removed` |
| No repeated request by the same user | `uq_requests_listing_requester` |
| No request for own listing; listing must be Available; requester must be active; new request is Pending | trigger `fn_requests_guard` |
| Request state machine: Pending→Accepted/Rejected/Cancelled; Accepted→Cancelled | trigger `fn_requests_guard` |
| Only ONE Accepted request per listing | `uq_requests_one_accepted_per_listing` (partial unique index) |
| Accepted request must have a transaction at commit | deferred constraint trigger |
| One transaction per request, only for Accepted requests | `uq_transactions_request`, `fn_transactions_guard` |
| Transaction state machine and date consistency | `fn_transactions_guard`, `chk_transactions_lifecycle`, `chk_transactions_dates` |
| Rating 1–5; no self-review | `chk_reviews_rating`, `chk_reviews_not_self` |
| Reviews only on Completed transactions, only between the two participants, once per direction | `fn_reviews_guard`, `uq_reviews_txn_reviewer_reviewee` |
| Accept/reject/confirm/cancel are atomic and race-safe | five workflow functions with row locks (`FOR UPDATE`) |
**Accepting a request** (`accept_request(request_id, owner_id)`): locks the listing and request, verifies the caller owns the listing and both are in the right state, then in one transaction sets the request `Accepted`, sets all other `Pending` requests of that listing to `Rejected`, sets the listing `Reserved` and creates the `Pending` transaction. Two owners' clicks (or a double click) cannot both succeed.


Transaction confirmation is handled separately for both participants using `owner_confirmed_at` and `requester_confirmed_at`. When both participants have confirmed, the transaction status changes to `Completed`, `completed_at` is recorded, and the listing status is updated to `Completed`.

## 12. Indexing and Performance

Indexes already created by constraints are not duplicated.

| Required index | Provided by | Why |
|---|---|---|
| users.email | `uq_users_email` | login lookup, uniqueness |
| users.role | `idx_users_role_nonuser` (partial, `role <> 'user'`) | admin screens; tiny because admins are few |
| users.account_status | `idx_users_status_notactive` (partial) | admin finds inactive/suspended accounts quickly |
| items.user_id | `idx_items_user_id` | "my items", FK checks |
| items.category_id | `idx_items_category_id` | category filter, FK checks |
| items.item_name | `idx_items_name_trgm` (GIN, `pg_trgm`) | `ILIKE '%text%'` search that a B-tree cannot serve |
| listings.item_id | `uq_listings_item` | 1:1 rule and joins |
| listings.status / listing_type | `idx_listings_status_type (status, listing_type, listed_at DESC)` | one index serves status alone, status + type, and newest-first browsing; a separate low-selectivity `listing_type` index would be wasted |
| listings.location (extra, for the location filter) | `idx_listings_location (lower(location) text_pattern_ops)` | case-insensitive equality/prefix |
| requests.listing_id | leading column of `uq_requests_listing_requester` | owner's incoming requests |
| requests.requester_id | `idx_requests_requester_id` | "my requests", FK checks |
| requests.status | `idx_requests_status_requested (status, requested_at DESC)` | admin monitoring, pending lists |
| requests (accepted) | `uq_requests_one_accepted_per_listing` | integrity rule and fast lookup |
| transactions.request_id | `uq_transactions_request` | 1:1 rule and joins |
| transactions.status | `idx_transactions_status` | admin monitoring |
| reviews.transaction_id | leading column of `uq_reviews_txn_reviewer_reviewee` | reviews per transaction |
| reviews.reviewer_id | `idx_reviews_reviewer_id` | FK checks, "reviews I wrote" |
| reviews.reviewee_id | `idx_reviews_reviewee_id (reviewee_id, created_at DESC)` | profile pages and averages |

On the tiny seed data PostgreSQL may prefer sequential scans; indexes matter as data grows. `06_relationship_queries.sql` Q18 shows how to inspect plans with `EXPLAIN`.

## 13. Sample Data

`04_seed_data.sql` is idempotent and goes through the same workflow functions as the backend.

| Table | Rows | Content |
|---|---|---|
| categories | 8 | Books, Electronics, Clothing, Furniture, Household Items, Stationery, Sports Equipment, Other |
| users | 9 | 1 admin, 6 active users, 1 suspended, 1 inactive; non-login placeholder hashes |
| items | 13 | 12 listed, 1 unlisted (*Spare Backpack*) |
| listings | 12 | 7 Donation / 5 Exchange; 5 Available, 2 Reserved, 4 Completed, 1 Removed |
| requests | 15 | 5 Pending, 6 Accepted, 3 Rejected, 1 Cancelled |
| transactions | 6 | 1 Pending (helmet), 1 Confirmed (bookshelf), 4 Completed |
| reviews | 7 | ratings 5, 4, 5, 4, 3, 5, 3 (one transaction reviewed by one side only) |

Seed accounts **cannot log in** until the backend writes a real hash (see the integration guide). No real passwords or credentials exist anywhere in the scripts.

## 14. Materialized Views and Stored Procedures

### 14.1 Materialized Views

Materialized views store the results of SQL queries physically in the database. Unlike normal views, their results do not update automatically when the underlying tables change. They must be refreshed to display updated data.

The project contains five materialized views, created through `08_materialized_views.sql`.

| Materialized View | Purpose |
|---|---|
| `mv_user_rating_summary` | Stores each user's average rating and total review count. |
| `mv_category_listing_stats` | Provides category-wise item counts and listing statistics by status. |
| `mv_platform_dashboard_summary` | Provides overall platform statistics for the admin dashboard, including users, items, listings, requests, transactions and reviews. |
| `mv_user_activity_summary` | Summarizes each user's activity, including items, listings, requests, transactions and reviews. |
| `mv_monthly_transaction_stats` | Stores monthly transaction statistics, including counts by transaction status. |

**Refresh:** The materialized views are refreshed through the `sp_refresh_reusehub_materialized_views` stored procedure whenever updated reporting data is required.

### 14.2 Stored Procedures

Stored procedures are reusable database routines that perform predefined operations. They help organize reporting and maintenance tasks inside PostgreSQL.

The project contains four stored procedures, created through `09_stored_procedures.sql`.

| Stored Procedure | Purpose |
|---|---|
| `sp_refresh_reusehub_materialized_views` | Refreshes all five materialized views. |
| `sp_generate_monthly_transaction_report` | Generates a monthly transaction report with counts by status. |
| `sp_generate_category_report` | Generates category-wise item and listing statistics. |
| `sp_generate_user_activity_report` | Generates a report of user activity across the platform. |

**Report execution:** The three reporting procedures use `REFCURSOR` to return report results. They must be called and fetched within the same transaction.

Example:

```sql
BEGIN;
CALL sp_generate_category_report('category_report');
FETCH ALL FROM category_report;
COMMIT;
```

The same execution pattern applies to the monthly transaction and user activity reports.

**Implementation files:**
- `08_materialized_views.sql` — creates five materialized views.
- `09_stored_procedures.sql` — creates four stored procedures.


## 15. Testing and Verification

All seven SQL scripts (01–07) were executed successfully in PostgreSQL 18.6 using the database `re_use_hub_db`.

### 15.1 Automated Test Results

`05_test_queries.sql` contains 66 automated checks in 24 test groups (T01–T24).

| Result | Count |
|---|---:|
| Total tests | 66 |
| PASS | 66 |
| FAIL | 0 |

**Final result: All 66 tests passed. No test failures remained.**

The test suite covers database connection, required tables, primary keys, foreign keys, unique constraints, invalid values, request rules, transaction workflow, review eligibility, CRUD/deletion restrictions, joins, search/filtering and lifecycle rules.

### 15.2 Relationship Queries

`06_relationship_queries.sql` was executed successfully. All six relationship-query sections returned successful results, including joins for:

- Items and their owners
- Items and categories
- Listings and items
- Requests, requesters and items
- Transactions and requests
- Reviews, reviewers and transactions

### 15.3 Database Views

`07_database_views.sql` was executed successfully. All five views were created and verified.

| View | Verified rows |
|---|---:|
| `v_listing_details` | 12 |
| `v_request_details` | 15 |
| `v_transaction_details` | 6 |
| `v_review_details` | 7 |
| `v_user_rating_summary` | 9 |

### 15.4 Final Verification Status

- PostgreSQL version: 18.6
- Database: `re_use_hub_db`
- Required tables: 7, verified
- Automated tests: 66 PASS, 0 FAIL
- Relationship-query sections: 6 executed successfully
- Database views: 5 created and verified
- All 5 materialized views were created and verified.
- All 5 workflow functions were verified.
- All 4 stored procedures were created and executed successfully.
- Monthly transaction, category and user activity reports were tested successfully.

The database SQL implementation and the above verification steps are complete. Backend API integration and application-level testing remain separate development tasks.

## 16. Backend Integration

See `ReUseHub_Backend_Integration_Guide.md` (connection code, names/status contract, API-to-database mapping, error mapping, security, frontend handover).

## 17. Conclusion
The ReUseHub database consists of seven tables designed in Third Normal Form (3NF). It includes primary and foreign key constraints, indexes, triggers, five workflow functions, five normal views, five materialized views and four stored procedures.

The database supports data integrity, request and transaction workflows, user activity tracking, category statistics and administrative reporting.

All 66 automated database tests passed successfully, with zero failures. The materialized views and stored procedures were also created and tested successfully in PostgreSQL 18.6.

The database implementation and testing are complete, and the database is ready for backend integration.