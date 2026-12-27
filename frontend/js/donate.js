// Donate / Share Item page: connected to /api/categories, /api/uploads/image,
// /api/items, and /api/listings (supports both create and ?edit=<listing_id>).
const { apiFetch, getCurrentUser } = window.ReUseHub;

const form = document.getElementById("share");
const fileInput = document.getElementById("image");
const dropArea = document.getElementById("drop-area");
const preview = document.getElementById("preview");
const message = document.getElementById("message");
const categorySelect = document.getElementById("category");
const conditionSelect = document.getElementById("condition");
const submitBtn = document.getElementById("submit-btn");

let editingListing = null;
let existingImageUrl = null;
let locationInput = null;
let exchangeInput = null;

// Add DB-required location & optional exchange_preferences inputs matching existing styling
function ensureDbFields() {
  const fieldsDiv = form.querySelector(".fields");
  const descLabel = fieldsDiv.querySelector('label[for="description"]');

  const locLabel = document.createElement("label");
  locLabel.setAttribute("for", "location");
  locLabel.textContent = "Pickup Location *";
  locationInput = document.createElement("input");
  locationInput.type = "text";
  locationInput.id = "location";
  locationInput.name = "location";
  locationInput.placeholder = "e.g. Riverside, Maple Heights, DG Khan";
  locationInput.required = true;
  locationInput.maxLength = 120;

  const exLabel = document.createElement("label");
  exLabel.setAttribute("for", "exchange_preferences");
  exLabel.id = "exchange-pref-label";
  exLabel.textContent = "Exchange Preferences *";
  exchangeInput = document.createElement("input");
  exchangeInput.type = "text";
  exchangeInput.id = "exchange_preferences";
  exchangeInput.name = "exchange_preferences";
  exchangeInput.placeholder = "What would you like to swap for?";

  fieldsDiv.insertBefore(locLabel, descLabel);
  fieldsDiv.insertBefore(locationInput, descLabel);
  fieldsDiv.insertBefore(exLabel, descLabel);
  fieldsDiv.insertBefore(exchangeInput, descLabel);

  function toggleExchangeField() {
    const isExchange = form.elements["listing_type"].value === "Exchange";
    exLabel.hidden = !isExchange;
    exchangeInput.hidden = !isExchange;
    exchangeInput.required = isExchange;
    if (!isExchange) exchangeInput.value = "";
  }

  form.querySelectorAll('input[name="listing_type"]').forEach((radio) => {
    radio.addEventListener("change", toggleExchangeField);
  });
  toggleExchangeField();
}

// Add "New" condition option to match database CHECK constraint ('New','Like New','Good','Fair')
function ensureNewConditionOption() {
  const hasNew = Array.from(conditionSelect.options).some((o) => o.value === "New" || o.text === "New");
  if (!hasNew) {
    const opt = document.createElement("option");
    opt.value = "New";
    opt.textContent = "New";
    conditionSelect.insertBefore(opt, conditionSelect.options[1] || null);
  }
}

function showPreview() {
  const file = fileInput.files[0];
  preview.hidden = true;
  message.textContent = "";
  if (!file) return;

  const allowed = ["image/jpeg", "image/png"];
  if (!allowed.includes(file.type) || file.size > 5 * 1024 * 1024) {
    message.textContent = "Please choose a JPG or PNG under 5MB.";
    fileInput.value = "";
    return;
  }

  preview.src = URL.createObjectURL(file);
  preview.hidden = false;
}

fileInput.addEventListener("change", showPreview);

dropArea.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropArea.classList.add("dragging");
});
dropArea.addEventListener("dragleave", () => dropArea.classList.remove("dragging"));
dropArea.addEventListener("drop", (event) => {
  event.preventDefault();
  dropArea.classList.remove("dragging");
  fileInput.files = event.dataTransfer.files;
  showPreview();
});

async function loadCategories() {
  const res = await apiFetch("/categories");
  const categories = res.categories || [];
  categorySelect.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select a category";
  categorySelect.appendChild(placeholder);

  categories.forEach((cat) => {
    const option = document.createElement("option");
    option.value = String(cat.category_id);
    option.textContent = cat.category_name;
    categorySelect.appendChild(option);
  });
}

