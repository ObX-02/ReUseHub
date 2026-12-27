// Fills in the dashboard using the sample data from mock-data.js
const $ = (id) => document.getElementById(id);

// ---------- Welcome + account details ----------
$("user-first-name").textContent = currentUser.full_name.split(" ")[0];
$("account-name").textContent = currentUser.full_name;
$("account-email").textContent = currentUser.email;
$("account-phone").textContent = currentUser.phone;
$("account-since").textContent = new Date(currentUser.joined_at).getFullYear();

// ---------- Numbers (counted from the records, not typed in) ----------
// With a real database these would be COUNT queries.
const activeListings = myListings.filter(
  (l) => l.listing_status === "Available" || l.listing_status === "Reserved"
);
const pendingRequests = receivedRequests.filter((r) => r.request_status === "Pending");
const activeTransactions = myTransactions.filter((t) => t.transaction_status !== "Completed");
const completedTransactions = myTransactions.filter((t) => t.transaction_status === "Completed");

$("stat-listings").textContent = activeListings.length;
$("stat-requests").textContent = pendingRequests.length;
$("stat-active").textContent = activeTransactions.length;
$("stat-completed").textContent = completedTransactions.length;

// ---------- Recent activity ----------
const sentences = {
  request_received: (name) => "Your item “" + name + "” was requested",
  request_accepted: (name) => "Your request for “" + name + "” was accepted",
  handover_completed: (name) => "The handover of “" + name + "” was completed"
};

function timeAgo(isoDate) {
  const hours = Math.floor((Date.now() - new Date(isoDate)) / (60 * 60 * 1000));
  if (hours < 1) return "Just now";
  if (hours < 24) return hours + "h ago";
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day ago" : days + " days ago";
}

const list = $("activity-list");

recentActivity.forEach((entry) => {
  const li = document.createElement("li");

  const icon = document.createElement("span");
  icon.className = "activity-icon";
  icon.textContent = entry.emoji;

  const text = document.createElement("p");
  text.textContent = sentences[entry.kind](entry.item_name);

  const time = document.createElement("time");
  time.textContent = timeAgo(entry.created_at);

  li.append(icon, text, time);
  list.appendChild(li);
});

// Cute empty state when there is no activity yet
$("no-activity").hidden = recentActivity.length > 0;