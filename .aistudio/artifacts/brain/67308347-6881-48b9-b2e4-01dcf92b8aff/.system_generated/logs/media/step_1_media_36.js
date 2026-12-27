// ---------------------------------------------------------------
// TEMPORARY SAMPLE DATA (mock) for the dashboard pages.
// When the Flask backend is ready, this whole file is replaced by
// fetch() calls. The field names copy our database columns, so
// Flask can return almost the same shapes.
// ---------------------------------------------------------------
function hoursAgo(n) {
  return new Date(Date.now() - n * 60 * 60 * 1000).toISOString();
}

// The logged-in user (Users table)
const currentUser = {
  user_id: 1,
  full_name: "Zainab Noor",
  email: "zainab@example.com",
  phone: "0300 1234567",
  joined_at: "2024-01-20",
  role: "admin" // "admin" or "regular_user". Change it to test the admin lock.
};

// Listings that belong to this user (Items + Listings + Categories tables)
const myListings = [
  { listing_id: 1, item_id: 5, item_name: "Cute Green Backpack", description: "Barely used backpack in excellent condition. Perfect for school or everyday use.", emoji: "🎒", image: "backpack.jpg",
    category_name: "Bags & Backpacks", condition: "Like New", listing_type: "Donation",
    listing_status: "Available", created_at: hoursAgo(48) },
  { listing_id: 2, item_id: 7, item_name: "Math Textbook", description: "First-year math textbook with a few pencil notes. Happy to swap for another course book.", emoji: "📘", image: "textbook.jpg",
    category_name: "Books", condition: "Good", listing_type: "Exchange",
    listing_status: "Available", created_at: hoursAgo(72) },
  { listing_id: 3, item_id: 8, item_name: "Plant Pot", description: "Ceramic plant pot with a drainage hole. Fits a small to medium plant.", emoji: "🪴", image: "plant.jpg",
    category_name: "Home & Living", condition: "Good", listing_type: "Donation",
    listing_status: "Reserved", created_at: hoursAgo(120) },
  { listing_id: 4, item_id: 9, item_name: "Mug", description: "White ceramic mug, no chips or cracks.", emoji: "☕", image: "mug.jpg",
    category_name: "Home & Living", condition: "Like New", listing_type: "Donation",
    listing_status: "Completed", created_at: hoursAgo(240) },
  { listing_id: 5, item_id: 10, item_name: "Desk Lamp", description: "Adjustable desk lamp with a warm bulb. Works well, small scratch on the base.", emoji: "💡", image: "lamp.jpg",
    category_name: "Home & Living", condition: "Fair", listing_type: "Exchange",
    listing_status: "Withdrawn", created_at: hoursAgo(360) }
];

// Requests other people sent to this user's listings (Requests table)
const receivedRequests = [
  { request_id: 1, item_name: "Cute Green Backpack", emoji: "🎒", listing_type: "Donation",
    requester_name: "Ayesha Khan", requester_phone: "0301 1112223", offered_item_name: null,
    message: "Hi! This would be perfect for my little brother's school.",
    request_date: hoursAgo(2), request_status: "Pending" },
  { request_id: 2, item_name: "Math Textbook", emoji: "📘", listing_type: "Exchange",
    requester_name: "Hamza Ali", requester_phone: "0302 4445556", offered_item_name: "Chemistry Notes",
    message: "I can swap my chemistry notes for this. They are in great shape!",
    request_date: hoursAgo(26), request_status: "Pending" },
  { request_id: 3, item_name: "Mug", emoji: "☕", listing_type: "Donation",
    requester_name: "Sana Malik", requester_phone: "0333 7778889", offered_item_name: null,
    message: "I would love a new mug for my desk.",
    request_date: hoursAgo(120), request_status: "Accepted" },
  { request_id: 4, item_name: "Desk Lamp", emoji: "💡", listing_type: "Exchange",
    requester_name: "Bilal Ahmed", requester_phone: "0345 0001112", offered_item_name: "Reading Light",
    message: "Would you swap for my reading light?",
    request_date: hoursAgo(300), request_status: "Rejected" }
];

