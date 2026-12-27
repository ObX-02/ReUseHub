// My Requests page: loads incoming and sent requests and calls
// accept, reject, and cancel workflow endpoints.
const $ = (id) => document.getElementById(id);
const { apiFetch, el, getEmoji, timeAgo } = window.ReUseHub;

let currentTab = "received";
let receivedRequests = [];
let sentRequests = [];
let pending = null;

function showTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren();

  [
    { key: "received", label: "Received (" + receivedRequests.length + ")" },
    { key: "sent", label: "Sent (" + sentRequests.length + ")" },
  ].forEach((item) => {
    const button = el("button", "tab", item.label);
    button.type = "button";
    button.setAttribute("aria-pressed", String(item.key === currentTab));
    button.addEventListener("click", () => {
      currentTab = item.key;
      $("note").textContent = "";
      showTabs();
      showRequests();
    });
    tabs.appendChild(button);
  });
}

function makeCard(request, kind) {
  const received = kind === "received";
  const status = request.request_status || request.status || "Pending";
  const card = el("article", "request-card");

  card.appendChild(el("div", "request-icon", getEmoji("", request.item_name)));

  const main = el("div", "request-main");
  main.appendChild(
    el(
      "h2",
      "",
      received
        ? request.requester_name + " wants “" + request.item_name + "”"
        : "Your request for “" + request.item_name + "”"
    )
  );
  main.appendChild(
    el(
      "p",
      "request-meta",
      (request.listing_type === "Donation" ? "🎁 Donation" : "⇄ Exchange") +
        (received ? "" : " • Owner: " + request.owner_name) +
        " • " +
        timeAgo(request.requested_at)
    )
  );

  if (request.exchange_preferences) {
    main.appendChild(el("p", "request-offer", "Exchange note: " + request.exchange_preferences));
  }
  if (request.request_message) {
    main.appendChild(el("p", "request-message", "“" + request.request_message + "”"));
  }

  if (status === "Accepted") {
    const phone = received ? request.requester_phone : request.owner_phone;
    main.appendChild(
      el("p", "request-contact", "📞 Arrange the handover: " + (phone || "See Transactions page"))
    );
  } else if (status === "Pending" && !received) {
    main.appendChild(el("p", "request-wait", "⏳ Waiting for the owner to reply."));
  } else if (status === "Rejected" && !received) {
    main.appendChild(el("p", "request-wait", "Not this time. Keep exploring! 🌿"));
  } else if (status === "Cancelled") {
    main.appendChild(el("p", "request-wait", "This request was cancelled."));
  }

  const side = el("div", "request-side");
  const statusClass = status === "Cancelled" ? "rejected" : status.toLowerCase();
  side.appendChild(el("span", "status status-" + statusClass, status));

  if (received && status === "Pending") {
    const buttons = el("div", "request-buttons");
    const accept = el("button", "btn btn-green", "Accept");
    accept.type = "button";
    accept.addEventListener("click", () => askToAnswer(request, "accept"));

    const reject = el("button", "btn btn-white", "Reject");
    reject.type = "button";
    reject.addEventListener("click", () => askToAnswer(request, "reject"));

    buttons.append(accept, reject);
    side.appendChild(buttons);
  } else if (!received && status === "Pending") {
    const cancel = el("button", "btn btn-white", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", () => askToAnswer(request, "cancel"));
    side.appendChild(cancel);
  } else if (status === "Accepted") {
    const link = el("a", "btn btn-white", "View Transaction");
    link.href = "transactions.html";
    side.appendChild(link);
  }

  card.append(main, side);
  return card;
}

function showRequests() {
  const list = $("request-list");
  list.replaceChildren();

  const requests = currentTab === "received" ? receivedRequests : sentRequests;
  requests.forEach((request) => list.appendChild(makeCard(request, currentTab)));

  const empty = $("empty");
  empty.hidden = requests.length > 0;
  empty.textContent =
    currentTab === "received"
      ? "🌱 No one has requested your items yet."
      : "🌱 You haven’t sent any requests yet. Explore items to find something lovely!";
}

const dialog = $("answer-dialog");

function askToAnswer(request, action) {
  pending = { request, action };

  if (action === "accept") {
    $("answer-title").textContent = "Accept this request?";
    $("answer-text").textContent =
      "A transaction will be created for “" +
      request.item_name +
      "”, other pending requests will be rejected, and you can arrange the handover with " +
      request.requester_name +
      ".";
  } else if (action === "reject") {
    $("answer-title").textContent = "Reject this request?";
    $("answer-text").textContent =
      request.requester_name + " will be told that the request was not accepted.";
  } else {
    $("answer-title").textContent = "Cancel your request?";
    $("answer-text").textContent =
      "Your pending request for “" + request.item_name + "” will be cancelled.";
  }
  dialog.showModal();
}

$("answer-cancel").addEventListener("click", () => dialog.close());

$("answer-confirm").addEventListener("click", async () => {
  if (!pending) return;
  const { request, action } = pending;

  try {
    await apiFetch("/requests/" + request.request_id + "/" + action, { method: "POST" });
    $("note").textContent =
      action === "accept"
        ? "Request accepted! 🎉 Check Transactions to confirm the handover."
        : action === "reject"
          ? "Request rejected."
          : "Request cancelled.";
    dialog.close();
    await loadRequests();
  } catch (err) {
    $("note").textContent = err.message;
    dialog.close();
  }
});

async function loadRequests() {
  try {
    const [incRes, mineRes] = await Promise.all([
      apiFetch("/requests/incoming"),
      apiFetch("/requests/mine"),
    ]);
    receivedRequests = incRes.requests || [];
    sentRequests = mineRes.requests || [];
    showTabs();
    showRequests();
  } catch (err) {
    if (err.status === 401) {
      window.location.href = "login.html";
      return;
    }
    $("note").textContent = err.message;
  }
}

loadRequests();
