// Admin Dashboard page: verifies admin role from the server (/api/admin/*)
// and supports listing moderation, user status management, and summary stats.
const $ = (id) => document.getElementById(id);
const { apiFetch, el, formatDate, getEmoji } = window.ReUseHub;

let allListings = [];
let allUsers = [];
let summary = null;
let currentAdminId = null;

function cell(label, content) {
  const td = el("td");
  td.dataset.label = label;
  if (typeof content === "string") td.textContent = content;
  else td.appendChild(content);
  return td;
}

function showNumbers() {
  if (!summary) return;
  const total = Number(summary.total_listings) || 0;
  const donations = Number(summary.total_donations) || 0;
  const exchanges = Number(summary.total_exchanges) || 0;

  $("total-users").textContent = summary.total_users ?? 0;
  $("total-listings").textContent = total;
  $("total-donations").textContent = donations;
  $("total-exchanges").textContent = exchanges;

  const split = $("split");
  split.replaceChildren();
  const dPct = total ? (donations / total) * 100 : 0;
  const ePct = total ? (exchanges / total) * 100 : 0;
  const donationBar = el("span", "donation");
  const exchangeBar = el("span", "exchange");
  donationBar.style.width = dPct + "%";
  exchangeBar.style.width = ePct + "%";
  split.append(donationBar, exchangeBar);

  $("split-legend").textContent =
    "🟢 Donations " + Math.round(dPct) + "%   •   🔵 Exchanges " + Math.round(ePct) + "%";

  const chips = $("status-chips");
  chips.replaceChildren();
  [
    ["Available", summary.available_listings || 0, "status-available"],
    ["Reserved", summary.reserved_listings || 0, "status-reserved"],
    ["Completed", summary.completed_listings || 0, "status-completed"],
    ["Removed", summary.removed_listings || 0, "status-withdrawn"],
  ].forEach(([label, count, cls]) => {
    chips.appendChild(el("span", cls, label + ": " + count));
  });
}

function showListings() {
  const text = $("listing-search").value.trim().toLowerCase();
  const statusFilter = $("listing-status").value;
  const mappedFilter = statusFilter === "Withdrawn" ? "Removed" : statusFilter;
  const body = $("listing-rows");
  body.replaceChildren();

  const shown = allListings.filter((l) => {
    const s = l.listing_status || l.status;
    return (
      (mappedFilter === "" || s === mappedFilter) &&
      ((l.item_name || "") + " " + (l.owner_name || "")).toLowerCase().includes(text)
    );
  });

  shown.forEach((listing) => {
    const status = listing.listing_status || listing.status;
    const statusClass = status === "Removed" ? "withdrawn" : status.toLowerCase();
    const row = el("tr");

    const item = el("div", "item-cell");
    item.append(el("span", "", getEmoji(listing.category_name, listing.item_name)), document.createTextNode(listing.item_name));

    const badge = el("span", "status status-" + statusClass, status);

    const canRemove = status === "Available";
    const canRestore = status === "Removed";
    const action = el(
      "button",
      canRestore ? "btn btn-white btn-small" : "btn btn-green btn-small",
      canRestore ? "Restore" : "Remove"
    );
    action.type = "button";
    action.disabled = !(canRemove || canRestore);
    action.addEventListener("click", () =>
      askToConfirm({
        title: canRestore ? "Restore this listing?" : "Remove this listing?",
        text: canRestore
          ? "“" + listing.item_name + "” will appear in Explore again."
          : "“" + listing.item_name + "” (by " + listing.owner_name + ") will disappear from Explore.",
        run: async () => {
          await apiFetch("/admin/listings/" + listing.listing_id, {
            method: "PATCH",
            body: JSON.stringify({ status: canRestore ? "Available" : "Removed" }),
          });
          return "“" + listing.item_name + "” was " + (canRestore ? "restored." : "removed.");
        },
      })
    );

    row.append(
      cell("Item", item),
      cell("Owner", listing.owner_name),
      cell("Type", (listing.listing_type === "Donation" ? "🎁 " : "⇄ ") + listing.listing_type),
      cell("Status", badge),
      cell("Posted", formatDate(listing.listed_at)),
      cell("Action", action)
    );
    body.appendChild(row);
  });

  $("listing-empty").hidden = shown.length > 0;
}

