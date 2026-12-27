// Shows the user's listings, with filters and a withdraw button.
// Uses the sample data from mock-data.js.
const $ = (id) => document.getElementById(id);

const filters = ["All", "Available", "Reserved", "Completed", "Withdrawn"];
let currentFilter = "All";
let listingToWithdraw = null;

// Small helper: make an element with a class and some text
function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function timeAgo(isoDate) {
  const days = Math.floor((Date.now() - new Date(isoDate)) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "Posted today";
  return days === 1 ? "Posted 1 day ago" : "Posted " + days + " days ago";
}

// ---------- Filter buttons ----------
function showTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren();

  filters.forEach((name) => {
    const count = name === "All"
      ? myListings.length
      : myListings.filter((l) => l.listing_status === name).length;

    const button = make("button", "tab", name + " (" + count + ")");
    button.type = "button";
    button.setAttribute("aria-pressed", name === currentFilter);
    button.addEventListener("click", () => {
      currentFilter = name;
      showTabs();
      showListings();
    });
    tabs.appendChild(button);
  });
}

// ---------- One card ----------
function makeCard(listing) {
  const card = make("article", "listing-card");

  // Picture (emoji shows if the photo is missing)
  const image = make("div", "listing-image", listing.emoji);
  const photo = document.createElement("img");
  photo.src = "../images/item-images/" + listing.image;
  photo.alt = "";
  photo.onerror = () => photo.remove();
  image.appendChild(photo);
  image.appendChild(make("span", "status status-" + listing.listing_status.toLowerCase(), listing.listing_status));

  const body = make("div", "listing-body");
  body.appendChild(make("h2", "", listing.item_name));
  body.appendChild(make("p", "listing-meta", listing.category_name + " • " + listing.condition));
  body.appendChild(make("span", "type-tag", (listing.listing_type === "Donation" ? "🎁 " : "⇄ ") + listing.listing_type));
  body.appendChild(make("p", "listing-meta", timeAgo(listing.created_at)));

  // Buttons depend on the status
  if (listing.listing_status === "Available") {
    const actions = make("div", "listing-actions");

    const view = make("a", "btn btn-white", "View");
    view.href = "item-details.html?id=" + listing.item_id;

    const edit = make("a", "btn btn-white", "Edit");
    edit.href = "donate.html?edit=" + listing.listing_id;

    const withdraw = make("button", "btn btn-green", "Withdraw");
    withdraw.type = "button";
    withdraw.addEventListener("click", () => askToWithdraw(listing));

    actions.append(view, edit, withdraw);
    body.appendChild(actions);
  } else if (listing.listing_status === "Reserved") {
    body.appendChild(make("p", "listing-note", "🤝 A handover is in progress."));
  } else if (listing.listing_status === "Completed") {
    body.appendChild(make("p", "listing-note", "♻️ Found a new home!"));
  } else {
    body.appendChild(make("p", "listing-note", "This listing is no longer visible."));
  }

  card.append(image, body);
  return card;
}

function showListings() {
  const grid = $("listing-grid");
  grid.replaceChildren();

  const visible = currentFilter === "All"
    ? myListings
    : myListings.filter((l) => l.listing_status === currentFilter);

  visible.forEach((listing) => grid.appendChild(makeCard(listing)));
  $("empty").hidden = visible.length > 0;
}

// ---------- Withdraw ----------
const dialog = $("withdraw-dialog");

function askToWithdraw(listing) {
  listingToWithdraw = listing;
  $("withdraw-text").textContent =
    "“" + listing.item_name + "” will disappear from Explore and nobody will be able to request it.";
  dialog.showModal();
}

$("withdraw-cancel").addEventListener("click", () => dialog.close());

$("withdraw-confirm").addEventListener("click", () => {
  // Temporary: later we will send this to Flask with fetch()
  // e.g. PATCH /api/listings/<id>  { listing_status: "Withdrawn" }
  listingToWithdraw.listing_status = "Withdrawn";
  $("note").textContent = "“" + listingToWithdraw.item_name + "” was withdrawn. (Demo only, not saved yet.)";
  dialog.close();
  showTabs();
  showListings();
});

// ---------- Start ----------
showTabs();
showListings();