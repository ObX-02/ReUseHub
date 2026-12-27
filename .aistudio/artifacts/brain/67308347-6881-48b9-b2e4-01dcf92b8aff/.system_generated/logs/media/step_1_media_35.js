// ---------------------------------------------------------------
// TEMPORARY SAMPLE DATA (mock). Later this comes from Flask.
// The shape copies what the database will give us:
// Items + Categories + Listings + the owner from Users.
// ---------------------------------------------------------------
function daysAgo(n) {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
}

const sampleItems = [
  { item_id: 1, item_name: "Cozy Knit Sweater", emoji: "🧶", image: "sweater.jpg",
    description: "A soft cream sweater, worn only a few times. Size medium and very warm for winter.",
    condition: "Good", category_name: "Clothes", listing_type: "Donation",
    listing_status: "Available", created_at: daysAgo(1),
    owner: { full_name: "Ayesha Khan", joined_at: "2024-03-10", items_listed: 5, positive_feedback: 100 } },
  { item_id: 2, item_name: "Set of Books", emoji: "📚", image: "books.jpg",
    description: "Five novels in lovely condition. Looking to swap them for something to read next.",
    condition: "Like New", category_name: "Books", listing_type: "Exchange",
    listing_status: "Available", created_at: daysAgo(3),
    owner: { full_name: "Hamza Ali", joined_at: "2024-06-02", items_listed: 8, positive_feedback: 95 } },
  { item_id: 3, item_name: "Cute Plant Pot", emoji: "🪴", image: "plant.jpg",
    description: "A healthy green plant in a ceramic pot. It would brighten up any desk or windowsill.",
    condition: "Good", category_name: "Home & Living", listing_type: "Donation",
    listing_status: "Available", created_at: daysAgo(2),
    owner: { full_name: "Sana Malik", joined_at: "2025-01-15", items_listed: 3, positive_feedback: 100 } },
  { item_id: 4, item_name: "Wireless Headphones", emoji: "🎧", image: "headphones.jpg",
    description: "Pink wireless headphones with a charging cable. Battery still lasts a full day.",
    condition: "Like New", category_name: "Electronics", listing_type: "Exchange",
    listing_status: "Available", created_at: daysAgo(4),
    owner: { full_name: "Bilal Ahmed", joined_at: "2024-09-21", items_listed: 6, positive_feedback: 92 } },
  { item_id: 5, item_name: "Cute Green Backpack", emoji: "🎒", image: "backpack.jpg",
    description: "This backpack was barely used and is in excellent condition. Perfect for school, college, or everyday use!",
    condition: "Like New", category_name: "Bags & Backpacks", listing_type: "Donation",
    listing_status: "Available", created_at: daysAgo(2),
    owner: { full_name: "Zainab Noor", joined_at: "2024-01-20", items_listed: 12, positive_feedback: 98 } },
  { item_id: 6, item_name: "Teddy Bear", emoji: "🧸", image: "teddy.jpg",
    description: "A fluffy teddy bear with a green bow. Clean, soft and ready for cuddles.",
    condition: "Good", category_name: "Toys", listing_type: "Donation",
    listing_status: "Reserved", created_at: daysAgo(6),
    owner: { full_name: "Maryam Iqbal", joined_at: "2025-02-08", items_listed: 2, positive_feedback: 100 } }
];

// The logged-in user's own items, for exchange requests (mock)
const myItems = ["Blue Water Bottle", "Math Textbook", "Desk Lamp"];

// Get one item by id.
// Later: return fetch(`/api/items/${id}`).then(r => r.json());
function getItem(id) {
  return sampleItems.find((item) => item.item_id === id);
}

// ---------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------
const $ = (id) => document.getElementById(id);

function timeAgo(isoDate) {
  const days = Math.floor((Date.now() - new Date(isoDate)) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "Today";
  return days === 1 ? "1 day ago" : days + " days ago";
}

// ---------------------------------------------------------------
// Show the item on the page
// ---------------------------------------------------------------
function showItem(item) {
  document.title = item.item_name + " | ReUseHub";

  // textContent is safe: it never runs HTML typed by users
  $("item-name").textContent = item.item_name;
  $("item-description").textContent = item.description;
  $("item-category").textContent = item.category_name;
  $("item-condition").textContent = item.condition;
  $("item-posted").textContent = timeAgo(item.created_at);
  $("box-condition").textContent = item.condition;
  $("box-category").textContent = item.category_name;
  $("box-type").textContent = item.listing_type;

  const isDonation = item.listing_type === "Donation";
  $("type-badge").textContent = (isDonation ? "🎁 " : "⇄ ") + item.listing_type;

  // Photo, with an emoji if the picture is missing
  $("item-emoji").textContent = item.emoji;
  $("item-photo").src = "../images/item-images/" + item.image;
  $("item-photo").onerror = () => $("item-photo").remove();

  // Owner (never show their phone or email here)
  const owner = item.owner;
  $("owner-name").textContent = owner.full_name;
  $("owner-avatar").textContent = owner.full_name.charAt(0);
  $("owner-since").textContent = "Member since " + new Date(owner.joined_at).getFullYear();
  $("owner-items").textContent = owner.items_listed;
  $("owner-feedback").textContent = owner.positive_feedback + "%";

  // Only Available listings can be requested
  if (item.listing_status !== "Available") {
    $("request-btn").disabled = true;
    $("status-note").textContent = "This item is " + item.listing_status.toLowerCase() + " right now.";
  }
}

// ---------------------------------------------------------------
// Request pop-up
// ---------------------------------------------------------------
function setUpRequest(item) {
  const dialog = $("request-dialog");
  const isExchange = item.listing_type === "Exchange";

  $("dialog-item").textContent = item.item_name + " (" + item.listing_type + ")";
  $("exchange-box").hidden = !isExchange;

  // Fill the "your items" list for exchange requests
  myItems.forEach((name) => {
    const option = document.createElement("option");
    option.textContent = name;
    $("offered-item").appendChild(option);
  });

  $("request-btn").addEventListener("click", () => {
    $("request-error").textContent = "";
    dialog.showModal();
  });

  $("cancel-btn").addEventListener("click", () => dialog.close());

  $("request-form").addEventListener("submit", (event) => {
    event.preventDefault();

    // Client-side validation
    if (isExchange && $("offered-item").value === "") {
      $("request-error").textContent = "Please choose an item to offer.";
      return;
    }

    // Temporary: later we will send this to Flask with fetch()
    // POST /api/requests  { listing, offered item, message }
    dialog.close();
    $("request-btn").disabled = true;
    $("status-note").textContent = "💌 Request sent! (demo only, not saved yet)";
  });
}

// ---------------------------------------------------------------
// Start: read ?id=5 from the web address
// ---------------------------------------------------------------
const id = Number(new URLSearchParams(window.location.search).get("id"));
const item = getItem(id);

if (item) {
  showItem(item);
  setUpRequest(item);
} else {
  $("item-view").hidden = true;
  $("not-found").hidden = false;
}