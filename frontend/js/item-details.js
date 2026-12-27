// Item Details page: loads listing from GET /api/listings/<id>
// and sends real requests via POST /api/listings/<id>/requests.
const $ = (id) => document.getElementById(id);
const { apiFetch, getCurrentUser, getEmoji, timeAgo, isSafeImageUrl } = window.ReUseHub;

function showItem(item, viewer) {
  document.title = item.item_name + " | ReUseHub";

  $("item-name").textContent = item.item_name;
  $("item-description").textContent = item.description || "No description provided.";
  $("item-category").textContent = item.category_name;
  $("item-condition").textContent = item.condition;
  $("item-posted").textContent = timeAgo(item.listed_at) + (item.location ? " • " + item.location : "");
  $("box-condition").textContent = item.condition;
  $("box-category").textContent = item.category_name;
  $("box-type").textContent = item.listing_type;

  const isDonation = item.listing_type === "Donation";
  $("type-badge").textContent = (isDonation ? "🎁 " : "⇄ ") + item.listing_type;

  $("item-emoji").textContent = getEmoji(item.category_name, item.item_name);
  if (item.image_url && isSafeImageUrl(item.image_url)) {
    $("item-photo").src = item.image_url;
    $("item-photo").onerror = () => $("item-photo").remove();
  } else {
    $("item-photo").remove();
  }

  const owner = item.owner || { full_name: item.owner_name || "Member" };
  $("owner-name").textContent = owner.full_name;
  $("owner-avatar").textContent = (owner.full_name || "M").charAt(0).toUpperCase();
  $("owner-since").textContent = owner.joined_at
    ? "Member since " + new Date(owner.joined_at).getFullYear()
    : "ReUseHub Member";
  $("owner-items").textContent = owner.items_listed ?? "—";
  $("owner-feedback").textContent =
    owner.positive_feedback !== null && owner.positive_feedback !== undefined
      ? owner.positive_feedback + "%"
      : "New";

  const status = item.listing_status || item.status;
  if (status !== "Available") {
    $("request-btn").disabled = true;
    $("status-note").textContent = "This item is " + status.toLowerCase() + " right now.";
    return;
  }

  if (viewer && Number(viewer.user_id) === Number(item.owner_id)) {
    $("request-btn").disabled = true;
    $("status-note").textContent = "This is your own listing.";
    return;
  }

  if (!viewer) {
    $("request-btn").textContent = "👤 Log in to Request Item";
  }
}

function setUpRequest(item, viewer) {
  const dialog = $("request-dialog");
  const isExchange = item.listing_type === "Exchange";

  $("dialog-item").textContent =
    item.item_name +
    " (" +
    item.listing_type +
    ")" +
    (isExchange && item.exchange_preferences
      ? " — Looking for: " + item.exchange_preferences
      : "");

  // In the database schema, exchange notes are shared in request_message; hide mock dropdown
  $("exchange-box").hidden = true;

  $("request-btn").addEventListener("click", () => {
    if (!viewer) {
      window.location.href = "login.html";
      return;
    }
    $("request-error").textContent = "";
    dialog.showModal();
  });

  $("cancel-btn").addEventListener("click", () => dialog.close());

  $("request-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const messageText = $("request-message").value.trim();

    if (isExchange && !messageText) {
      $("request-error").textContent = "Please tell the owner what you can offer in exchange.";
      return;
    }

    try {
      await apiFetch("/listings/" + item.listing_id + "/requests", {
        method: "POST",
        body: JSON.stringify({ request_message: messageText }),
      });
      dialog.close();
      $("request-btn").disabled = true;
      $("status-note").textContent = "💌 Request sent! Track it in My Requests.";
    } catch (err) {
      $("request-error").textContent = err.message;
    }
  });
}

(async function init() {
  const id = Number(new URLSearchParams(window.location.search).get("id"));
  if (!id) {
    $("item-view").hidden = true;
    $("not-found").hidden = false;
    return;
  }

  try {
    const [res, viewer] = await Promise.all([
      apiFetch("/listings/" + id),
      getCurrentUser(),
    ]);
    const item = res.listing;
    showItem(item, viewer);
    setUpRequest(item, viewer);
  } catch {
    $("item-view").hidden = true;
    $("not-found").hidden = false;
  }
})();
