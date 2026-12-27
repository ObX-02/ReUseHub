import crypto from "crypto";
import fs from "fs";
import path from "path";
import express, { Request, Response, NextFunction } from "express";
import dotenv from "dotenv";

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const FRONTEND_DIR = path.resolve(ROOT_DIR, "frontend");
const UPLOADS_DIR = path.resolve(ROOT_DIR, "uploads", "items");
const DATA_FILE = path.resolve(ROOT_DIR, ".reusehub_data.json");

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Ephemeral random signing key fallback when SECRET_KEY is unset (never hardcoded)
const SESSION_SECRET =
  process.env.SECRET_KEY && process.env.SECRET_KEY.trim().length >= 16
    ? process.env.SECRET_KEY.trim()
    : crypto.randomBytes(32).toString("hex");

const COOKIE_NAME = "reusehub_session";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const ACCOUNT_STATUSES = ["active", "inactive", "suspended"] as const;
const ITEM_CONDITIONS = ["New", "Like New", "Good", "Fair"] as const;
const LISTING_TYPES = ["Donation", "Exchange"] as const;
const LISTING_STATUSES = ["Available", "Reserved", "Completed", "Removed"] as const;

type Role = "user" | "admin";
type AccountStatus = (typeof ACCOUNT_STATUSES)[number];
type ItemCondition = (typeof ITEM_CONDITIONS)[number];
type ListingType = (typeof LISTING_TYPES)[number];
type ListingStatus = (typeof LISTING_STATUSES)[number];
type RequestStatus = "Pending" | "Accepted" | "Rejected" | "Cancelled";
type TransactionStatus = "Pending" | "Confirmed" | "Completed" | "Cancelled";

interface UserRow {
  user_id: number;
  full_name: string;
  email: string;
  password_hash: string;
  phone: string | null;
  location: string | null;
  profile_image: string | null;
  role: Role;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
}

interface CategoryRow {
  category_id: number;
  category_name: string;
  description: string | null;
  created_at: string;
}

interface ItemRow {
  item_id: number;
  user_id: number;
  category_id: number;
  item_name: string;
  description: string | null;
  condition: ItemCondition;
  image_url: string | null;
  created_at: string;
  updated_at: string;
}

interface ListingRow {
  listing_id: number;
  item_id: number;
  listing_type: ListingType;
  exchange_preferences: string | null;
  location: string;
  status: ListingStatus;
  listed_at: string;
  updated_at: string;
}

interface RequestRow {
  request_id: number;
  listing_id: number;
  requester_id: number;
  request_message: string | null;
  status: RequestStatus;
  requested_at: string;
  updated_at: string;
}

interface TransactionRow {
  transaction_id: number;
  request_id: number;
  status: TransactionStatus;
  transaction_date: string;
  owner_confirmed_at: string | null;
  requester_confirmed_at: string | null;
  completed_at: string | null;
}

interface ReviewRow {
  review_id: number;
  transaction_id: number;
  reviewer_id: number;
  reviewee_id: number;
  rating: number;
  comment: string | null;
  created_at: string;
}

interface Database {
  seq: {
    users: number;
    categories: number;
    items: number;
    listings: number;
    requests: number;
    transactions: number;
    reviews: number;
  };
  users: UserRow[];
  categories: CategoryRow[];
  items: ItemRow[];
  listings: ListingRow[];
  requests: RequestRow[];
  transactions: TransactionRow[];
  reviews: ReviewRow[];
  last_mv_refresh: string;
}

// ---------------------------------------------------------------------
// Password Hashing & Signed Session Tokens
// ---------------------------------------------------------------------

const PLACEHOLDER_HASH = "SEED_PLACEHOLDER_HASH__REPLACE_BEFORE_LOGIN";

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || storedHash === PLACEHOLDER_HASH) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexKey] = parts;
  try {
    const keyBuf = Buffer.from(hexKey, "hex");
    const derived = crypto.scryptSync(password, salt, keyBuf.length);
    return keyBuf.length === derived.length && crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function signToken(payload: { user_id: number; role: Role }): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + 24 * 60 * 60 * 1000 })
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token: string): { user_id: number; role: Role } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(body)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.user_id !== "number" || Date.now() > Number(parsed.exp)) {
      return null;
    }
    return { user_id: parsed.user_id, role: parsed.role };
  } catch {
    return null;
  }
}