// Requests this user sent to other people's listings (Requests table)
const sentRequests = [
  { request_id: 11, item_name: "Cozy Knit Sweater", emoji: "🧶", listing_type: "Donation",
    owner_name: "Ayesha Khan", owner_phone: "0301 1112223", offered_item_name: null,
    message: "It looks so cozy! I would take good care of it.",
    request_date: hoursAgo(5), request_status: "Pending" },
  { request_id: 12, item_name: "Set of Books", emoji: "📚", listing_type: "Exchange",
    owner_name: "Hamza Ali", owner_phone: "0302 4445556", offered_item_name: "Blue Water Bottle",
    message: "I would like to exchange these for my water bottle.",
    request_date: hoursAgo(72), request_status: "Accepted" },
  { request_id: 13, item_name: "Wireless Headphones", emoji: "🎧", listing_type: "Exchange",
    owner_name: "Bilal Ahmed", owner_phone: "0345 0001112", offered_item_name: "Desk Lamp",
    message: "Would you swap them for a desk lamp?",
    request_date: hoursAgo(200), request_status: "Rejected" }
];

// Transactions this user takes part in (Transactions table).
// my_role says if this user is the "owner" or the "requester".
// owner_confirmed / requester_confirmed copy the database columns.
const myTransactions = [
  { transaction_id: 1, item_name: "Plant Pot", emoji: "🪴", listing_type: "Donation",
    my_role: "owner", other_name: "Sana Malik", other_phone: "0333 7778889", offered_item_name: null,
    owner_confirmed: false, requester_confirmed: false,
    transaction_status: "Pending", created_at: hoursAgo(100), completed_at: null },
  { transaction_id: 2, item_name: "Set of Books", emoji: "📚", listing_type: "Exchange",
    my_role: "requester", other_name: "Hamza Ali", other_phone: "0302 4445556", offered_item_name: "Blue Water Bottle",
    owner_confirmed: true, requester_confirmed: false,
    transaction_status: "Pending", created_at: hoursAgo(60), completed_at: null },
  { transaction_id: 3, item_name: "Mug", emoji: "☕", listing_type: "Donation",
    my_role: "owner", other_name: "Sana Malik", other_phone: "0333 7778889", offered_item_name: null,
    owner_confirmed: true, requester_confirmed: true,
    transaction_status: "Completed", created_at: hoursAgo(300), completed_at: hoursAgo(240) }
];

// Reviews (Reviews table). "direction" says if this user received the
// review from someone else, or gave it. other_role is the other person's
// role in that transaction.
const days = (n) => hoursAgo(n * 24);

const reviews = [
  { review_id: 1, transaction_id: 3, direction: "received", other_name: "Sana Malik", other_role: "Requester",
    item_name: "Mug", emoji: "☕", rating: 5,
    comment: "Such a kind and helpful person! The item was in great condition ♡", review_date: days(2) },
  { review_id: 2, transaction_id: 15, direction: "received", other_name: "Hamza Tariq", other_role: "Requester",
    item_name: "Water Bottle", emoji: "🍶", rating: 5,
    comment: "Great experience! Very polite and responsive. Highly recommended!", review_date: days(8) },
  { review_id: 3, transaction_id: 16, direction: "received", other_name: "Sana Fatima", other_role: "Owner",
    item_name: "Storybooks", emoji: "📚", rating: 4,
    comment: "Item was exactly as described. Thank you!", review_date: days(15) },
  { review_id: 4, transaction_id: 17, direction: "received", other_name: "Bilal Ahmed", other_role: "Requester",
    item_name: "Wall Clock", emoji: "🕰️", rating: 3,
    comment: "Nice person, but the handover was a little late.", review_date: days(40) },
  { review_id: 5, transaction_id: 21, direction: "given", other_name: "Ayesha Khan", other_role: "Owner",
    item_name: "Cozy Scarf", emoji: "🧣", rating: 5,
    comment: "So friendly and the scarf is lovely!", review_date: days(20) },
  { review_id: 6, transaction_id: 22, direction: "given", other_name: "Bilal Ahmed", other_role: "Owner",
    item_name: "Desk Organizer", emoji: "🗂️", rating: 4,
    comment: "Smooth handover, would exchange again.", review_date: days(33) }
];

