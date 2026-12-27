// Transactions page: loads /api/transactions/mine and calls
// confirm_transaction / cancel_transaction workflow endpoints.
const $ = (id) => document.getElementById(id);
const { apiFetch, el, formatDate, getEmoji } = window.ReUseHub;

let currentTab = "progress";
let myTransactions = [];
let transactionToAct = null;
let pendingAction = "confirm";

function iConfirmed(t) {
  return t.my_role === "owner" ? Boolean(t.owner_confirmed) : Boolean(t.requester_confirmed);
}
function otherConfirmed(t) {
  return t.my_role === "owner" ? Boolean(t.requester_confirmed) : Boolean(t.owner_confirmed);
}

const inProgress = () =>
  myTransactions.filter((t) => t.transaction_status === "Pending" || t.transaction_status === "Confirmed");
const completed = () =>
  myTransactions.filter((t) => t.transaction_status === "Completed");
const cancelled = () =>
  myTransactions.filter((t) => t.transaction_status === "Cancelled");

function showTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren();

  const items = [
    { key: "progress", label: "In Progress (" + inProgress().length + ")" },
    { key: "completed", label: "Completed (" + completed().length + ")" },
  ];
  if (cancelled().length > 0) {
    items.push({ key: "cancelled", label: "Cancelled (" + cancelled().length + ")" });
  }

  items.forEach((item) => {
    const button = el("button", "tab", item.label);
    button.type = "button";
    button.setAttribute("aria-pressed", String(item.key === currentTab));
    button.addEventListener("click", () => {
      currentTab = item.key;
      $("note").textContent = "";
      showTabs();
      showTransactions();
    });
    tabs.appendChild(button);
  });
}

function makeCheck(done, doneText, waitingText) {
  return el("li", done ? "done" : "waiting", (done ? "✅ " : "⏳ ") + (done ? doneText : waitingText));
}

function makeCard(t) {
  const card = el("article", "transaction-card");
  card.appendChild(el("div", "transaction-icon", getEmoji("", t.item_name)));

  const main = el("div", "transaction-main");
  main.appendChild(el("h2", "", t.item_name));
  main.appendChild(
    el(
      "p",
      "transaction-meta",
      (t.listing_type === "Donation" ? "🎁 Donation" : "⇄ Exchange") +
        " • " +
        (t.my_role === "owner" ? "Going to " : "From ") +
        t.other_name
    )
  );

  const side = el("div", "transaction-side");
  const status = t.transaction_status || t.status;

  if (status === "Completed") {
    side.appendChild(el("span", "status status-completed", "Completed"));
    main.appendChild(el("p", "transaction-done", "♻️ Completed on " + formatDate(t.completed_at)));

    if (!t.has_reviewed) {
      const review = el("a", "btn btn-green", "⭐ Leave a Review");
      review.href = "reviews.html?transaction=" + encodeURIComponent(t.transaction_id);
      side.appendChild(review);
    } else {
      const reviewed = el("span", "muted", "✓ Reviewed");
      side.appendChild(reviewed);
    }
  } else if (status === "Cancelled") {
    side.appendChild(el("span", "status status-withdrawn", "Cancelled"));
    main.appendChild(el("p", "transaction-meta", "This handover was cancelled."));
  } else {
    side.appendChild(el("span", "status status-progress", status === "Confirmed" ? "Confirmed (1/2)" : "Pending"));

    const checks = el("ul", "checks");
    checks.append(
      makeCheck(iConfirmed(t), "You confirmed the handover", "Waiting for you to confirm"),
      makeCheck(otherConfirmed(t), t.other_name + " confirmed", "Waiting for " + t.other_name)
    );
    main.appendChild(checks);

    if (t.other_phone) {
      main.appendChild(el("p", "transaction-contact", "📞 " + t.other_name + ": " + t.other_phone));
    }

    if (!iConfirmed(t)) {
      const confirmBtn = el("button", "btn btn-green", "Confirm Handover");
      confirmBtn.type = "button";
      confirmBtn.addEventListener("click", () => askAction(t, "confirm"));
      side.appendChild(confirmBtn);
    }

    const cancelBtn = el("button", "btn btn-white", "Cancel");
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => askAction(t, "cancel"));
    side.appendChild(cancelBtn);
  }

  card.append(main, side);
  return card;
}

function showTransactions() {
  const list = $("transaction-list");
  list.replaceChildren();

  const shown =
    currentTab === "progress"
      ? inProgress()
      : currentTab === "completed"
        ? completed()
        : cancelled();

  shown.forEach((t) => list.appendChild(makeCard(t)));

  const empty = $("empty");
  empty.hidden = shown.length > 0;
  empty.textContent =
    currentTab === "progress"
      ? "🌱 No handovers in progress. Accept a request to start one!"
      : currentTab === "completed"
        ? "♻️ Your completed handovers will appear here."
        : "No cancelled handovers.";
}

const dialog = $("confirm-dialog");

function askAction(t, action) {
  transactionToAct = t;
  pendingAction = action;
  if (action === "confirm") {
    dialog.querySelector("h2").textContent = "Confirm the handover?";
    $("confirm-text").textContent =
      "Only confirm if you and " + t.other_name + " have really exchanged “" + t.item_name + "”. You can’t undo this.";
    $("confirm-yes").textContent = "Yes, it happened";
  } else {
    dialog.querySelector("h2").textContent = "Cancel this handover?";
    $("confirm-text").textContent =
      "This transaction and request will be cancelled, and “" + t.item_name + "” will become Available again.";
    $("confirm-yes").textContent = "Yes, cancel";
  }
  dialog.showModal();
}

$("confirm-cancel").addEventListener("click", () => dialog.close());

$("confirm-yes").addEventListener("click", async () => {
  if (!transactionToAct) return;
  try {
    const res = await apiFetch("/transactions/" + transactionToAct.transaction_id + "/" + pendingAction, {
      method: "POST",
    });
    $("note").textContent = res.message || "Updated!";
    dialog.close();
    await loadTransactions();
  } catch (err) {
    $("note").textContent = err.message;
    dialog.close();
  }
});

async function loadTransactions() {
  try {
    const res = await apiFetch("/transactions/mine");
    myTransactions = res.transactions || [];
    showTabs();
    showTransactions();
  } catch (err) {
    if (err.status === 401) {
      window.location.href = "login.html";
      return;
    }
    $("note").textContent = err.message;
  }
}

loadTransactions();