function isSafeUrl(val: unknown): boolean {
  if (val === null || val === undefined || val === "") return true;
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const u = new URL(trimmed);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------
// Seed Data — Exact Match to database/04_seed_data.sql
// ---------------------------------------------------------------------

function daysAgoIso(n: number): string {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
}

function createSeedDatabase(): Database {
  const now = new Date().toISOString();
  const envAdminPass = process.env.ADMIN_PASSWORD?.trim();
  const adminHash = envAdminPass ? hashPassword(envAdminPass) : PLACEHOLDER_HASH;

  const categories: CategoryRow[] = [
    { category_id: 1, category_name: "Books", description: "Textbooks, novels and reference books", created_at: now },
    { category_id: 2, category_name: "Electronics", description: "Gadgets, chargers, speakers and small appliances", created_at: now },
    { category_id: 3, category_name: "Clothing", description: "Clothes, shoes and accessories", created_at: now },
    { category_id: 4, category_name: "Furniture", description: "Shelves, chairs, tables and storage", created_at: now },
    { category_id: 5, category_name: "Household Items", description: "Kitchenware, lamps and everyday home goods", created_at: now },
    { category_id: 6, category_name: "Stationery", description: "Calculators, notebooks and study supplies", created_at: now },
    { category_id: 7, category_name: "Sports Equipment", description: "Fitness gear, protective equipment and outdoor sports items", created_at: now },
    { category_id: 8, category_name: "Other", description: "Anything that does not fit another category", created_at: now },
  ];

  const users: UserRow[] = [
    { user_id: 1, full_name: "Alice Morgan", email: "admin@reusehub.example", password_hash: adminHash, phone: "+1-555-0100", location: "University District", profile_image: null, role: "admin", account_status: "active", created_at: daysAgoIso(180), updated_at: daysAgoIso(180) },
    { user_id: 2, full_name: "Maya Chen", email: "maya.chen@example.com", password_hash: PLACEHOLDER_HASH, phone: "+1-555-0101", location: "Riverside", profile_image: null, role: "user", account_status: "active", created_at: daysAgoIso(120), updated_at: daysAgoIso(120) },
    { user_id: 3, full_name: "Omar Haddad", email: "omar.haddad@example.com", password_hash: PLACEHOLDER_HASH, phone: "+1-555-0102", location: "Maple Heights", profile_image: null, role: "user", account_status: "active", created_at: daysAgoIso(110), updated_at: daysAgoIso(110) },
    { user_id: 4, full_name: "Priya Nair", email: "priya.nair@example.com", password_hash: PLACEHOLDER_HASH, phone: "+1-555-0103", location: "Old Town", profile_image: null, role: "user", account_status: "active", created_at: daysAgoIso(95), updated_at: daysAgoIso(95) },
    { user_id: 5, full_name: "Lucas Meyer", email: "lucas.meyer@example.com", password_hash: PLACEHOLDER_HASH, phone: "+1-555-0104", location: "Lakeview", profile_image: null, role: "user", account_status: "active", created_at: daysAgoIso(85), updated_at: daysAgoIso(85) },
    { user_id: 6, full_name: "Sofia Rossi", email: "sofia.rossi@example.com", password_hash: PLACEHOLDER_HASH, phone: "+1-555-0105", location: "University District", profile_image: null, role: "user", account_status: "active", created_at: daysAgoIso(70), updated_at: daysAgoIso(70) },
    { user_id: 7, full_name: "Daniel Okoye", email: "daniel.okoye@example.com", password_hash: PLACEHOLDER_HASH, phone: "+1-555-0106", location: "Riverside", profile_image: null, role: "user", account_status: "active", created_at: daysAgoIso(60), updated_at: daysAgoIso(60) },
    { user_id: 8, full_name: "Ethan Brooks", email: "ethan.brooks@example.com", password_hash: PLACEHOLDER_HASH, phone: "+1-555-0107", location: "Old Town", profile_image: null, role: "user", account_status: "suspended", created_at: daysAgoIso(50), updated_at: daysAgoIso(20) },
    { user_id: 9, full_name: "Hannah Lee", email: "hannah.lee@example.com", password_hash: PLACEHOLDER_HASH, phone: "+1-555-0108", location: "Lakeview", profile_image: null, role: "user", account_status: "inactive", created_at: daysAgoIso(45), updated_at: daysAgoIso(15) },
  ];

  const items: ItemRow[] = [
    { item_id: 1, user_id: 2, category_id: 1, item_name: "Introduction to Algorithms (3rd Edition)", description: "Hardcover CS textbook, light highlighting in chapters 1-6.", condition: "Good", image_url: null, created_at: daysAgoIso(14), updated_at: daysAgoIso(14) },
    { item_id: 2, user_id: 2, category_id: 5, item_name: "Adjustable Desk Lamp", description: "LED desk lamp with three brightness levels.", condition: "Like New", image_url: null, created_at: daysAgoIso(12), updated_at: daysAgoIso(12) },
    { item_id: 3, user_id: 2, category_id: 8, item_name: "Spare Backpack", description: "25L backpack, not yet published as a listing.", condition: "Good", image_url: null, created_at: daysAgoIso(11), updated_at: daysAgoIso(11) },
    { item_id: 4, user_id: 3, category_id: 7, item_name: "Cycling Helmet", description: "Adult size M helmet, no crashes, new pads included.", condition: "Good", image_url: null, created_at: daysAgoIso(10), updated_at: daysAgoIso(10) },
    { item_id: 5, user_id: 3, category_id: 6, item_name: "Casio fx-991 Scientific Calculator", description: "Fully working, includes cover.", condition: "Like New", image_url: null, created_at: daysAgoIso(25), updated_at: daysAgoIso(25) },
    { item_id: 6, user_id: 4, category_id: 3, item_name: "Winter Jacket (Size M)", description: "Warm waterproof jacket, zipper works perfectly.", condition: "Good", image_url: null, created_at: daysAgoIso(20), updated_at: daysAgoIso(20) },
    { item_id: 7, user_id: 4, category_id: 2, item_name: "Bluetooth Speaker", description: "Portable speaker, battery holds about 4 hours.", condition: "Fair", image_url: null, created_at: daysAgoIso(5), updated_at: daysAgoIso(5) },
    { item_id: 8, user_id: 5, category_id: 4, item_name: "Oak Bookshelf", description: "Five-shelf solid oak bookshelf, 180 cm tall. Pickup only.", condition: "Good", image_url: null, created_at: daysAgoIso(8), updated_at: daysAgoIso(8) },
    { item_id: 9, user_id: 5, category_id: 8, item_name: "Strategy Board Game Collection", description: "Three complete strategy games with all pieces.", condition: "Like New", image_url: null, created_at: daysAgoIso(4), updated_at: daysAgoIso(4) },
    { item_id: 10, user_id: 6, category_id: 7, item_name: "Yoga Mat", description: "6 mm mat with carrying strap.", condition: "Like New", image_url: null, created_at: daysAgoIso(18), updated_at: daysAgoIso(18) },
    { item_id: 11, user_id: 6, category_id: 2, item_name: "Old Laptop Charger", description: "65W charger, fits several older laptop models.", condition: "Fair", image_url: null, created_at: daysAgoIso(9), updated_at: daysAgoIso(9) },
    { item_id: 12, user_id: 7, category_id: 5, item_name: "Non-stick Cookware Set", description: "Pots and pans, 5 pieces, coating still intact.", condition: "Good", image_url: null, created_at: daysAgoIso(2), updated_at: daysAgoIso(2) },
    { item_id: 13, user_id: 7, category_id: 1, item_name: "Fantasy Novel Collection (10 books)", description: "Ten paperback fantasy novels in a box.", condition: "Good", image_url: null, created_at: daysAgoIso(30), updated_at: daysAgoIso(30) },
  ];

  // 12 listings (Spare Backpack item_id 3 intentionally stays unlisted)
  // 5 Available, 2 Reserved, 4 Completed, 1 Removed
  const listings: ListingRow[] = [
    { listing_id: 1, item_id: 1, listing_type: "Donation", exchange_preferences: null, location: "Riverside", status: "Available", listed_at: daysAgoIso(14), updated_at: daysAgoIso(14) },
    { listing_id: 2, item_id: 2, listing_type: "Exchange", exchange_preferences: "Looking for stationery or a small shelf", location: "Riverside", status: "Available", listed_at: daysAgoIso(12), updated_at: daysAgoIso(12) },
    { listing_id: 3, item_id: 4, listing_type: "Donation", exchange_preferences: null, location: "Maple Heights", status: "Reserved", listed_at: daysAgoIso(10), updated_at: daysAgoIso(3) },
    { listing_id: 4, item_id: 5, listing_type: "Exchange", exchange_preferences: "Open to a notebook set or a USB drive", location: "Maple Heights", status: "Completed", listed_at: daysAgoIso(25), updated_at: daysAgoIso(18) },
    { listing_id: 5, item_id: 6, listing_type: "Donation", exchange_preferences: null, location: "Old Town", status: "Completed", listed_at: daysAgoIso(20), updated_at: daysAgoIso(14) },
    { listing_id: 6, item_id: 7, listing_type: "Exchange", exchange_preferences: "Interested in books or board games", location: "Old Town", status: "Available", listed_at: daysAgoIso(5), updated_at: daysAgoIso(5) },
    { listing_id: 7, item_id: 8, listing_type: "Donation", exchange_preferences: null, location: "Lakeview", status: "Reserved", listed_at: daysAgoIso(8), updated_at: daysAgoIso(2) },
    { listing_id: 8, item_id: 9, listing_type: "Exchange", exchange_preferences: "Happy to swap for puzzles or card games", location: "Lakeview", status: "Available", listed_at: daysAgoIso(4), updated_at: daysAgoIso(4) },
    { listing_id: 9, item_id: 10, listing_type: "Donation", exchange_preferences: null, location: "University District", status: "Completed", listed_at: daysAgoIso(18), updated_at: daysAgoIso(12) },
    { listing_id: 10, item_id: 11, listing_type: "Donation", exchange_preferences: null, location: "University District", status: "Removed", listed_at: daysAgoIso(9), updated_at: daysAgoIso(7) },
    { listing_id: 11, item_id: 12, listing_type: "Donation", exchange_preferences: null, location: "Riverside", status: "Available", listed_at: daysAgoIso(2), updated_at: daysAgoIso(2) },
    { listing_id: 12, item_id: 13, listing_type: "Exchange", exchange_preferences: "Would like science-fiction paperbacks", location: "Riverside", status: "Completed", listed_at: daysAgoIso(30), updated_at: daysAgoIso(20) },
  ];

  // 15 requests: 5 Pending, 6 Accepted, 3 Rejected, 1 Cancelled
  const requests: RequestRow[] = [
    { request_id: 1, listing_id: 1, requester_id: 3, request_message: "Hi Maya, I am taking an algorithms course this term and would really use this book.", status: "Pending", requested_at: daysAgoIso(6), updated_at: daysAgoIso(6) },
    { request_id: 2, listing_id: 1, requester_id: 4, request_message: "Hello! I would love this textbook for self-study. I can pick it up this weekend.", status: "Pending", requested_at: daysAgoIso(4), updated_at: daysAgoIso(4) },
    { request_id: 3, listing_id: 3, requester_id: 7, request_message: "Hi, I just started cycling to work. Is the helmet still free?", status: "Rejected", requested_at: daysAgoIso(8), updated_at: daysAgoIso(3) },
    { request_id: 4, listing_id: 3, requester_id: 6, request_message: "I would really appreciate the helmet, I can collect it tomorrow.", status: "Accepted", requested_at: daysAgoIso(7), updated_at: daysAgoIso(3) },
    { request_id: 5, listing_id: 4, requester_id: 4, request_message: "I can offer a pack of notebooks in exchange.", status: "Accepted", requested_at: daysAgoIso(22), updated_at: daysAgoIso(20) },
    { request_id: 6, listing_id: 5, requester_id: 2, request_message: "It would be perfect for the coming winter, thank you!", status: "Rejected", requested_at: daysAgoIso(18), updated_at: daysAgoIso(16) },
    { request_id: 7, listing_id: 5, requester_id: 5, request_message: "Hi Priya, I am looking for a warm jacket and this fits what I need.", status: "Accepted", requested_at: daysAgoIso(17), updated_at: daysAgoIso(16) },
    { request_id: 8, listing_id: 6, requester_id: 5, request_message: "I can offer two paperback novels for it.", status: "Pending", requested_at: daysAgoIso(3), updated_at: daysAgoIso(3) },
    { request_id: 9, listing_id: 6, requester_id: 7, request_message: "Would you swap it for a board game?", status: "Pending", requested_at: daysAgoIso(2), updated_at: daysAgoIso(2) },
    { request_id: 10, listing_id: 7, requester_id: 2, request_message: "I have a van and can pick the shelf up on Saturday.", status: "Accepted", requested_at: daysAgoIso(6), updated_at: daysAgoIso(2) },
    { request_id: 11, listing_id: 8, requester_id: 6, request_message: "Could I swap a card game collection for these?", status: "Rejected", requested_at: daysAgoIso(4), updated_at: daysAgoIso(3) },
    { request_id: 12, listing_id: 8, requester_id: 2, request_message: "Interested, but I may not be able to collect it this month.", status: "Cancelled", requested_at: daysAgoIso(3), updated_at: daysAgoIso(2) },
    { request_id: 13, listing_id: 8, requester_id: 3, request_message: "I have two puzzles to swap if you are interested.", status: "Pending", requested_at: daysAgoIso(1), updated_at: daysAgoIso(1) },
    { request_id: 14, listing_id: 9, requester_id: 3, request_message: "I would like to start yoga, could I have the mat?", status: "Accepted", requested_at: daysAgoIso(16), updated_at: daysAgoIso(14) },
    { request_id: 15, listing_id: 12, requester_id: 4, request_message: "I can swap five science-fiction paperbacks.", status: "Accepted", requested_at: daysAgoIso(26), updated_at: daysAgoIso(24) },
  ];

  // 6 transactions: 1 Pending, 1 Confirmed, 4 Completed
  const transactions: TransactionRow[] = [
    { transaction_id: 1, request_id: 4, status: "Pending", transaction_date: daysAgoIso(3), owner_confirmed_at: null, requester_confirmed_at: null, completed_at: null },
    { transaction_id: 2, request_id: 5, status: "Completed", transaction_date: daysAgoIso(20), owner_confirmed_at: daysAgoIso(19), requester_confirmed_at: daysAgoIso(18), completed_at: daysAgoIso(18) },
    { transaction_id: 3, request_id: 7, status: "Completed", transaction_date: daysAgoIso(16), owner_confirmed_at: daysAgoIso(15), requester_confirmed_at: daysAgoIso(14), completed_at: daysAgoIso(14) },
    { transaction_id: 4, request_id: 10, status: "Confirmed", transaction_date: daysAgoIso(2), owner_confirmed_at: daysAgoIso(1), requester_confirmed_at: null, completed_at: null },
    { transaction_id: 5, request_id: 14, status: "Completed", transaction_date: daysAgoIso(14), owner_confirmed_at: daysAgoIso(13), requester_confirmed_at: daysAgoIso(12), completed_at: daysAgoIso(12) },
    { transaction_id: 6, request_id: 15, status: "Completed", transaction_date: daysAgoIso(24), owner_confirmed_at: daysAgoIso(21), requester_confirmed_at: daysAgoIso(20), completed_at: daysAgoIso(20) },
  ];

  // 7 reviews
  const reviews: ReviewRow[] = [
    { review_id: 1, transaction_id: 2, reviewer_id: 4, reviewee_id: 3, rating: 5, comment: "Calculator was exactly as described and Omar was very friendly.", created_at: daysAgoIso(17) },
    { review_id: 2, transaction_id: 2, reviewer_id: 3, reviewee_id: 4, rating: 4, comment: "Smooth exchange, the notebooks were a nice touch.", created_at: daysAgoIso(17) },
    { review_id: 3, transaction_id: 3, reviewer_id: 5, reviewee_id: 4, rating: 5, comment: "Great jacket, thank you so much for the donation!", created_at: daysAgoIso(13) },
    { review_id: 4, transaction_id: 3, reviewer_id: 4, reviewee_id: 5, rating: 4, comment: "Easy pickup, polite and on time.", created_at: daysAgoIso(13) },
    { review_id: 5, transaction_id: 5, reviewer_id: 3, reviewee_id: 6, rating: 3, comment: "The mat was fine, but pickup was delayed by an hour.", created_at: daysAgoIso(11) },
    { review_id: 6, transaction_id: 6, reviewer_id: 4, reviewee_id: 7, rating: 5, comment: "The books were in excellent condition. Very happy with the swap.", created_at: daysAgoIso(19) },
    { review_id: 7, transaction_id: 6, reviewer_id: 7, reviewee_id: 4, rating: 3, comment: "Friendly, but it took two weeks to arrange the handover.", created_at: daysAgoIso(19) },
  ];

  return {
    seq: {
      users: users.length,
      categories: categories.length,
      items: items.length,
      listings: listings.length,
      requests: requests.length,
      transactions: transactions.length,
      reviews: reviews.length,
    },
    users,
    categories,
    items,
    listings,
    requests,
    transactions,
    reviews,
    last_mv_refresh: now,
  };
}

let db: Database;

function loadDatabase(): Database {
  if (fs.existsSync(DATA_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) as Database;
      const envAdminPass = process.env.ADMIN_PASSWORD?.trim();
      if (envAdminPass) {
        const admin = parsed.users.find((u) => u.role === "admin");
        if (admin) admin.password_hash = hashPassword(envAdminPass);
      }
      return parsed;
    } catch {
      // Fallback to fresh seed if file is corrupted
    }
  }
  const fresh = createSeedDatabase();
  saveDatabase(fresh);
  return fresh;
}

