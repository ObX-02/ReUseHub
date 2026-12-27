// My Listings page: loads GET /api/listings/mine and supports Remove / Re-publish via PATCH /api/listings/<id>.
const $ = (id) => document.getElementById(id);
const { apiFetch, el, getEmoji, isSafeImageUrl, timeAgo } = window.ReUseHub;

const filters = ["All", "Available", "Reserved", "Completed", "Removed"];
let currentFilter = "All";
let myListings = [];
let listingToUpdate = null;
let targetStatus = "Removed";

function showTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren();

  filters.forEach((name) => {
    const count =
      name === "All"
        ? myListings.length
        : myListings.filter((l) => (l.listing_status || l.status) === name).length;

    const button = el("button", "tab", name + " (" + count + ")");
    button.type = "button";
    button.setAttribute("aria-pressed", String(name === currentFilter));
    button.addEventListener("click", () => {
      currentFilter = name;
      showTabs();
      showListings();
    });
    tabs.appendChild(button);
  });
}

function makeCard(listing) {
  const status = listing.listing_status || listing.status || "Available";
  const statusClass = status === "Removed" ? "withdrawn" : status.toLowerCase();

  const card = el("article", "listing-card");
  const image = el("div", "listing-image", getEmoji(listing.category_name, listing.item_name));

  if (listing.image_url && isSafeImageUrl(listing.image_url)) {
    const photo = document.createElement("img");
    photo.src = listing.image_url;
    photo.alt = "";
    photo.onerror = () => photo.remove();
    image.appendChild(photo);
  }
  image.appendChild(el("span", "status status-" + statusClass, status));

  const body = el("div", "listing-body");
  body.appendChild(el("h2", "", listing.item_name));
  body.appendChild(el("p", "listing-meta", listing.category_name + " • " + listing.condition));
  body.appendChild(
    el("span", "type-tag", (listing.listing_type === "Donation" ? "🎁 " : "⇄ ") + listing.listing_type)
  );
  body.appendChild(el("p", "listing-meta", "Posted " + timeAgo(listing.listed_at)));

  if (status === "Available") {
    const actions = el("div", "listing-actions");

    const view = el("a", "btn btn-white", "View");
    view.href = "item-details.html?id=" + encodeURIComponent(listing.listing_id);

    const edit = el("a", "btn btn-white", "Edit");
    edit.href = "donate.html?edit=" + encodeURIComponent(listing.listing_id);

    const removeBtn = el("button", "btn btn-green", "Remove");
    removeBtn.type = "button";
    removeBtn.addEventListener("click", () => askToChangeStatus(listing, "Removed"));

    actions.append(view, edit, removeBtn);
    body.appendChild(actions);
  } else if (status === "Reserved") {
    body.appendChild(el("p", "listing-note", "🤝 A handover is in progress."));
  } else if (status === "Completed") {
    body.appendChild(el("p", "listing-note", "♻️ Found a new home!"));
  } else {
    const actions = el("div", "listing-actions");
    const restoreBtn = el("button", "btn btn-white", "Re-publish");
    restoreBtn.type = "button";
    restoreBtn.addEventListener("click", () => askToChangeStatus(listing, "Available"));
    actions.appendChild(restoreBtn);
    body.appendChild(actions);
  }

  card.append(image, body);
  return card;
}

function showListings() {
  const grid = $("listing-grid");
  grid.replaceChildren();

  const visible =
    currentFilter === "All"
      ? myListings
      : myListings.filter((l) => (l.listing_status || l.status) === currentFilter);

  visible.forEach((listing) => grid.appendChild(makeCard(listing)));
  $("empty").hidden = visible.length > 0;
}

const dialog = $("withdraw-dialog");

function askToChangeStatus(listing, newStatus) {
  listingToUpdate = listing;
  targetStatus = newStatus;
  if (newStatus === "Removed") {
    dialog.querySelector("h2").textContent = "Remove this listing?";
    $("withdraw-text").textContent =
      "“" +
      listing.item_name +
      "” will disappear from Explore and any pending requests will be rejected.";
    $("withdraw-confirm").textContent = "Yes, remove";
  } else {
    dialog.querySelector("h2").textContent = "Re-publish this listing?";
    $("withdraw-text").textContent =
      "“" + listing.item_name + "” will appear in Explore again for requests.";
    $("withdraw-confirm").textContent = "Yes, re-publish";
  }
  dialog.showModal();
}

$("withdraw-cancel").addEventListener("click", () => dialog.close());

$("withdraw-confirm").addEventListener("click", async () => {
  if (!listingToUpdate) return;
  try {
    await apiFetch("/listings/" + listingToUpdate.listing_id, {
      method: "PATCH",
      body: JSON.stringify({ status: targetStatus }),
    });
    $("note").textContent =
      targetStatus === "Removed"
        ? "“" + listingToUpdate.item_name + "” was removed."
        : "“" + listingToUpdate.item_name + "” is Available again!";
    dialog.close();
    await loadListings();
  } catch (err) {
    $("note").textContent = err.message;
    dialog.close();
  }
});

async function loadListings() {
  try {
    const res = await apiFetch("/listings/mine");
    myListings = res.listings || [];
    showTabs();
    showListings();
  } catch (err) {
    if (err.status === 401) {
      window.location.href = "login.html";
      return;
    }
    $("note").textContent = err.message;
  }
}

loadListings();