function showUsers() {
  const text = $("user-search").value.trim().toLowerCase();
  const body = $("user-rows");
  body.replaceChildren();

  const shown = allUsers.filter((u) =>
    ((u.full_name || "") + " " + (u.email || "")).toLowerCase().includes(text)
  );

  shown.forEach((user) => {
    const row = el("tr");
    const isSuspended = user.account_status === "suspended";
    const statusClass =
      user.account_status === "active"
        ? "status-active"
        : user.account_status === "suspended"
          ? "status-suspended"
          : "status-withdrawn";

    const role = el(
      "span",
      user.role === "admin" ? "status role-admin" : "muted",
      user.role === "admin" ? "Admin" : "Member"
    );
    const statusBadge = el("span", "status " + statusClass, user.account_status);

    const action = el(
      "button",
      "btn btn-white btn-small",
      isSuspended ? "Reactivate" : "Suspend"
    );
    action.type = "button";
    action.disabled = user.role === "admin" || user.user_id === currentAdminId;
    action.addEventListener("click", () =>
      askToConfirm({
        title: isSuspended ? "Reactivate this account?" : "Suspend this account?",
        text: isSuspended
          ? user.full_name + " will be able to log in again."
          : user.full_name + " will not be able to log in until reactivated.",
        run: async () => {
          const nextStatus = isSuspended ? "active" : "suspended";
          await apiFetch("/admin/users/" + user.user_id + "/status", {
            method: "PATCH",
            body: JSON.stringify({ account_status: nextStatus }),
          });
          return user.full_name + (isSuspended ? " was reactivated." : " was suspended.");
        },
      })
    );

    row.append(
      cell("Name", user.full_name),
      cell("Email", user.email),
      cell("Role", role),
      cell("Listings", String(user.listing_count ?? 0)),
      cell("Joined", formatDate(user.joined_at)),
      cell("Status", statusBadge),
      cell("Action", action)
    );
    body.appendChild(row);
  });

  $("user-empty").hidden = shown.length > 0;
}

const dialog = $("admin-dialog");
let pendingAction = null;

function askToConfirm(action) {
  pendingAction = action;
  $("dialog-title").textContent = action.title;
  $("dialog-text").textContent = action.text;
  dialog.showModal();
}

$("dialog-cancel").addEventListener("click", () => dialog.close());
$("dialog-confirm").addEventListener("click", async () => {
  if (!pendingAction) return;
  try {
    const message = await pendingAction.run();
    $("note").textContent = message;
    dialog.close();
    await loadAdminData();
  } catch (err) {
    $("note").textContent = err.message;
    dialog.close();
  }
});

$("listing-search").addEventListener("input", showListings);
$("listing-status").addEventListener("change", showListings);
$("user-search").addEventListener("input", showUsers);

async function loadAdminData() {
  const [sumRes, listRes, userRes] = await Promise.all([
    apiFetch("/admin/summary"),
    apiFetch("/admin/listings"),
    apiFetch("/admin/users"),
  ]);
  summary = sumRes.summary;
  allListings = listRes.listings || [];
  allUsers = userRes.users || [];
  showNumbers();
  showListings();
  showUsers();
}

(async function initAdmin() {
  // Update "Withdrawn" filter label to match DB status "Removed"
  const removedOpt = Array.from($("listing-status").options).find((o) => o.value === "Withdrawn" || o.text === "Withdrawn");
  if (removedOpt) {
    removedOpt.value = "Removed";
    removedOpt.textContent = "Removed";
  }

  try {
    const me = await apiFetch("/users/me");
    if (!me.user || me.user.role !== "admin") {
      $("denied").hidden = false;
      $("admin-content").hidden = true;
      return;
    }
    currentAdminId = me.user.user_id;
    $("denied").hidden = true;
    $("admin-content").hidden = false;
    await loadAdminData();
  } catch {
    $("denied").hidden = false;
    $("admin-content").hidden = true;
  }
})();