function saveDatabase(target: Database = db): void {
  fs.writeFileSync(DATA_FILE, JSON.stringify(target, null, 2), "utf8");
}

db = loadDatabase();

// ---------------------------------------------------------------------
// Database Views & Helper Queries (Mirroring 07_database_views.sql)
// ---------------------------------------------------------------------

function vListingDetails(listing: ListingRow) {
  const item = db.items.find((i) => i.item_id === listing.item_id);
  const category = item ? db.categories.find((c) => c.category_id === item.category_id) : undefined;
  const owner = item ? db.users.find((u) => u.user_id === item.user_id) : undefined;
  return {
    listing_id: listing.listing_id,
    status: listing.status,
    listing_status: listing.status,
    listing_type: listing.listing_type,
    exchange_preferences: listing.exchange_preferences,
    location: listing.location,
    listed_at: listing.listed_at,
    item_id: item?.item_id ?? 0,
    item_name: item?.item_name ?? "",
    description: item?.description ?? null,
    condition: item?.condition ?? "Good",
    image_url: item?.image_url ?? null,
    category_id: category?.category_id ?? 0,
    category_name: category?.category_name ?? "Other",
    owner_id: owner?.user_id ?? 0,
    owner_user_id: owner?.user_id ?? 0,
    owner_name: owner?.full_name ?? "Member",
    owner_profile_image: owner?.profile_image ?? null,
  };
}

function vRequestDetails(reqRow: RequestRow) {
  const listing = db.listings.find((l) => l.listing_id === reqRow.listing_id)!;
  const item = db.items.find((i) => i.item_id === listing.item_id)!;
  const requester = db.users.find((u) => u.user_id === reqRow.requester_id)!;
  const owner = db.users.find((u) => u.user_id === item.user_id)!;
  return {
    request_id: reqRow.request_id,
    status: reqRow.status,
    request_status: reqRow.status,
    request_message: reqRow.request_message,
    requested_at: reqRow.requested_at,
    updated_at: reqRow.updated_at,
    listing_id: listing.listing_id,
    listing_status: listing.status,
    listing_type: listing.listing_type,
    exchange_preferences: listing.exchange_preferences,
    item_id: item.item_id,
    item_name: item.item_name,
    requester_id: requester.user_id,
    requester_name: requester.full_name,
    owner_id: owner.user_id,
    owner_name: owner.full_name,
  };
}

interface TransactionDetailBase {
  transaction_id: number;
  status: TransactionStatus;
  transaction_status: TransactionStatus;
  transaction_date: string;
  owner_confirmed_at: string | null;
  requester_confirmed_at: string | null;
  owner_confirmed: boolean;
  requester_confirmed: boolean;
  completed_at: string | null;
  request_id: number;
  listing_id: number;
  listing_type: ListingType;
  item_id: number;
  item_name: string;
  receiver_id: number;
  receiver_name: string;
  giver_id: number;
  giver_name: string;
}

interface TransactionDetailForViewer extends TransactionDetailBase {
  my_role: "owner" | "requester";
  other_name: string;
  other_phone: string | null;
  has_reviewed: boolean;
}

function vTransactionDetails(txn: TransactionRow): TransactionDetailBase;
function vTransactionDetails(txn: TransactionRow, viewerId: number): TransactionDetailForViewer;
function vTransactionDetails(
  txn: TransactionRow,
  viewerId?: number
): TransactionDetailBase | TransactionDetailForViewer {
  const reqRow = db.requests.find((r) => r.request_id === txn.request_id)!;
  const listing = db.listings.find((l) => l.listing_id === reqRow.listing_id)!;
  const item = db.items.find((i) => i.item_id === listing.item_id)!;
  const recv = db.users.find((u) => u.user_id === reqRow.requester_id)!;
  const giver = db.users.find((u) => u.user_id === item.user_id)!;
  const base = {
    transaction_id: txn.transaction_id,
    status: txn.status,
    transaction_status: txn.status,
    transaction_date: txn.transaction_date,
    owner_confirmed_at: txn.owner_confirmed_at,
    requester_confirmed_at: txn.requester_confirmed_at,
    owner_confirmed: txn.owner_confirmed_at !== null,
    requester_confirmed: txn.requester_confirmed_at !== null,
    completed_at: txn.completed_at,
    request_id: reqRow.request_id,
    listing_id: listing.listing_id,
    listing_type: listing.listing_type,
    item_id: item.item_id,
    item_name: item.item_name,
    receiver_id: recv.user_id,
    receiver_name: recv.full_name,
    giver_id: giver.user_id,
    giver_name: giver.full_name,
  };
  if (viewerId !== undefined) {
    const myRole = giver.user_id === viewerId ? "owner" : "requester";
    return {
      ...base,
      my_role: myRole,
      other_name: myRole === "owner" ? recv.full_name : giver.full_name,
      other_phone: myRole === "owner" ? recv.phone : giver.phone,
      has_reviewed: db.reviews.some(
        (rv) => rv.transaction_id === txn.transaction_id && rv.reviewer_id === viewerId
      ),
    };
  }
  return base;
}

function vUserRatingSummary(userId: number) {
  const received = db.reviews.filter((r) => r.reviewee_id === userId);
  const count = received.length;
  const avg = count ? Number((received.reduce((s, r) => s + r.rating, 0) / count).toFixed(2)) : null;
  const positiveCount = received.filter((r) => r.rating >= 4).length;
  return {
    average_rating: avg,
    review_count: count,
    positive_feedback: count ? Math.round((positiveCount / count) * 100) : null,
  };
}

function vReviewDetails(rv: ReviewRow) {
  const reviewer = db.users.find((u) => u.user_id === rv.reviewer_id)!;
  const reviewee = db.users.find((u) => u.user_id === rv.reviewee_id)!;
  const txn = db.transactions.find((t) => t.transaction_id === rv.transaction_id)!;
  const reqRow = db.requests.find((r) => r.request_id === txn.request_id)!;
  const listing = db.listings.find((l) => l.listing_id === reqRow.listing_id)!;
  const item = db.items.find((i) => i.item_id === listing.item_id)!;
  return {
    review_id: rv.review_id,
    transaction_id: rv.transaction_id,
    rating: rv.rating,
    comment: rv.comment,
    created_at: rv.created_at,
    reviewer_id: reviewer.user_id,
    reviewer_name: reviewer.full_name,
    reviewee_id: reviewee.user_id,
    reviewee_name: reviewee.full_name,
    item_name: item.item_name,
    giver_id: item.user_id,
    receiver_id: reqRow.requester_id,
  };
}

