// Find the elements we need
const form = document.getElementById("share");
const fileInput = document.getElementById("image");
const dropArea = document.getElementById("drop-area");
const preview = document.getElementById("preview");
const message = document.getElementById("message");

// Check the chosen file, then show a preview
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

// Drag and drop
dropArea.addEventListener("dragover", (event) => {
  event.preventDefault(); // allow dropping
  dropArea.classList.add("dragging");
});

dropArea.addEventListener("dragleave", () => dropArea.classList.remove("dragging"));

dropArea.addEventListener("drop", (event) => {
  event.preventDefault(); // stop the browser opening the file
  dropArea.classList.remove("dragging");
  fileInput.files = event.dataTransfer.files;
  showPreview();
});

// EDIT MODE: donate.html?edit=3 fills the form with listing 3's details.
// Later Flask will return this from GET /api/items/<id> instead of mock-data.js.
const editId = new URLSearchParams(window.location.search).get("edit");
let editing = false;

if (editId) {
  const listing = myListings.find((l) => l.listing_id === Number(editId));

  if (listing && listing.listing_status === "Available") {
    editing = true;
    form.scrollIntoView(); // jump past the hero straight to the form
    document.getElementById("form-title").textContent = "✏️ Edit Your Item";
    document.getElementById("submit-btn").textContent = "Save Changes ♡";
    document.getElementById("item_name").value = listing.item_name;
    document.getElementById("description").value = listing.description || "";
    document.getElementById("condition").value = listing.condition;
    form.elements["listing_type"].value = listing.listing_type;

    // The select uses short names ("Bags") but the data says "Bags & Backpacks",
    // so pick the option whose text the category name starts with.
    const categorySelect = document.getElementById("category");
    for (const option of categorySelect.options) {
      if (option.value && listing.category_name.startsWith(option.value)) {
        categorySelect.value = option.value;
      }
    }
  } else {
    message.textContent = "That listing can't be edited (not found or no longer Available).";
    form.querySelectorAll("input, select, textarea, button").forEach((el) => (el.disabled = true));
  }
}

// Temporary: later we will send this to Flask with fetch()
// (new item: POST /api/items, edit: PUT /api/items/<id>)
form.addEventListener("submit", (event) => {
  event.preventDefault();
  message.textContent = editing
    ? "Changes saved! (Demo only, the backend is not connected.)"
    : "The form works! (Not saved yet, the backend is not connected.)";
});