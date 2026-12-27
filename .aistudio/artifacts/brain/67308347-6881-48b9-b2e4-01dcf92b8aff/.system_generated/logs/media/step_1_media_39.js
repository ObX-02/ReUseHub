// Shows reviews, the rating numbers, and a form to write a review.
// Uses the sample data from mock-data.js.
const $ = (id) => document.getElementById(id);

let currentTab = "all";

// Small helper: make an element with a class and some text
function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

// 4 -> "★★★★☆"
function stars(count) {
  return "★".repeat(count) + "☆".repeat(5 - count);
}

function timeAgo(isoDate) {
  const days = Math.floor((Date.now() - new Date(isoDate)) / (24 * 60 * 60 * 1000));
  if (days < 1) return "Today";
  if (days < 7) return days === 1 ? "1 day ago" : days + " days ago";
  if (days < 30) return Math.floor(days / 7) === 1 ? "1 week ago" : Math.floor(days / 7) + " weeks ago";
  return Math.floor(days / 30) === 1 ? "1 month ago" : Math.floor(days / 30) + " months ago";
}

const received = () => reviews.filter((r) => r.direction === "received");
const given = () => reviews.filter((r) => r.direction === "given");

// ---------- Numbers (worked out from the reviews I received) ----------
function showNumbers() {
  const mine = received();
  const total = mine.reduce((sum, r) => sum + r.rating, 0);
  const average = mine.length ? total / mine.length : 0;
  const positive = mine.filter((r) => r.rating >= 4).length;

  $("avg-rating").textContent = mine.length ? average.toFixed(1) : "–";
  $("avg-stars").textContent = stars(Math.round(average));
  $("total-reviews").textContent = reviews.length;
  $("positive").textContent = mine.length ? Math.round((positive / mine.length) * 100) + "%" : "–";
}

// ---------- Tabs ----------
function showTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren();

  const items = [
    { key: "all", label: "All Reviews (" + reviews.length + ")" },
    { key: "received", label: "Received (" + received().length + ")" },
    { key: "given", label: "Given (" + given().length + ")" }
  ];

  items.forEach((item) => {
    const button = make("button", "tab", item.label);
    button.type = "button";
    button.setAttribute("aria-pressed", item.key === currentTab);
    button.addEventListener("click", () => {
      currentTab = item.key;
      showTabs();
      showReviews();
    });
    tabs.appendChild(button);
  });
}

// ---------- One review card ----------
function makeCard(review) {
  const card = make("article", "review-card");
  card.appendChild(make("div", "avatar", review.other_name.charAt(0)));

  const main = make("div", "review-main");

  const top = make("div", "review-top");
  top.append(
    make("h2", "", review.other_name),
    make("span", "role-tag", review.other_role),
    make("span", "direction-tag", review.direction === "received" ? "Received" : "Given by you")
  );

  const time = make("p", "review-time", timeAgo(review.review_date));

  const rating = make("p", "stars", stars(review.rating));
  rating.setAttribute("aria-label", review.rating + " out of 5 stars");

  main.append(top, time, rating);
  if (review.comment) main.appendChild(make("p", "review-comment", review.comment));

  const item = make("div", "review-item");
  item.append(make("span", "", review.emoji), document.createTextNode(review.item_name));

  card.append(main, item);
  return card;
}

function showReviews() {
  const list = $("review-list");
  list.replaceChildren();

  const shown = currentTab === "all" ? reviews
    : currentTab === "received" ? received() : given();

  // Newest first
  [...shown]
    .sort((a, b) => new Date(b.review_date) - new Date(a.review_date))
    .forEach((review) => list.appendChild(makeCard(review)));

  $("empty").hidden = shown.length > 0;
}

// ---------- Write a review ----------
// Only COMPLETED transactions that I have not reviewed yet.
function waitingForReview() {
  return myTransactions.filter(
    (t) => t.transaction_status === "Completed" &&
           !reviews.some((r) => r.direction === "given" && r.transaction_id === t.transaction_id)
  );
}

function showForm() {
  const waiting = waitingForReview();
  $("write-panel").hidden = waiting.length === 0;

  const select = $("review-transaction");
  select.replaceChildren();
  waiting.forEach((t) => {
    const option = make("option", "", t.item_name + " (with " + t.other_name + ")");
    option.value = t.transaction_id;
    select.appendChild(option);
  });

  // Coming from the Transactions page: reviews.html?transaction=3
  const wanted = new URLSearchParams(window.location.search).get("transaction");
  if (wanted && waiting.some((t) => String(t.transaction_id) === wanted)) {
    select.value = wanted;
    $("write-panel").scrollIntoView();
  }
}

$("review-form").addEventListener("submit", (event) => {
  event.preventDefault();

  const chosen = document.querySelector("input[name='rating']:checked");
  if (!chosen) {
    $("rating-error").textContent = "Please choose a rating from 1 to 5 stars.";
    return;
  }
  $("rating-error").textContent = "";

  const transaction = myTransactions.find((t) => String(t.transaction_id) === $("review-transaction").value);

  // Temporary: later we will send this to Flask with fetch()
  // POST /api/reviews  { transaction_id, rating, comment }
  // Flask checks that the transaction is completed and that I took part in it.
  reviews.push({
    review_id: Date.now(),
    transaction_id: transaction.transaction_id,
    direction: "given",
    other_name: transaction.other_name,
    other_role: transaction.my_role === "owner" ? "Requester" : "Owner",
    item_name: transaction.item_name,
    emoji: transaction.emoji,
    rating: Number(chosen.value),
    comment: $("review-comment").value.trim(),
    review_date: new Date().toISOString()
  });

  $("review-form").reset();
  $("note").textContent = "Thank you! Your review was posted. 💚 (Demo only, not saved yet.)";
  showAll();
});

// ---------- Start ----------
function showAll() {
  showNumbers();
  showForm();
  showTabs();
  showReviews();
}
showAll();