// Reviews page: loads /api/reviews/mine and submits reviews via POST /api/transactions/<id>/reviews.
const $ = (id) => document.getElementById(id);
const { apiFetch, el, getEmoji, timeAgo } = window.ReUseHub;

let currentTab = "all";
let reviews = [];
let pendingTransactions = [];
let summary = {};

function stars(count) {
  const n = Math.max(0, Math.min(5, Math.round(Number(count) || 0)));
  return "★".repeat(n) + "☆".repeat(5 - n);
}

const received = () => reviews.filter((r) => r.direction === "received");
const given = () => reviews.filter((r) => r.direction === "given");

function showNumbers() {
  const avg = summary.average_rating;
  $("avg-rating").textContent = avg !== null && avg !== undefined ? Number(avg).toFixed(1) : "–";
  $("avg-stars").textContent = avg ? stars(Math.round(avg)) : "";
  $("total-reviews").textContent = summary.total_reviews ?? reviews.length;
  $("positive").textContent =
    summary.positive_feedback !== null && summary.positive_feedback !== undefined
      ? summary.positive_feedback + "%"
      : "–";
}

function showTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren();

  [
    { key: "all", label: "All Reviews (" + reviews.length + ")" },
    { key: "received", label: "Received (" + received().length + ")" },
    { key: "given", label: "Given (" + given().length + ")" },
  ].forEach((item) => {
    const button = el("button", "tab", item.label);
    button.type = "button";
    button.setAttribute("aria-pressed", String(item.key === currentTab));
    button.addEventListener("click", () => {
      currentTab = item.key;
      showTabs();
      showReviews();
    });
    tabs.appendChild(button);
  });
}

function makeCard(review) {
  const card = el("article", "review-card");
  card.appendChild(el("div", "avatar", (review.other_name || "U").charAt(0).toUpperCase()));

  const main = el("div", "review-main");
  const top = el("div", "review-top");
  top.append(
    el("h2", "", review.other_name),
    el("span", "role-tag", review.other_role),
    el("span", "direction-tag", review.direction === "received" ? "Received" : "Given by you")
  );

  const time = el("p", "review-time", timeAgo(review.review_date || review.created_at));
  const rating = el("p", "stars", stars(review.rating));
  rating.setAttribute("aria-label", review.rating + " out of 5 stars");

  main.append(top, time, rating);
  if (review.comment) main.appendChild(el("p", "review-comment", review.comment));

  const item = el("div", "review-item");
  item.append(el("span", "", getEmoji("", review.item_name)), document.createTextNode(review.item_name));

  card.append(main, item);
  return card;
}

function showReviews() {
  const list = $("review-list");
  list.replaceChildren();

  const shown = currentTab === "all" ? reviews : currentTab === "received" ? received() : given();

  [...shown]
    .sort((a, b) => new Date(b.review_date || b.created_at) - new Date(a.review_date || a.created_at))
    .forEach((review) => list.appendChild(makeCard(review)));

  $("empty").hidden = shown.length > 0;
}

function showForm() {
  $("write-panel").hidden = pendingTransactions.length === 0;
  const select = $("review-transaction");
  select.replaceChildren();
  pendingTransactions.forEach((t) => {
    const option = el("option", "", t.item_name + " (with " + t.other_name + ")");
    option.value = String(t.transaction_id);
    select.appendChild(option);
  });

  const wanted = new URLSearchParams(window.location.search).get("transaction");
  if (wanted && pendingTransactions.some((t) => String(t.transaction_id) === wanted)) {
    select.value = wanted;
    $("write-panel").scrollIntoView();
  }
}

$("review-form").addEventListener("submit", async (event) => {
  event.preventDefault();

  const chosen = document.querySelector("input[name='rating']:checked");
  if (!chosen) {
    $("rating-error").textContent = "Please choose a rating from 1 to 5 stars.";
    return;
  }
  $("rating-error").textContent = "";

  const txnId = $("review-transaction").value;
  try {
    await apiFetch("/transactions/" + encodeURIComponent(txnId) + "/reviews", {
      method: "POST",
      body: JSON.stringify({
        rating: Number(chosen.value),
        comment: $("review-comment").value.trim(),
      }),
    });
    $("review-form").reset();
    $("note").textContent = "Thank you! Your review was posted. 💚";
    await loadReviews();
  } catch (err) {
    $("rating-error").textContent = err.message;
  }
});

async function loadReviews() {
  try {
    const res = await apiFetch("/reviews/mine");
    reviews = res.reviews || [];
    pendingTransactions = res.pending_transactions || [];
    summary = res.summary || {};
    showNumbers();
    showForm();
    showTabs();
    showReviews();
  } catch (err) {
    if (err.status === 401) {
      window.location.href = "login.html";
      return;
    }
    $("note").textContent = err.message;
  }
}

loadReviews();
