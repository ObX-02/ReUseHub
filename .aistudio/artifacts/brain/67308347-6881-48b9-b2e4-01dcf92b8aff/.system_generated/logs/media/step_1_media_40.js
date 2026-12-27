// Shows the user's transactions and lets them confirm a handover.
// A transaction is Completed only when BOTH people have confirmed.
// Uses the sample data from mock-data.js.
const $ = (id) => document.getElementById(id);

let currentTab = "progress";
let transactionToConfirm = null;

// Small helper: make an element with a class and some text
function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function formatDate(isoDate) {
  return new Date(isoDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// Which confirmation belongs to me, and which to the other person?
function iConfirmed(t) {
  return t.my_role === "owner" ? t.owner_confirmed : t.requester_confirmed;
}
function otherConfirmed(t) {
  return t.my_role === "owner" ? t.requester_confirmed : t.owner_confirmed;
}

const inProgress = () => myTransactions.filter((t) => t.transaction_status !== "Completed");
const completed = () => myTransactions.filter((t) => t.transaction_status === "Completed");

// ---------- Tabs ----------
function showTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren();

  const items = [
    { key: "progress", label: "In Progress (" + inProgress().length + ")" },
    { key: "completed", label: "Completed (" + completed().length + ")" }
  ];

  items.forEach((item) => {
    const button = make("button", "tab", item.label);
    button.type = "button";
    button.setAttribute("aria-pressed", item.key === currentTab);
    button.addEventListener("click", () => {
      currentTab = item.key;
      $("note").textContent = "";
      showTabs();
      showTransactions();
    });
    tabs.appendChild(button);
  });
}

// One line of the checklist, like "✅ You confirmed"
function makeCheck(done, doneText, waitingText) {
  const li = make("li", done ? "done" : "waiting", (done ? "✅ " : "⏳ ") + (done ? doneText : waitingText));
  return li;
}

// ---------- One card ----------
function makeCard(t) {
  const card = make("article", "transaction-card");
  card.appendChild(make("div", "transaction-icon", t.emoji));

  const main = make("div", "transaction-main");
  main.appendChild(make("h2", "", t.item_name));
  main.appendChild(make("p", "transaction-meta",
    (t.listing_type === "Donation" ? "🎁 Donation" : "⇄ Exchange") +
    " • " + (t.my_role === "owner" ? "Going to " : "From ") + t.other_name));

  if (t.offered_item_name) {
    main.appendChild(make("p", "transaction-offer",
      (t.my_role === "owner" ? "You receive: " : "You give: ") + t.offered_item_name));
  }

  const side = make("div", "transaction-side");

  if (t.transaction_status === "Completed") {
    side.appendChild(make("span", "status status-completed", "Completed"));
    main.appendChild(make("p", "transaction-done", "♻️ Completed on " + formatDate(t.completed_at)));

    const review = make("a", "btn btn-green", "⭐ Leave a Review");
    review.href = "reviews.html?transaction=" + t.transaction_id;
    side.appendChild(review);
  } else {
    side.appendChild(make("span", "status status-progress", "In Progress"));

    // The two confirmations
    const checks = make("ul", "checks");
    checks.append(
      makeCheck(iConfirmed(t), "You confirmed the handover", "Waiting for you to confirm"),
      makeCheck(otherConfirmed(t), t.other_name + " confirmed", "Waiting for " + t.other_name)
    );
    main.appendChild(checks);

    main.appendChild(make("p", "transaction-contact", "📞 " + t.other_name + ": " + t.other_phone));

    // Only show the button if I have not confirmed yet
    if (!iConfirmed(t)) {
      const button = make("button", "btn btn-green", "Confirm Handover");
      button.type = "button";
      button.addEventListener("click", () => askToConfirm(t));
      side.appendChild(button);
    }
  }

  card.append(main, side);
  return card;
}

function showTransactions() {
  const list = $("transaction-list");
  list.replaceChildren();

  const shown = currentTab === "progress" ? inProgress() : completed();
  shown.forEach((t) => list.appendChild(makeCard(t)));

  const empty = $("empty");
  empty.hidden = shown.length > 0;
  empty.textContent = currentTab === "progress"
    ? "🌱 No handovers in progress. Accept a request to start one!"
    : "♻️ Your completed handovers will appear here.";
}

// ---------- Confirm handover ----------
const dialog = $("confirm-dialog");

function askToConfirm(t) {
  transactionToConfirm = t;
  $("confirm-text").textContent =
    "Only confirm if you and " + t.other_name + " have really exchanged “" + t.item_name + "”. You can’t undo this.";
  dialog.showModal();
}

$("confirm-cancel").addEventListener("click", () => dialog.close());

$("confirm-yes").addEventListener("click", () => {
  const t = transactionToConfirm;

  // Temporary: later we will send this to Flask with fetch()
  // e.g. POST /api/transactions/<id>/confirm
  // Flask decides if both people have confirmed and completes it.
  if (t.my_role === "owner") t.owner_confirmed = true;
  else t.requester_confirmed = true;

  if (t.owner_confirmed && t.requester_confirmed) {
    t.transaction_status = "Completed";
    t.completed_at = new Date().toISOString();
    $("note").textContent = "Both of you confirmed, so it’s complete! 🎉 You can now leave a review. (Demo only)";
  } else {
    $("note").textContent = "Thank you! Now we wait for " + t.other_name + " to confirm too. (Demo only)";
  }

  dialog.close();
  showTabs();
  showTransactions();
});

// ---------- Start ----------
showTabs();
showTransactions();