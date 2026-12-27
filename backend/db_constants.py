"""Shared constants matching the PostgreSQL re_use_hub_db contract."""

ROLE_USER = "user"
ROLE_ADMIN = "admin"
ROLES = (ROLE_USER, ROLE_ADMIN)

ACCOUNT_STATUSES = ("active", "inactive", "suspended")
ITEM_CONDITIONS = ("New", "Like New", "Good", "Fair")
LISTING_TYPES = ("Donation", "Exchange")
LISTING_STATUSES = ("Available", "Reserved", "Completed", "Removed")
REQUEST_STATUSES = ("Pending", "Accepted", "Rejected", "Cancelled")
TRANSACTION_STATUSES = ("Pending", "Confirmed", "Completed", "Cancelled")

RATING_MIN = 1
RATING_MAX = 5