// ---------------------------------------------------------------
// ADMIN SAMPLE DATA (Users table and Listings table, all users)
// ---------------------------------------------------------------
const allUsers = [
  { user_id: 1, full_name: "Zainab Noor", email: "zainab@example.com", role: "admin", account_status: "Active", joined_at: "2024-01-20" },
  { user_id: 2, full_name: "Ayesha Khan", email: "ayesha@example.com", role: "regular_user", account_status: "Active", joined_at: "2024-03-10" },
  { user_id: 3, full_name: "Hamza Ali", email: "hamza@example.com", role: "regular_user", account_status: "Active", joined_at: "2024-06-02" },
  { user_id: 4, full_name: "Sana Malik", email: "sana@example.com", role: "regular_user", account_status: "Active", joined_at: "2025-01-15" },
  { user_id: 5, full_name: "Bilal Ahmed", email: "bilal@example.com", role: "regular_user", account_status: "Suspended", joined_at: "2024-09-21" },
  { user_id: 6, full_name: "Maryam Iqbal", email: "maryam@example.com", role: "regular_user", account_status: "Active", joined_at: "2025-02-08" },
  { user_id: 7, full_name: "Areeba Khan", email: "areeba@example.com", role: "regular_user", account_status: "Active", joined_at: "2025-04-12" }
];

const allListings = [
  { listing_id: 1, item_name: "Cute Green Backpack", emoji: "🎒", owner_id: 1, owner_name: "Zainab Noor", listing_type: "Donation", listing_status: "Available", created_at: hoursAgo(48) },
  { listing_id: 2, item_name: "Math Textbook", emoji: "📘", owner_id: 1, owner_name: "Zainab Noor", listing_type: "Exchange", listing_status: "Available", created_at: hoursAgo(72) },
  { listing_id: 3, item_name: "Plant Pot", emoji: "🪴", owner_id: 1, owner_name: "Zainab Noor", listing_type: "Donation", listing_status: "Reserved", created_at: hoursAgo(120) },
  { listing_id: 4, item_name: "Mug", emoji: "☕", owner_id: 1, owner_name: "Zainab Noor", listing_type: "Donation", listing_status: "Completed", created_at: hoursAgo(240) },
  { listing_id: 5, item_name: "Desk Lamp", emoji: "💡", owner_id: 1, owner_name: "Zainab Noor", listing_type: "Exchange", listing_status: "Withdrawn", created_at: hoursAgo(360) },
  { listing_id: 6, item_name: "Cozy Knit Sweater", emoji: "🧶", owner_id: 2, owner_name: "Ayesha Khan", listing_type: "Donation", listing_status: "Available", created_at: hoursAgo(30) },
  { listing_id: 7, item_name: "Set of Books", emoji: "📚", owner_id: 3, owner_name: "Hamza Ali", listing_type: "Exchange", listing_status: "Available", created_at: hoursAgo(90) },
  { listing_id: 8, item_name: "Wireless Headphones", emoji: "🎧", owner_id: 5, owner_name: "Bilal Ahmed", listing_type: "Exchange", listing_status: "Available", created_at: hoursAgo(150) },
  { listing_id: 9, item_name: "Teddy Bear", emoji: "🧸", owner_id: 6, owner_name: "Maryam Iqbal", listing_type: "Donation", listing_status: "Reserved", created_at: hoursAgo(200) }
];

// Recent activity, built from the records above.
// "kind" tells the page which sentence to write.
const recentActivity = [
  { kind: "request_received", item_name: "Cute Green Backpack", emoji: "🎒", created_at: hoursAgo(2) },
  { kind: "request_received", item_name: "Math Textbook", emoji: "📘", created_at: hoursAgo(26) },
  { kind: "handover_completed", item_name: "Mug", emoji: "☕", created_at: hoursAgo(50) }
];