function publicUser(user: UserRow) {
  return {
    user_id: user.user_id,
    full_name: user.full_name,
    email: user.email,
    phone: user.phone,
    location: user.location,
    profile_image: user.profile_image,
    role: user.role,
    account_status: user.account_status,
    joined_at: user.created_at,
  };
}

// ---------------------------------------------------------------------
// Express Setup & Auth Middleware
// ---------------------------------------------------------------------

const app = express();
app.set("trust proxy", true);
app.use(express.json({ limit: "2mb" }));

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "Max-Age=86400",
  ];
  if (isHttps) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const parts = [
    `${COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0",
  ];
  if (isHttps) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function getAuthenticatedUser(req: Request): UserRow | null {
  let token: string | null = null;
  let source: "bearer" | "cookie" = "bearer";

  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    token = authHeader.slice(7).trim();
    source = "bearer";
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[COOKIE_NAME]) {
      token = cookies[COOKIE_NAME];
      source = "cookie";
    }
  }

  if (!token) return null;

  // CSRF check for cookie-authenticated mutations
  if (source === "cookie" && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const xrw = req.headers["x-requested-with"];
    const origin = req.headers.origin;
    const host = (req.headers["x-forwarded-host"] as string) || req.headers.host;
    let originOk = false;
    if (origin && host) {
      try {
        originOk = new URL(origin).host === host;
      } catch {
        originOk = false;
      }
    }
    if (xrw !== "ReUseHub" && !originOk) {
      return null;
    }
  }

  const verified = verifyToken(token);
  if (!verified) return null;
  const user = db.users.find((u) => u.user_id === verified.user_id);
  if (!user || user.account_status !== "active") return null;
  return user;
}

interface AuthedRequest extends Request {
  user?: UserRow;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: "Authentication required" });
  }
  req.user = user;
  return next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: "Authentication required" });
  }
  if (user.role !== "admin" || user.account_status !== "active") {
    return res.status(403).json({ success: false, message: "Admin access required" });
  }
  req.user = user;
  return next();
}

// ---------------------------------------------------------------------
// Health Routes
// ---------------------------------------------------------------------

app.get("/api/health", (_req, res) => {
  res.json({ success: true, message: "ReUseHub API is healthy" });
});

app.get("/api/health/database", (_req, res) => {
  res.json({
    success: true,
    database: "connected",
    message: "ReUseHub database connection is healthy",
    tables: {
      users: db.users.length,
      categories: db.categories.length,
      items: db.items.length,
      listings: db.listings.length,
      requests: db.requests.length,
      transactions: db.transactions.length,
      reviews: db.reviews.length,
    },
  });
});

// ---------------------------------------------------------------------
// Auth Routes (+ First-Run Admin Setup)
// ---------------------------------------------------------------------

app.get("/api/auth/setup-status", (_req, res) => {
  const envAdminPass = Boolean(process.env.ADMIN_PASSWORD?.trim());
  const admin = db.users.find((u) => u.role === "admin");
  const needsSetup = !envAdminPass && Boolean(admin && admin.password_hash === PLACEHOLDER_HASH);
  res.json({
    success: true,
    needs_admin_setup: needsSetup,
    admin_email: admin?.email || "admin@reusehub.example",
  });
});

app.post("/api/auth/setup-admin", (req, res) => {
  if (process.env.ADMIN_PASSWORD?.trim()) {
    return res.status(403).json({ success: false, message: "Admin password is already configured via environment." });
  }
  const admin = db.users.find((u) => u.role === "admin");
  if (!admin || admin.password_hash !== PLACEHOLDER_HASH) {
    return res.status(409).json({ success: false, message: "Admin account has already been set up." });
  }
  const password = String(req.body?.password || "");
  if (password.length < 8) {
    return res.status(400).json({ success: false, message: "Password must be at least 8 characters." });
  }
  admin.password_hash = hashPassword(password);
  admin.updated_at = new Date().toISOString();
  saveDatabase();
  res.json({
    success: true,
    message: "Admin password saved successfully.",
    email: admin.email,
  });
});

app.post("/api/auth/register", (req, res) => {
  const fullName = String(req.body?.full_name || "").trim();
  const email = String(req.body?.email || "").trim().toLowerCase();
  const phone = req.body?.phone ? String(req.body.phone).trim() : null;
  const location = req.body?.location ? String(req.body.location).trim() : null;
  const password = String(req.body?.password || "");

  if (!fullName || !email || !password) {
    return res.status(400).json({ success: false, message: "Full name, email and password are required" });
  }
  if (fullName.length < 2 || fullName.length > 100) {
    return res.status(400).json({ success: false, message: "Invalid full name length" });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ success: false, message: "Please enter a valid email" });
  }
  if (password.length < 8) {
    return res.status(400).json({ success: false, message: "Password must contain at least 8 characters" });
  }
  if (phone && phone.length > 30) {
    return res.status(400).json({ success: false, message: "Phone number is too long" });
  }
  if (location && location.length > 120) {
    return res.status(400).json({ success: false, message: "Location is too long" });
  }
  if (db.users.some((u) => u.email === email)) {
    return res.status(409).json({ success: false, message: "Email address is already registered" });
  }

  const now = new Date().toISOString();
  const newUser: UserRow = {
    user_id: ++db.seq.users,
    full_name: fullName,
    email,
    password_hash: hashPassword(password),
    phone,
    location,
    profile_image: null,
    role: "user",
    account_status: "active",
    created_at: now,
    updated_at: now,
  };
  db.users.push(newUser);
  saveDatabase();

  res.status(201).json({
    success: true,
    message: "Registration successful",
    user: {
      user_id: newUser.user_id,
      full_name: newUser.full_name,
      email: newUser.email,
      phone: newUser.phone,
      location: newUser.location,
      role: newUser.role,
      account_status: newUser.account_status,
      created_at: newUser.created_at,
    },
  });
});

app.post("/api/auth/login", (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const loginAs = req.body?.login_as ? String(req.body.login_as) : null;

  if (!email || !password) {
    return res.status(400).json({ success: false, message: "Email and password are required" });
  }
  if (loginAs && loginAs !== "user" && loginAs !== "admin") {
    return res.status(400).json({ success: false, message: "Invalid login role" });
  }

  const user = db.users.find((u) => u.email === email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ success: false, message: "Invalid email or password" });
  }
  if (user.account_status !== "active") {
    return res.status(403).json({ success: false, message: "Your account is not active" });
  }
  if (loginAs && loginAs !== user.role) {
    return res.status(403).json({ success: false, message: "Unauthorized login role" });
  }

  const token = signToken({ user_id: user.user_id, role: user.role });
  setSessionCookie(req, res, token);

  res.json({
    success: true,
    message: "Login successful",
    token,
    user: publicUser(user),
  });
});

app.post("/api/auth/logout", (req, res) => {
  clearSessionCookie(req, res);
  res.json({ success: true, message: "Logged out" });
});

// ---------------------------------------------------------------------
// Profile Routes
// ---------------------------------------------------------------------

app.get("/api/users/me", requireAuth, (req: AuthedRequest, res) => {
  res.json({ success: true, user: publicUser(req.user!) });
});

app.put("/api/users/me", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = req.body || {};
  const allowed = ["full_name", "phone", "location", "profile_image"];
  const keys = allowed.filter((k) => k in body);
  if (keys.length === 0) {
    return res.status(400).json({ success: false, message: "No valid profile fields provided" });
  }

  if ("full_name" in body) {
    const name = typeof body.full_name === "string" ? body.full_name.trim() : "";
    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ success: false, message: "Invalid full name length" });
    }
    user.full_name = name;
  }
  if ("phone" in body) {
    const p = body.phone ? String(body.phone).trim() : null;
    if (p && p.length > 30) return res.status(400).json({ success: false, message: "phone is too long" });
    user.phone = p;
  }
  if ("location" in body) {
    const loc = body.location ? String(body.location).trim() : null;
    if (loc && loc.length > 120) return res.status(400).json({ success: false, message: "location is too long" });
    user.location = loc;
  }
  if ("profile_image" in body) {
    if (!isSafeUrl(body.profile_image)) {
      return res.status(400).json({ success: false, message: "Invalid profile image URL" });
    }
    const img = body.profile_image ? String(body.profile_image).trim() : null;
    if (img && img.length > 500) return res.status(400).json({ success: false, message: "profile_image is too long" });
    user.profile_image = img;
  }

  user.updated_at = new Date().toISOString();
  saveDatabase();
  res.json({ success: true, message: "Profile updated successfully" });
});

app.get("/api/users/:id", (req, res) => {
  const userId = Number(req.params.id);
  const user = db.users.find((u) => u.user_id === userId);
  if (!user) return res.status(404).json({ success: false, message: "User not found" });
  const rating = vUserRatingSummary(userId);
  const itemsListed = db.items.filter((i) => i.user_id === userId).length;
  const reviews = db.reviews
    .filter((r) => r.reviewee_id === userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(vReviewDetails);
  res.json({
    success: true,
    user: {
      user_id: user.user_id,
      full_name: user.full_name,
      location: user.location,
      profile_image: user.profile_image,
      joined_at: user.created_at,
      items_listed: itemsListed,
      ...rating,
    },
    reviews,
  });
});

app.get("/api/users/:id/reviews", (req, res) => {
  const userId = Number(req.params.id);
  const reviews = db.reviews
    .filter((r) => r.reviewee_id === userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(vReviewDetails);
  res.json({ success: true, reviews });
});

// ---------------------------------------------------------------------
// Categories & Safe Image Upload
// ---------------------------------------------------------------------

app.get("/api/categories", (_req, res) => {
  const sorted = [...db.categories].sort((a, b) =>
    a.category_name.localeCompare(b.category_name)
  );
  res.json({ success: true, categories: sorted });
});

// Zero-dependency multipart PNG/JPEG upload parser with magic-byte validation
app.post("/api/uploads/image", requireAuth, (req: AuthedRequest, res) => {
  const contentType = req.headers["content-type"] || "";
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!match) {
    return res.status(400).json({ success: false, message: "Image upload requires multipart/form-data" });
  }
  const boundary = match[1] || match[2];
  const chunks: Buffer[] = [];
  let total = 0;
  const maxRequestBytes = 6 * 1024 * 1024;

  req.on("data", (chunk: Buffer) => {
    total += chunk.length;
    if (total > maxRequestBytes) {
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });

  req.on("end", () => {
    if (total > maxRequestBytes) {
      return res.status(400).json({ success: false, message: "Image must be 5MB or smaller" });
    }
    const raw = Buffer.concat(chunks);
    const boundaryBuf = Buffer.from("--" + boundary);
    const firstIdx = raw.indexOf(boundaryBuf);
    if (firstIdx === -1) {
      return res.status(400).json({ success: false, message: "Invalid upload payload" });
    }

    let pos = firstIdx + boundaryBuf.length;
    while (pos < raw.length) {
      if (raw[pos] === 45 && raw[pos + 1] === 45) break; // --
      if (raw[pos] === 13 && raw[pos + 1] === 10) pos += 2;
      const headerEnd = raw.indexOf(Buffer.from("\r\n\r\n"), pos);
      if (headerEnd === -1) break;
      const headerText = raw.subarray(pos, headerEnd).toString("utf8");
      const dataStart = headerEnd + 4;
      const nextBoundary = raw.indexOf(Buffer.from("\r\n--" + boundary), dataStart);
      if (nextBoundary === -1) break;

      if (/name="image"/i.test(headerText)) {
        const fileData = raw.subarray(dataStart, nextBoundary);
        if (fileData.length === 0 || fileData.length > 5 * 1024 * 1024) {
          return res.status(400).json({ success: false, message: "Image must be under 5MB" });
        }
        const isPng = fileData.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        const isJpg = fileData.length >= 3 && fileData[0] === 0xff && fileData[1] === 0xd8 && fileData[2] === 0xff;
        if (!isPng && !isJpg) {
          return res.status(400).json({ success: false, message: "Only valid JPG and PNG images are allowed" });
        }
        const filename = `${crypto.randomUUID()}${isPng ? ".png" : ".jpg"}`;
        const resolved = path.resolve(UPLOADS_DIR, filename);
        if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
          return res.status(400).json({ success: false, message: "Invalid upload path" });
        }
        fs.writeFileSync(resolved, fileData);
        return res.status(201).json({ success: true, image_url: `/uploads/items/${filename}` });
      }
      pos = nextBoundary + 2 + boundaryBuf.length;
    }
    return res.status(400).json({ success: false, message: "No image file found in upload" });
  });
});

// ---------------------------------------------------------------------
// Items Routes
// ---------------------------------------------------------------------

app.post("/api/items", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const itemName = String(req.body?.item_name || "").trim();
  const description = req.body?.description ? String(req.body.description).trim() : null;
  const categoryId = Number(req.body?.category_id);
  const condition = String(req.body?.condition || "") as ItemCondition;
  const imageUrl = req.body?.image_url ? String(req.body.image_url).trim() : null;

  if (!itemName || !categoryId || !condition) {
    return res.status(400).json({ success: false, message: "Item name, category and condition are required" });
  }
  if (itemName.length > 150 || !ITEM_CONDITIONS.includes(condition)) {
    return res.status(400).json({ success: false, message: "Invalid item name or condition" });
  }
  if (!db.categories.some((c) => c.category_id === categoryId)) {
    return res.status(400).json({ success: false, message: "Invalid category ID" });
  }
  if (!isSafeUrl(imageUrl)) {
    return res.status(400).json({ success: false, message: "Invalid image URL" });
  }

  const now = new Date().toISOString();
  const item: ItemRow = {
    item_id: ++db.seq.items,
    user_id: user.user_id,
    category_id: categoryId,
    item_name: itemName,
    description,
    condition,
    image_url: imageUrl,
    created_at: now,
    updated_at: now,
  };
  db.items.push(item);
  saveDatabase();
  res.status(201).json({ success: true, message: "Item created successfully", item });
});

app.get("/api/items/mine", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const items = db.items
    .filter((i) => i.user_id === user.user_id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((i) => {
      const cat = db.categories.find((c) => c.category_id === i.category_id);
      const listing = db.listings.find((l) => l.item_id === i.item_id);
      return {
        ...i,
        category_name: cat?.category_name ?? "Other",
        listing_id: listing?.listing_id ?? null,
        listing_type: listing?.listing_type ?? null,
        listing_status: listing?.status ?? null,
      };
    });
  res.json({ success: true, items });
});

app.put("/api/items/:id", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const itemId = Number(req.params.id);
  const item = db.items.find((i) => i.item_id === itemId && i.user_id === user.user_id);
  if (!item) {
    return res.status(404).json({ success: false, message: "Item not found or not owned by you" });
  }

  const body = req.body || {};
  if ("item_name" in body) {
    const name = typeof body.item_name === "string" ? body.item_name.trim() : "";
    if (!name || name.length > 150) {
      return res.status(400).json({ success: false, message: "Invalid item name" });
    }
    item.item_name = name;
  }
  if ("category_id" in body) {
    const cid = Number(body.category_id);
    if (!db.categories.some((c) => c.category_id === cid)) {
      return res.status(400).json({ success: false, message: "Invalid category ID" });
    }
    item.category_id = cid;
  }
  if ("condition" in body) {
    if (!ITEM_CONDITIONS.includes(body.condition)) {
      return res.status(400).json({ success: false, message: "Invalid item condition" });
    }
    item.condition = body.condition;
  }
  if ("description" in body) {
    item.description = body.description ? String(body.description).trim() : null;
  }
  if ("image_url" in body) {
    if (!isSafeUrl(body.image_url)) {
      return res.status(400).json({ success: false, message: "Invalid image URL" });
    }
    item.image_url = body.image_url ? String(body.image_url).trim() : null;
  }
  item.updated_at = new Date().toISOString();
  saveDatabase();
  res.json({ success: true, message: "Item updated successfully" });
});

// ---------------------------------------------------------------------
// Listings Routes
// ---------------------------------------------------------------------

app.post("/api/listings", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const itemId = Number(req.body?.item_id);
  const listingType = String(req.body?.listing_type || "") as ListingType;
  const location = String(req.body?.location || "").trim();
  const rawPref = req.body?.exchange_preferences;

  if (!itemId || !Number.isInteger(itemId)) {
    return res.status(400).json({ success: false, message: "Valid item_id is required" });
  }
  if (!LISTING_TYPES.includes(listingType)) {
    return res.status(400).json({ success: false, message: "Invalid listing type" });
  }
  if (!location || location.length > 120) {
    return res.status(400).json({ success: false, message: "Valid location is required" });
  }

  let exchangePreferences: string | null = null;
  if (listingType === "Exchange") {
    if (typeof rawPref !== "string" || !rawPref.trim()) {
      return res.status(400).json({ success: false, message: "Exchange preferences are required" });
    }
    exchangePreferences = rawPref.trim();
  }

  const item = db.items.find((i) => i.item_id === itemId);
  if (!item) return res.status(404).json({ success: false, message: "Item not found" });
  if (item.user_id !== user.user_id) return res.status(403).json({ success: false, message: "Item is not owned by you" });
  if (db.listings.some((l) => l.item_id === itemId)) {
    return res.status(409).json({ success: false, message: "This item already has a listing" });
  }

  const now = new Date().toISOString();
  const listing: ListingRow = {
    listing_id: ++db.seq.listings,
    item_id: itemId,
    listing_type: listingType,
    exchange_preferences: exchangePreferences,
    location,
    status: "Available",
    listed_at: now,
    updated_at: now,
  };
  db.listings.push(listing);
  saveDatabase();
  res.status(201).json({ success: true, message: "Listing created successfully", listing });
});

app.get("/api/listings", (req, res) => {
  const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
  const conditionParam = req.query.condition;
  const selectedConditions: string[] = Array.isArray(conditionParam)
    ? conditionParam.map(String)
    : conditionParam
      ? [String(conditionParam)]
      : [];
  const listingType = req.query.type ? String(req.query.type) : null;
  const location = req.query.location ? String(req.query.location).trim().toLowerCase() : null;
  const search = req.query.q ? String(req.query.q).trim().toLowerCase() : null;
  const sort = String(req.query.sort || "newest");
  const limit = Math.max(1, Math.min(Number(req.query.limit || 50), 100));
  const page = Math.max(1, Number(req.query.page || 1));

  if (listingType && !LISTING_TYPES.includes(listingType as ListingType)) {
    return res.status(400).json({ success: false, message: "Invalid listing type filter" });
  }
  for (const c of selectedConditions) {
    if (!ITEM_CONDITIONS.includes(c as ItemCondition)) {
      return res.status(400).json({ success: false, message: "Invalid condition filter" });
    }
  }

  let results = db.listings
    .filter((l) => l.status === "Available")
    .map(vListingDetails);

  if (categoryId) results = results.filter((r) => r.category_id === categoryId);
  if (selectedConditions.length > 0) results = results.filter((r) => selectedConditions.includes(r.condition));
  if (listingType) results = results.filter((r) => r.listing_type === listingType);
  if (location) results = results.filter((r) => r.location.toLowerCase().includes(location));
  if (search) {
    results = results.filter(
      (r) =>
        r.item_name.toLowerCase().includes(search) ||
        (r.description || "").toLowerCase().includes(search)
    );
  }

  if (sort === "name_asc") {
    results.sort((a, b) => a.item_name.localeCompare(b.item_name));
  } else {
    results.sort((a, b) => b.listed_at.localeCompare(a.listed_at) || b.listing_id - a.listing_id);
  }

  const start = (page - 1) * limit;
  const paged = results.slice(start, start + limit);
  res.json({ success: true, count: paged.length, page, listings: paged });
});

app.get("/api/listings/mine", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const listings = db.listings
    .map(vListingDetails)
    .filter((l) => l.owner_id === user.user_id)
    .sort((a, b) => b.listed_at.localeCompare(a.listed_at));
  res.json({ success: true, count: listings.length, listings });
});

app.get("/api/listings/:id", (req, res) => {
  const listingId = Number(req.params.id);
  const listing = db.listings.find((l) => l.listing_id === listingId);
  if (!listing) return res.status(404).json({ success: false, message: "Listing not found" });

  const detail = vListingDetails(listing);
  const owner = db.users.find((u) => u.user_id === detail.owner_id);
  const rating = vUserRatingSummary(detail.owner_id);
  const itemsListed = db.items.filter((i) => i.user_id === detail.owner_id).length;
  res.json({
    success: true,
    listing: {
      ...detail,
      owner: {
        user_id: detail.owner_id,
        full_name: detail.owner_name,
        profile_image: detail.owner_profile_image,
        joined_at: owner?.created_at ?? null,
        items_listed: itemsListed,
        ...rating,
      },
    },
  });
});

function applyListingStatusChange(listing: ListingRow, newStatus: ListingStatus): string | null {
  if (newStatus === listing.status) return null;
  const allowed =
    (listing.status === "Available" && (newStatus === "Reserved" || newStatus === "Removed")) ||
    (listing.status === "Reserved" && (newStatus === "Available" || newStatus === "Completed")) ||
    (listing.status === "Removed" && newStatus === "Available");
  if (!allowed) {
    return `Invalid listing status change: ${listing.status} -> ${newStatus}`;
  }
  listing.status = newStatus;
  listing.updated_at = new Date().toISOString();
  // Trigger fn_listings_after_removed: reject pending requests when removed
  if (newStatus === "Removed") {
    for (const r of db.requests) {
      if (r.listing_id === listing.listing_id && r.status === "Pending") {
        r.status = "Rejected";
        r.updated_at = new Date().toISOString();
      }
    }
  }
  return null;
}

app.patch("/api/listings/:id", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const listingId = Number(req.params.id);
  const listing = db.listings.find((l) => l.listing_id === listingId);
  if (!listing) return res.status(404).json({ success: false, message: "Listing not found" });
  const item = db.items.find((i) => i.item_id === listing.item_id);
  if (!item || item.user_id !== user.user_id) {
    return res.status(403).json({ success: false, message: "Listing not owned by you" });
  }

  const body = req.body || {};
  if ("status" in body) {
    if (!LISTING_STATUSES.includes(body.status)) {
      return res.status(400).json({ success: false, message: "Invalid listing status" });
    }
    const err = applyListingStatusChange(listing, body.status);
    if (err) return res.status(422).json({ success: false, message: err });
  }
  if ("location" in body) {
    const loc = typeof body.location === "string" ? body.location.trim() : "";
    if (!loc || loc.length > 120) {
      return res.status(400).json({ success: false, message: "Valid location is required" });
    }
    listing.location = loc;
  }
  if ("exchange_preferences" in body) {
    const pref = body.exchange_preferences ? String(body.exchange_preferences).trim() : null;
    if (listing.listing_type === "Donation" && pref !== null) {
      return res.status(400).json({ success: false, message: "Donation listings cannot have exchange preferences" });
    }
    if (listing.listing_type === "Exchange" && !pref) {
      return res.status(400).json({ success: false, message: "Exchange preferences cannot be empty" });
    }
    listing.exchange_preferences = pref;
  }
  listing.updated_at = new Date().toISOString();
  saveDatabase();
  res.json({ success: true, message: "Listing updated successfully", listing });
});

// ---------------------------------------------------------------------
// Requests Routes (Mirroring DB triggers + accept/reject/cancel)
// ---------------------------------------------------------------------

app.post("/api/listings/:id/requests", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const listingId = Number(req.params.id);
  const message = String(req.body?.request_message ?? req.body?.message ?? "").trim() || null;

  const listing = db.listings.find((l) => l.listing_id === listingId);
  if (!listing) return res.status(404).json({ success: false, message: "Listing not found" });
  const item = db.items.find((i) => i.item_id === listing.item_id)!;

  if (item.user_id === user.user_id) {
    return res.status(422).json({ success: false, message: "You cannot request your own listing" });
  }
  if (listing.status !== "Available") {
    return res.status(422).json({ success: false, message: `Listing is not available for requests (status: ${listing.status})` });
  }
  if (db.requests.some((r) => r.listing_id === listingId && r.requester_id === user.user_id)) {
    return res.status(409).json({ success: false, message: "You have already requested this listing" });
  }

  const now = new Date().toISOString();
  const reqRow: RequestRow = {
    request_id: ++db.seq.requests,
    listing_id: listingId,
    requester_id: user.user_id,
    request_message: message,
    status: "Pending",
    requested_at: now,
    updated_at: now,
  };
  db.requests.push(reqRow);
  saveDatabase();
  res.status(201).json({ success: true, message: "Request sent successfully", request: reqRow });
});

app.get("/api/requests/incoming", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const statusFilter = req.query.status ? String(req.query.status) : null;
  let rows = db.requests
    .map((r) => {
      const detail = vRequestDetails(r);
      const requester = db.users.find((u) => u.user_id === r.requester_id);
      return {
        ...detail,
        requester_phone: r.status === "Accepted" ? requester?.phone ?? null : null,
      };
    })
    .filter((r) => r.owner_id === user.user_id);

  if (statusFilter) rows = rows.filter((r) => r.request_status === statusFilter);
  rows.sort((a, b) => b.requested_at.localeCompare(a.requested_at) || b.request_id - a.request_id);
  res.json({ success: true, count: rows.length, requests: rows });
});

app.get("/api/requests/mine", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows = db.requests
    .map((r) => {
      const detail = vRequestDetails(r);
      const owner = db.users.find((u) => u.user_id === detail.owner_id);
      return {
        ...detail,
        owner_phone: r.status === "Accepted" ? owner?.phone ?? null : null,
      };
    })
    .filter((r) => r.requester_id === user.user_id)
    .sort((a, b) => b.requested_at.localeCompare(a.requested_at) || b.request_id - a.request_id);
  res.json({ success: true, count: rows.length, requests: rows });
});

app.post("/api/requests/:id/accept", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const reqId = Number(req.params.id);
  const reqRow = db.requests.find((r) => r.request_id === reqId);
  if (!reqRow) return res.status(404).json({ success: false, message: "Request not found" });

  const listing = db.listings.find((l) => l.listing_id === reqRow.listing_id)!;
  const item = db.items.find((i) => i.item_id === listing.item_id)!;
  if (item.user_id !== user.user_id) {
    return res.status(403).json({ success: false, message: "Only the listing owner can accept a request" });
  }
  if (reqRow.status !== "Pending") {
    return res.status(409).json({ success: false, message: `Request is ${reqRow.status} and cannot be accepted` });
  }
  if (listing.status !== "Available") {
    return res.status(409).json({ success: false, message: `Listing is ${listing.status} and cannot accept a request` });
  }

  const now = new Date().toISOString();
  reqRow.status = "Accepted";
  reqRow.updated_at = now;
  for (const other of db.requests) {
    if (other.listing_id === listing.listing_id && other.request_id !== reqRow.request_id && other.status === "Pending") {
      other.status = "Rejected";
      other.updated_at = now;
    }
  }
  listing.status = "Reserved";
  listing.updated_at = now;

  const txn: TransactionRow = {
    transaction_id: ++db.seq.transactions,
    request_id: reqRow.request_id,
    status: "Pending",
    transaction_date: now,
    owner_confirmed_at: null,
    requester_confirmed_at: null,
    completed_at: null,
  };
  db.transactions.push(txn);
  saveDatabase();
  res.json({
    success: true,
    message: "Request accepted and transaction created",
    transaction_id: txn.transaction_id,
  });
});

app.post("/api/requests/:id/reject", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const reqId = Number(req.params.id);
  const reqRow = db.requests.find((r) => r.request_id === reqId);
  if (!reqRow) return res.status(404).json({ success: false, message: "Request not found" });

  const listing = db.listings.find((l) => l.listing_id === reqRow.listing_id)!;
  const item = db.items.find((i) => i.item_id === listing.item_id)!;
  if (item.user_id !== user.user_id) {
    return res.status(403).json({ success: false, message: "Only the listing owner can reject a request" });
  }
  if (reqRow.status !== "Pending") {
    return res.status(409).json({ success: false, message: `Request is ${reqRow.status} and cannot be rejected` });
  }
  reqRow.status = "Rejected";
  reqRow.updated_at = new Date().toISOString();
  saveDatabase();
  res.json({ success: true, message: "Request rejected" });
});

app.post("/api/requests/:id/cancel", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const reqId = Number(req.params.id);
  const reqRow = db.requests.find((r) => r.request_id === reqId);
  if (!reqRow) return res.status(404).json({ success: false, message: "Request not found" });
  if (reqRow.requester_id !== user.user_id) {
    return res.status(403).json({ success: false, message: "Only the requester can cancel a request" });
  }
  if (reqRow.status !== "Pending") {
    return res.status(409).json({ success: false, message: `Request is ${reqRow.status} and cannot be cancelled here` });
  }
  reqRow.status = "Cancelled";
  reqRow.updated_at = new Date().toISOString();
  saveDatabase();
  res.json({ success: true, message: "Request cancelled" });
});

// ---------------------------------------------------------------------
// Transactions Routes (Mirroring confirm_transaction & cancel_transaction)
// ---------------------------------------------------------------------

app.get("/api/transactions/mine", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const transactions = db.transactions
    .map((t) => vTransactionDetails(t, user.user_id))
    .filter((t) => t.giver_id === user.user_id || t.receiver_id === user.user_id)
    .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
  res.json({ success: true, count: transactions.length, transactions });
});

app.get("/api/transactions/:id", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const txnId = Number(req.params.id);
  const txn = db.transactions.find((t) => t.transaction_id === txnId);
  if (!txn) return res.status(404).json({ success: false, message: "Transaction not found" });
  const detail = vTransactionDetails(txn, user.user_id);
  if (user.role !== "admin" && user.user_id !== detail.giver_id && user.user_id !== detail.receiver_id) {
    return res.status(403).json({ success: false, message: "You do not have access to this transaction" });
  }
  res.json({ success: true, transaction: detail });
});

app.post("/api/transactions/:id/confirm", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const txnId = Number(req.params.id);
  const txn = db.transactions.find((t) => t.transaction_id === txnId);
  if (!txn) return res.status(404).json({ success: false, message: "Transaction not found" });

  const reqRow = db.requests.find((r) => r.request_id === txn.request_id)!;
  const listing = db.listings.find((l) => l.listing_id === reqRow.listing_id)!;
  const item = db.items.find((i) => i.item_id === listing.item_id)!;
  const ownerId = item.user_id;
  const requesterId = reqRow.requester_id;

  if (user.user_id !== ownerId && user.user_id !== requesterId) {
    return res.status(403).json({ success: false, message: "Only transaction participants can confirm" });
  }
  if (txn.status !== "Pending" && txn.status !== "Confirmed") {
    return res.status(409).json({ success: false, message: `Transaction is ${txn.status} and cannot be confirmed` });
  }

  const now = new Date().toISOString();
  if (user.user_id === ownerId) {
    if (txn.owner_confirmed_at) {
      return res.status(409).json({ success: false, message: "Owner has already confirmed" });
    }
    txn.owner_confirmed_at = now;
  } else {
    if (txn.requester_confirmed_at) {
      return res.status(409).json({ success: false, message: "Requester has already confirmed" });
    }
    txn.requester_confirmed_at = now;
  }

  if (txn.owner_confirmed_at && txn.requester_confirmed_at) {
    txn.status = "Completed";
    txn.completed_at = now;
    listing.status = "Completed";
    listing.updated_at = now;
  } else {
    txn.status = "Confirmed";
  }

  saveDatabase();
  res.json({
    success: true,
    message:
      txn.status === "Completed"
        ? "Both participants confirmed. Transaction completed!"
        : "Your confirmation has been recorded. Waiting for the other participant.",
    transaction: vTransactionDetails(txn, user.user_id),
  });
});

app.post("/api/transactions/:id/cancel", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const txnId = Number(req.params.id);
  const txn = db.transactions.find((t) => t.transaction_id === txnId);
  if (!txn) return res.status(404).json({ success: false, message: "Transaction not found" });

  const reqRow = db.requests.find((r) => r.request_id === txn.request_id)!;
  const listing = db.listings.find((l) => l.listing_id === reqRow.listing_id)!;
  const item = db.items.find((i) => i.item_id === listing.item_id)!;

  if (user.user_id !== item.user_id && user.user_id !== reqRow.requester_id) {
    return res.status(403).json({ success: false, message: "Only transaction participants can cancel" });
  }
  if (txn.status !== "Pending" && txn.status !== "Confirmed") {
    return res.status(409).json({ success: false, message: `Transaction is ${txn.status} and cannot be cancelled` });
  }

  const now = new Date().toISOString();
  txn.status = "Cancelled";
  reqRow.status = "Cancelled";
  reqRow.updated_at = now;
  if (listing.status === "Reserved") {
    listing.status = "Available";
    listing.updated_at = now;
  }
  saveDatabase();
  res.json({ success: true, message: "Transaction cancelled and listing is available again" });
});

// ---------------------------------------------------------------------
// Reviews Routes
// ---------------------------------------------------------------------

app.post("/api/transactions/:id/reviews", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const txnId = Number(req.params.id);
  const rating = Number(req.body?.rating);
  const comment = req.body?.comment ? String(req.body.comment).trim() : null;

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ success: false, message: "Rating must be between 1 and 5" });
  }
  if (comment && comment.length > 500) {
    return res.status(400).json({ success: false, message: "Comment must be 500 characters or fewer" });
  }

  const txn = db.transactions.find((t) => t.transaction_id === txnId);
  if (!txn) return res.status(404).json({ success: false, message: "Transaction not found" });

  const detail = vTransactionDetails(txn);
  if (user.user_id !== detail.giver_id && user.user_id !== detail.receiver_id) {
    return res.status(403).json({ success: false, message: "Only transaction participants can leave a review" });
  }
  if (txn.status !== "Completed") {
    return res.status(422).json({ success: false, message: "Reviews are only allowed after the transaction is Completed" });
  }

  const revieweeId = user.user_id === detail.giver_id ? detail.receiver_id : detail.giver_id;
  if (
    db.reviews.some(
      (r) => r.transaction_id === txnId && r.reviewer_id === user.user_id && r.reviewee_id === revieweeId
    )
  ) {
    return res.status(409).json({ success: false, message: "You have already reviewed this transaction" });
  }

  const review: ReviewRow = {
    review_id: ++db.seq.reviews,
    transaction_id: txnId,
    reviewer_id: user.user_id,
    reviewee_id: revieweeId,
    rating,
    comment,
    created_at: new Date().toISOString(),
  };
  db.reviews.push(review);
  saveDatabase();
  res.status(201).json({ success: true, message: "Review posted successfully", review });
});

app.get("/api/reviews/mine", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const allMine = db.reviews
    .filter((r) => r.reviewer_id === user.user_id || r.reviewee_id === user.user_id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((rv) => {
      const d = vReviewDetails(rv);
      const isReceived = rv.reviewee_id === user.user_id;
      const otherId = isReceived ? rv.reviewer_id : rv.reviewee_id;
      return {
        review_id: d.review_id,
        transaction_id: d.transaction_id,
        direction: isReceived ? "received" : "given",
        other_name: isReceived ? d.reviewer_name : d.reviewee_name,
        other_role: otherId === d.giver_id ? "Owner" : "Requester",
        item_name: d.item_name,
        rating: d.rating,
        comment: d.comment,
        review_date: d.created_at,
        created_at: d.created_at,
      };
    });

  const pendingTransactions = db.transactions
    .filter((t) => t.status === "Completed")
    .map((t) => vTransactionDetails(t, user.user_id))
    .filter(
      (t) =>
        (t.giver_id === user.user_id || t.receiver_id === user.user_id) &&
        !t.has_reviewed
    );

  const ratingSummary = vUserRatingSummary(user.user_id);
  const receivedCount = allMine.filter((r) => r.direction === "received").length;

  res.json({
    success: true,
    summary: {
      average_rating: ratingSummary.average_rating,
      total_reviews: allMine.length,
      received_count: receivedCount,
      given_count: allMine.length - receivedCount,
      positive_feedback: ratingSummary.positive_feedback,
    },
    reviews: allMine,
    pending_transactions: pendingTransactions,
  });
});

// ---------------------------------------------------------------------
// Dashboard Summary Route
// ---------------------------------------------------------------------

app.get("/api/dashboard/summary", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const uid = user.user_id;

  const myListings = db.listings.map(vListingDetails).filter((l) => l.owner_id === uid);
  const activeListings = myListings.filter(
    (l) => l.listing_status === "Available" || l.listing_status === "Reserved"
  ).length;

  const incoming = db.requests.map(vRequestDetails).filter((r) => r.owner_id === uid);
  const pendingRequests = incoming.filter((r) => r.request_status === "Pending").length;

  const myTxns = db.transactions
    .map((t) => vTransactionDetails(t))
    .filter((t) => t.giver_id === uid || t.receiver_id === uid);
  const ongoingTransactions = myTxns.filter(
    (t) => t.transaction_status === "Pending" || t.transaction_status === "Confirmed"
  ).length;
  const completedHandovers = myTxns.filter((t) => t.transaction_status === "Completed").length;

  const activity = [
    ...incoming.map((r) => ({ kind: "request_received", item_name: r.item_name, created_at: r.requested_at })),
    ...db.requests
      .map(vRequestDetails)
      .filter((r) => r.requester_id === uid && r.request_status === "Accepted")
      .map((r) => ({ kind: "request_accepted", item_name: r.item_name, created_at: r.updated_at })),
    ...myTxns
      .filter((t) => t.transaction_status === "Completed" && t.completed_at)
      .map((t) => ({ kind: "handover_completed", item_name: t.item_name, created_at: t.completed_at! })),
  ]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 6);

  res.json({
    success: true,
    user: publicUser(user),
    stats: {
      active_listings: activeListings,
      pending_requests: pendingRequests,
      ongoing_transactions: ongoingTransactions,
      completed_handovers: completedHandovers,
    },
    recent_activity: activity,
  });
});

// ---------------------------------------------------------------------
// Admin Routes & Reports (Mirroring 08_materialized_views & 09_stored_procedures)
// ---------------------------------------------------------------------

app.get("/api/admin/summary", requireAdmin, (_req, res) => {
  res.json({
    success: true,
    summary: {
      total_users: db.users.length,
      active_users: db.users.filter((u) => u.account_status === "active").length,
      inactive_users: db.users.filter((u) => u.account_status === "inactive").length,
      suspended_users: db.users.filter((u) => u.account_status === "suspended").length,
      total_admins: db.users.filter((u) => u.role === "admin").length,
      total_items: db.items.length,
      total_listings: db.listings.length,
      total_donations: db.listings.filter((l) => l.listing_type === "Donation").length,
      total_exchanges: db.listings.filter((l) => l.listing_type === "Exchange").length,
      available_listings: db.listings.filter((l) => l.status === "Available").length,
      reserved_listings: db.listings.filter((l) => l.status === "Reserved").length,
      completed_listings: db.listings.filter((l) => l.status === "Completed").length,
      removed_listings: db.listings.filter((l) => l.status === "Removed").length,
      total_requests: db.requests.length,
      pending_requests: db.requests.filter((r) => r.status === "Pending").length,
      total_transactions: db.transactions.length,
      pending_transactions: db.transactions.filter((t) => t.status === "Pending").length,
      confirmed_transactions: db.transactions.filter((t) => t.status === "Confirmed").length,
      completed_transactions: db.transactions.filter((t) => t.status === "Completed").length,
      cancelled_transactions: db.transactions.filter((t) => t.status === "Cancelled").length,
      total_reviews: db.reviews.length,
    },
  });
});

app.get("/api/admin/users", requireAdmin, (req, res) => {
  const search = String(req.query.q || "").trim().toLowerCase();
  const users = db.users
    .filter(
      (u) =>
        !search ||
        u.full_name.toLowerCase().includes(search) ||
        u.email.toLowerCase().includes(search)
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((u) => ({
      ...publicUser(u),
      listing_count: db.listings.filter((l) => {
        const it = db.items.find((i) => i.item_id === l.item_id);
        return it?.user_id === u.user_id;
      }).length,
    }));
  res.json({ success: true, users });
});

app.patch("/api/admin/users/:id/status", requireAdmin, (req: AuthedRequest, res) => {
  const admin = req.user!;
  const targetId = Number(req.params.id);
  const newStatus = String(req.body?.account_status || "") as AccountStatus;
  if (!ACCOUNT_STATUSES.includes(newStatus)) {
    return res.status(400).json({ success: false, message: "Invalid account status" });
  }
  if (targetId === admin.user_id && newStatus !== "active") {
    return res.status(400).json({ success: false, message: "Admins cannot suspend or deactivate their own account" });
  }
  const user = db.users.find((u) => u.user_id === targetId);
  if (!user) return res.status(404).json({ success: false, message: "User not found" });
  user.account_status = newStatus;
  user.updated_at = new Date().toISOString();
  saveDatabase();
  res.json({
    success: true,
    message: `Account status updated to ${newStatus}`,
    user: publicUser(user),
  });
});

app.get("/api/admin/listings", requireAdmin, (req, res) => {
  const search = String(req.query.q || "").trim().toLowerCase();
  const status = String(req.query.status || "").trim();
  let listings = db.listings.map(vListingDetails);
  if (status) listings = listings.filter((l) => l.listing_status === status);
  if (search) {
    listings = listings.filter(
      (l) =>
        l.item_name.toLowerCase().includes(search) ||
        l.owner_name.toLowerCase().includes(search)
    );
  }
  listings.sort((a, b) => b.listed_at.localeCompare(a.listed_at));
  res.json({ success: true, listings });
});

app.patch("/api/admin/listings/:id", requireAdmin, (req, res) => {
  const listingId = Number(req.params.id);
  const newStatus = String(req.body?.status || "") as ListingStatus;
  if (newStatus !== "Removed" && newStatus !== "Available") {
    return res.status(400).json({ success: false, message: "Admin can only set listing status to Removed or Available" });
  }
  const listing = db.listings.find((l) => l.listing_id === listingId);
  if (!listing) return res.status(404).json({ success: false, message: "Listing not found" });
  const err = applyListingStatusChange(listing, newStatus);
  if (err) return res.status(422).json({ success: false, message: err });
  saveDatabase();
  res.json({ success: true, message: `Listing status updated to ${newStatus}`, listing });
});

app.get("/api/admin/requests", requireAdmin, (_req, res) => {
  res.json({
    success: true,
    requests: db.requests.map(vRequestDetails).sort((a, b) => b.requested_at.localeCompare(a.requested_at)),
  });
});

app.get("/api/admin/transactions", requireAdmin, (_req, res) => {
  res.json({
    success: true,
    transactions: db.transactions.map((t) => vTransactionDetails(t)).sort((a, b) => b.transaction_date.localeCompare(a.transaction_date)),
  });
});

app.get("/api/admin/reviews", requireAdmin, (_req, res) => {
  res.json({
    success: true,
    reviews: db.reviews.map(vReviewDetails).sort((a, b) => b.created_at.localeCompare(a.created_at)),
  });
});

app.post("/api/admin/reports/refresh", requireAdmin, (_req, res) => {
  db.last_mv_refresh = new Date().toISOString();
  saveDatabase();
  res.json({ success: true, message: "Materialized views refreshed", refreshed_at: db.last_mv_refresh });
});

app.get("/api/admin/reports/categories", requireAdmin, (_req, res) => {
  const report = db.categories
    .map((c) => {
      const catItems = db.items.filter((i) => i.category_id === c.category_id);
      const itemIds = new Set(catItems.map((i) => i.item_id));
      const catListings = db.listings.filter((l) => itemIds.has(l.item_id));
      return {
        category_id: c.category_id,
        category_name: c.category_name,
        total_items: catItems.length,
        total_listings: catListings.length,
        available_listings: catListings.filter((l) => l.status === "Available").length,
        reserved_listings: catListings.filter((l) => l.status === "Reserved").length,
        completed_listings: catListings.filter((l) => l.status === "Completed").length,
        removed_listings: catListings.filter((l) => l.status === "Removed").length,
      };
    })
    .sort((a, b) => a.category_name.localeCompare(b.category_name));
  res.json({ success: true, report });
});

app.get("/api/admin/reports/monthly-transactions", requireAdmin, (_req, res) => {
  const buckets = new Map<string, { transaction_month: string; total_transactions: number; pending_transactions: number; confirmed_transactions: number; completed_transactions: number; cancelled_transactions: number }>();
  for (const t of db.transactions) {
    const key = t.transaction_date.slice(0, 7) + "-01T00:00:00.000Z";
    const row = buckets.get(key) || {
      transaction_month: key,
      total_transactions: 0,
      pending_transactions: 0,
      confirmed_transactions: 0,
      completed_transactions: 0,
      cancelled_transactions: 0,
    };
    row.total_transactions += 1;
    if (t.status === "Pending") row.pending_transactions += 1;
    if (t.status === "Confirmed") row.confirmed_transactions += 1;
    if (t.status === "Completed") row.completed_transactions += 1;
    if (t.status === "Cancelled") row.cancelled_transactions += 1;
    buckets.set(key, row);
  }
  res.json({
    success: true,
    report: Array.from(buckets.values()).sort((a, b) => b.transaction_month.localeCompare(a.transaction_month)),
  });
});

app.get("/api/admin/reports/user-activity", requireAdmin, (_req, res) => {
  const report = db.users
    .map((u) => {
      const userItems = db.items.filter((i) => i.user_id === u.user_id);
      const userItemIds = new Set(userItems.map((i) => i.item_id));
      const userListings = db.listings.filter((l) => userItemIds.has(l.item_id));
      const totalTxns = db.transactions.filter((t) => {
        const d = vTransactionDetails(t);
        return d.giver_id === u.user_id || d.receiver_id === u.user_id;
      }).length;
      return {
        user_id: u.user_id,
        full_name: u.full_name,
        role: u.role,
        account_status: u.account_status,
        total_items: userItems.length,
        total_listings: userListings.length,
        total_requests: db.requests.filter((r) => r.requester_id === u.user_id).length,
        total_transactions: totalTxns,
        reviews_written: db.reviews.filter((r) => r.reviewer_id === u.user_id).length,
        reviews_received: db.reviews.filter((r) => r.reviewee_id === u.user_id).length,
      };
    })
    .sort((a, b) => a.user_id - b.user_id);
  res.json({ success: true, report });
});

// Unknown API route handler
app.all("/api/*", (_req, res) => {
  res.status(404).json({ success: false, message: "API endpoint not found" });
});

// ---------------------------------------------------------------------
// Serve Uploaded Images & Exact ReUseHub Frontend
// ---------------------------------------------------------------------

app.use("/uploads/items", express.static(UPLOADS_DIR));
app.use(express.static(FRONTEND_DIR, { index: "index.html" }));

// Fallback to frontend/index.html for root requests
app.get("*", (_req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`ReUseHub server running at http://localhost:${PORT}`);
});