async function initEditMode() {
  const editId = new URLSearchParams(window.location.search).get("edit");
  if (!editId) return;

  try {
    const res = await apiFetch("/listings/" + encodeURIComponent(editId));
    const listing = res.listing;
    const user = await getCurrentUser();

    if (!user || Number(listing.owner_id) !== Number(user.user_id)) {
      message.textContent = "Please log in as the listing owner to edit this item.";
      form.querySelectorAll("input, select, textarea, button").forEach((el) => (el.disabled = true));
      return;
    }

    if ((listing.listing_status || listing.status) !== "Available") {
      message.textContent = "That listing can't be edited (no longer Available).";
      form.querySelectorAll("input, select, textarea, button").forEach((el) => (el.disabled = true));
      return;
    }

    editingListing = listing;
    existingImageUrl = listing.image_url || null;
    form.scrollIntoView();
    document.getElementById("form-title").textContent = "✏️ Edit Your Item";
    submitBtn.textContent = "Save Changes ♡";
    document.getElementById("item_name").value = listing.item_name || "";
    document.getElementById("description").value = listing.description || "";
    categorySelect.value = String(listing.category_id);
    conditionSelect.value = listing.condition;
    locationInput.value = listing.location || "";
    form.elements["listing_type"].value = listing.listing_type;
    form.querySelectorAll('input[name="listing_type"]').forEach((r) => (r.disabled = true));
    const isExchange = listing.listing_type === "Exchange";
    document.getElementById("exchange-pref-label").hidden = !isExchange;
    exchangeInput.hidden = !isExchange;
    exchangeInput.required = isExchange;
    exchangeInput.value = listing.exchange_preferences || "";

    if (existingImageUrl) {
      preview.src = existingImageUrl;
      preview.hidden = false;
    }
  } catch (err) {
    message.textContent = "Could not load listing: " + err.message;
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  message.textContent = "";

  const user = await getCurrentUser(true);
  if (!user) {
    message.textContent = "Please log in first to share or edit an item.";
    setTimeout(() => {
      window.location.href = "login.html";
    }, 900);
    return;
  }

  submitBtn.disabled = true;
  const origLabel = submitBtn.textContent;
  submitBtn.textContent = "Saving...";

  try {
    let imageUrl = existingImageUrl;
    const file = fileInput.files[0];
    if (file) {
      const fd = new FormData();
      fd.append("image", file);
      const uploadRes = await apiFetch("/uploads/image", { method: "POST", body: fd });
      imageUrl = uploadRes.image_url;
    }

    const itemPayload = {
      item_name: document.getElementById("item_name").value.trim(),
      category_id: Number(categorySelect.value),
      condition: conditionSelect.value,
      description: document.getElementById("description").value.trim(),
      image_url: imageUrl,
    };

    const listingType = form.elements["listing_type"].value;
    const location = locationInput.value.trim();
    const exchangePreferences = listingType === "Exchange" ? exchangeInput.value.trim() : null;

    if (editingListing) {
      await apiFetch("/items/" + editingListing.item_id, {
        method: "PUT",
        body: JSON.stringify(itemPayload),
      });
      await apiFetch("/listings/" + editingListing.listing_id, {
        method: "PATCH",
        body: JSON.stringify({
          location,
          exchange_preferences: exchangePreferences,
        }),
      });
      message.textContent = "Changes saved! Redirecting to My Listings...";
    } else {
      const itemRes = await apiFetch("/items", {
        method: "POST",
        body: JSON.stringify(itemPayload),
      });
      await apiFetch("/listings", {
        method: "POST",
        body: JSON.stringify({
          item_id: itemRes.item.item_id,
          listing_type: listingType,
          location,
          exchange_preferences: exchangePreferences,
        }),
      });
      message.textContent = "Listing published! Redirecting to My Listings...";
    }

    setTimeout(() => {
      window.location.href = "my-listings.html";
    }, 900);
  } catch (err) {
    message.textContent = err.message;
    submitBtn.disabled = false;
    submitBtn.textContent = origLabel;
  }
});

(async function init() {
  ensureDbFields();
  ensureNewConditionOption();
  try {
    await loadCategories();
    const user = await getCurrentUser();
    if (user && user.location && !locationInput.value) {
      locationInput.value = user.location;
    }
    await initEditMode();
  } catch (err) {
    message.textContent = "Could not load form options: " + err.message;
  }
})();
