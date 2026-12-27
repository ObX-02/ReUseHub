// Shows received and sent requests, with Accept / Reject for the owner.
// Uses the sample data from mock-data.js.
const $ = (id) => document.getElementById(id);

let currentTab = "received";
let pending = null; // the request being accepted or rejected, and which one

// Small helper: make an element with a class and some text
function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function timeAgo(isoDate) {
  const hours = Math.floor((Date.now() - new Date(isoDate)) / (60 * 60 * 1000));
  if (hours < 1) return "Just now";
  if (hours < 24) return hours + "h ago";
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day ago" : days + " days ago";
}

// ---------- Tabs ----------
function showTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren();

  const items = [
    { key: "received", label: "Received (" + receivedRequests.length + ")" },
    { key: "sent", label: "Sent (" + sentRequests.length + ")" }
  ];

  items.forEach((item) => {
    const button = make("button", "tab", item.label);
    button.type = "button";
    button.setAttribute("aria-pressed", item.key === currentTab);
    button.addEventListener("click", () => {
      currentTab = item.key;
      $("note").textContent = "";
      showTabs();
      showRequests();
    });
    tabs.appendChild(button);
  });
}

// ---------- One request card ----------
function makeCard(request, kind) {
  const received = kind === "received";
  const card = make("article", "request-card");

  card.appendChild(make("div", "request-icon", request.emoji));

  // Middle: who, what, message
  const main = make("div", "request-main");
  main.appendChild(make("h2", "", received
    ? request.requester_name + " wants “" + request.item_name + "”"
    : "Your request for “" + request.item_name + "”"));
  main.appendChild(make("p", "request-meta",
    (request.listing_type === "Donation" ? "🎁 Donation" : "⇄ Exchange") +
    (received ? "" : " • Owner: " + request.owner_name) +
    " • " + timeAgo(request.request_date)));

  if (request.offered_item_name) {
    main.appendChild(make("p", "request-offer",
      (received ? "Offers: " : "You offered: ") + request.offered_item_name));
  }
  if (request.message) {
    main.appendChild(make("p", "request-message", "“" + request.message + "”"));
  }

  // Contact details are only shown once the request is accepted
  if (request.request_status === "Accepted") {
    const phone = received ? request.requester_phone : request.owner_phone;
    main.appendChild(make("p", "request-contact",
      "📞 Arrange the handover: " + phone));
  } else if (request.request_status === "Pending" && !received) {
    main.appendChild(make("p", "request-wait", "⏳ Waiting for the owner to reply."));
  } else if (request.request_status === "Rejected" && !received) {
    main.appendChild(make("p", "request-wait", "Not this time. Keep exploring! 🌿"));
  }

  // Right: status + buttons
  const side = make("div", "request-side");
  side.appendChild(make("span", "status status-" + request.request_status.toLowerCase(), request.request_status));

  if (received && request.request_status === "Pending") {
    const buttons = make("div", "request-buttons");

    const accept = make("button", "btn btn-green", "Accept");
    accept.type = "button";
    accept.addEventListener("click", () => askToAnswer(request, "accept"));

    const reject = make("button", "btn btn-white", "Reject");
    reject.type = "button";
    reject.addEventListener("click", () => askToAnswer(request, "reject"));

    buttons.append(accept, reject);
    side.appendChild(buttons);
  } else if (request.request_status === "Accepted") {
    const link = make("a", "btn btn-white", "View Transaction");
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
  empty.textContent = currentTab === "received"
    ? "🌱 No one has requested your items yet."
    : "🌱 You haven’t sent any requests yet. Explore items to find something lovely!";
}

// ---------- Accept / reject ----------
const dialog = $("answer-dialog");

function askToAnswer(request, action) {
  pending = { request, action };

  if (action === "accept") {
    $("answer-title").textContent = "Accept this request?";
    $("answer-text").textContent =
      "A transaction will be created for “" + request.item_name + "”, and you and " +
      request.requester_name + " can arrange the handover.";
  } else {
    $("answer-title").textContent = "Reject this request?";
    $("answer-text").textContent =
      request.requester_name + " will be told that the request was not accepted.";
  }
  dialog.showModal();
}

$("answer-cancel").addEventListener("click", () => dialog.close());

$("answer-confirm").addEventListener("click", () => {
  const { request, action } = pending;

  // Temporary: later we will send this to Flask with fetch()
  // e.g. POST /api/requests/<id>/accept   or   /reject
  request.request_status = action === "accept" ? "Accepted" : "Rejected";
  $("note").textContent = action === "accept"
    ? "Request accepted! 🎉 (Demo only, not saved yet.)"
    : "Request rejected. (Demo only, not saved yet.)";

  dialog.close();
  showRequests();
});

// ---------- Start ----------
showTabs();
showRequests();