// Admin page: numbers, listing moderation and user management.
// Uses the sample data from mock-data.js.
// NOTE: hiding this page is only for friendliness. Flask must ALSO check
// that the logged-in user is an admin on every admin request.
const $ = (id) => document.getElementById(id);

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

// A table cell with a label (the label is used on phones)
function cell(label, content) {
  const td = make("td");
  td.dataset.label = label;
  if (typeof content === "string") td.textContent = content;
  else td.appendChild(content);
  return td;
}

// ---------- Only admins may see this page ----------
const isAdmin = currentUser.role === "admin";
$("denied").hidden = isAdmin;
$("admin-content").hidden = !isAdmin;

if (isAdmin) {
  // ---------- Numbers ----------
  function showNumbers() {
    const donations = allListings.filter((l) => l.listing_type === "Donation").length;
    const exchanges = allListings.length - donations;

    $("total-users").textContent = allUsers.length;
    $("total-listings").textContent = allListings.length;
    $("total-donations").textContent = donations;
    $("total-exchanges").textContent = exchanges;

    // Split bar
    const split = $("split");
    split.replaceChildren();
    const donationBar = make("span", "donation");
    const exchangeBar = make("span", "exchange");
    donationBar.style.width = (donations / allListings.length) * 100 + "%";
    exchangeBar.style.width = (exchanges / allListings.length) * 100 + "%";
    split.append(donationBar, exchangeBar);

    $("split-legend").textContent =
      "🟢 Donations " + Math.round((donations / allListings.length) * 100) + "%   •   " +
      "🔵 Exchanges " + Math.round((exchanges / allListings.length) * 100) + "%";

    // How many listings in each status
    const chips = $("status-chips");
    chips.replaceChildren();
    ["Available", "Reserved", "Completed", "Withdrawn"].forEach((status) => {
      const count = allListings.filter((l) => l.listing_status === status).length;
      chips.appendChild(make("span", "status-" + status.toLowerCase(), status + ": " + count));
    });
  }

  // ---------- Listings ----------
  function showListings() {
    const text = $("listing-search").value.trim().toLowerCase();
    const status = $("listing-status").value;
    const body = $("listing-rows");
    body.replaceChildren();

    const shown = allListings.filter((l) =>
      (status === "" || l.listing_status === status) &&
      (l.item_name + " " + l.owner_name).toLowerCase().includes(text)
    );

    shown.forEach((listing) => {
      const row = make("tr");

      const item = make("div", "item-cell");
      item.append(make("span", "", listing.emoji), document.createTextNode(listing.item_name));

      const status = make("span", "status status-" + listing.listing_status.toLowerCase(), listing.listing_status);

      // Moderators can only withdraw listings that are still Available
      const action = make("button", "btn btn-green btn-small", "Withdraw");
      action.type = "button";
      action.disabled = listing.listing_status !== "Available";
      action.addEventListener("click", () => askToConfirm({
        title: "Withdraw this listing?",
        text: "“" + listing.item_name + "” (by " + listing.owner_name + ") will disappear from Explore.",
        run: () => {
          // Temporary: later this calls Flask, e.g. PATCH /api/admin/listings/<id>
          listing.listing_status = "Withdrawn";
          return "“" + listing.item_name + "” was withdrawn.";
        }
      }));

      row.append(
        cell("Item", item),
        cell("Owner", listing.owner_name),
        cell("Type", (listing.listing_type === "Donation" ? "🎁 " : "⇄ ") + listing.listing_type),
        cell("Status", status),
        cell("Posted", formatDate(listing.created_at)),
        cell("Action", action)
      );
      body.appendChild(row);
    });

    $("listing-empty").hidden = shown.length > 0;
  }

  // ---------- Users ----------
  function showUsers() {
    const text = $("user-search").value.trim().toLowerCase();
    const body = $("user-rows");
    body.replaceChildren();

    const shown = allUsers.filter((u) => (u.full_name + " " + u.email).toLowerCase().includes(text));

    shown.forEach((user) => {
      const row = make("tr");
      const listingCount = allListings.filter((l) => l.owner_id === user.user_id).length;
      const suspended = user.account_status === "Suspended";

      const role = make("span", user.role === "admin" ? "status role-admin" : "muted",
        user.role === "admin" ? "Admin" : "Member");
      const status = make("span", "status status-" + user.account_status.toLowerCase(), user.account_status);

      // Admins cannot be suspended from here
      const action = make("button", "btn btn-white btn-small", suspended ? "Reactivate" : "Suspend");
      action.type = "button";
      action.disabled = user.role === "admin";
      action.addEventListener("click", () => askToConfirm({
        title: suspended ? "Reactivate this account?" : "Suspend this account?",
        text: suspended
          ? user.full_name + " will be able to log in again."
          : user.full_name + " will not be able to log in until you reactivate the account.",
        run: () => {
          // Temporary: later this calls Flask, e.g. PATCH /api/admin/users/<id>
          user.account_status = suspended ? "Active" : "Suspended";
          return user.full_name + (suspended ? " was reactivated." : " was suspended.");
        }
      }));

      row.append(
        cell("Name", user.full_name),
        cell("Email", user.email),
        cell("Role", role),
        cell("Listings", String(listingCount)),
        cell("Joined", formatDate(user.joined_at)),
        cell("Status", status),
        cell("Action", action)
      );
      body.appendChild(row);
    });

    $("user-empty").hidden = shown.length > 0;
  }

  // ---------- Confirm pop-up ----------
  const dialog = $("admin-dialog");
  let pendingAction = null;

  function askToConfirm(action) {
    pendingAction = action;
    $("dialog-title").textContent = action.title;
    $("dialog-text").textContent = action.text;
    dialog.showModal();
  }

  $("dialog-cancel").addEventListener("click", () => dialog.close());

  $("dialog-confirm").addEventListener("click", () => {
    const message = pendingAction.run();
    $("note").textContent = message + " (Demo only, not saved yet.)";
    dialog.close();
    showAll();
  });

  // ---------- Start ----------
  $("listing-search").addEventListener("input", showListings);
  $("listing-status").addEventListener("change", showListings);
  $("user-search").addEventListener("input", showUsers);

  function showAll() {
    showNumbers();
    showListings();
    showUsers();
  }
  showAll();
}