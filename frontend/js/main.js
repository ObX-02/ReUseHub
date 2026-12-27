// ReUseHub — Shared Frontend Integration Module (main.js)
// Connects the frontend pages to the backend API (/api/*)
// using HttpOnly session cookies, safe DOM rendering, and zero mock data.

(function () {
  "use strict";

  const API_BASE = "/api";

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function isSafeImageUrl(url) {
    if (!url || typeof url !== "string") return false;
    const trimmed = url.trim();
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
    try {
      const parsed = new URL(trimmed, window.location.origin);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }

  function getEmoji(categoryName, itemName) {
    const cat = String(categoryName || "").toLowerCase();
    const name = String(itemName || "").toLowerCase();
    if (name.includes("sweater") || name.includes("jacket") || cat.includes("cloth")) return "🧶";
    if (name.includes("book") || name.includes("novel") || name.includes("algorithm") || cat.includes("book")) return "📚";
    if (name.includes("lamp") || name.includes("pot") || name.includes("cook") || name.includes("mug") || cat.includes("household") || cat.includes("home")) return "🪴";
    if (name.includes("speaker") || name.includes("charger") || name.includes("headphone") || cat.includes("electronic")) return "🎧";
    if (name.includes("backpack") || name.includes("bag") || cat.includes("bag")) return "🎒";
    if (name.includes("helmet") || name.includes("yoga") || cat.includes("sport")) return "⚽";
    if (name.includes("calculator") || name.includes("note") || cat.includes("stationery")) return "📘";
    if (name.includes("shelf") || name.includes("chair") || cat.includes("furniture")) return "🪑";
    if (name.includes("teddy") || name.includes("game") || cat.includes("toy")) return "🧸";
    return "♻️";
  }

  function formatDate(isoDate) {
    if (!isoDate) return "—";
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  function timeAgo(isoDate) {
    if (!isoDate) return "Recently";
    const diffMs = Date.now() - new Date(isoDate).getTime();
    const hours = Math.floor(diffMs / (60 * 60 * 1000));
    if (hours < 1) return "Just now";
    if (hours < 24) return hours + "h ago";
    const days = Math.floor(hours / 24);
    if (days === 1) return "1 day ago";
    if (days < 7) return days + " days ago";
    if (days < 30) {
      const weeks = Math.floor(days / 7);
      return weeks === 1 ? "1 week ago" : weeks + " weeks ago";
    }
    const months = Math.floor(days / 30);
    return months === 1 ? "1 month ago" : months + " months ago";
  }

  function isInPagesDir() {
    return window.location.pathname.includes("/pages/");
  }

  function pageHref(pageName) {
    if (pageName === "index.html") {
      return isInPagesDir() ? "../index.html" : "index.html";
    }
    return isInPagesDir() ? pageName : "pages/" + pageName;
  }

  async function apiFetch(endpoint, options) {
    const opts = Object.assign({ method: "GET", credentials: "include" }, options || {});
    const headers = Object.assign({ "X-Requested-With": "ReUseHub" }, opts.headers || {});
    if (opts.body && !(opts.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    opts.headers = headers;

    const response = await fetch(API_BASE + endpoint, opts);
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = { success: false, message: "Unexpected server response." };
    }

    if (!response.ok || (data && data.success === false)) {
      const err = new Error((data && data.message) || "Request failed (" + response.status + ")");
      err.status = response.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  let cachedUserPromise = null;
  function getCurrentUser(forceRefresh) {
    if (!cachedUserPromise || forceRefresh) {
      cachedUserPromise = apiFetch("/users/me")
        .then((res) => res.user)
        .catch(() => null);
    }
    return cachedUserPromise;
  }

  async function logout() {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      // Ignore network errors while logging out
    }
    cachedUserPromise = null;
    window.location.href = pageHref("login.html");
  }

  async function updateNavbarAuth() {
    const loginPills = document.querySelectorAll('.navbar a.pill[href*="login.html"]');
    if (!loginPills.length) return;
    const user = await getCurrentUser();
    if (!user) return;
    const firstName = String(user.full_name || "Account").split(" ")[0];
    const target = user.role === "admin" ? "admin.html" : "dashboard.html";
    loginPills.forEach((pill) => {
      pill.href = pageHref(target);
      pill.textContent = (user.role === "admin" ? "🛡️ " : "👤 ") + firstName;
    });
  }

  function wireLogoutLinks() {
    document.querySelectorAll('.dash-menu a[href*="login.html"]').forEach((link) => {
      if (link.textContent.toLowerCase().includes("log out")) {
        link.addEventListener("click", (event) => {
          event.preventDefault();
          logout();
        });
      }
    });
  }

  function buildListingCard(item, options) {
    const showButton = Boolean(options && options.showButton);
    const card = el("article", "card");

    const imgWrap = el("div", "card-image");
    imgWrap.appendChild(el("span", "placeholder", getEmoji(item.category_name, item.item_name)));

    if (item.image_url && isSafeImageUrl(item.image_url)) {
      const img = document.createElement("img");
      img.src = item.image_url;
      img.alt = item.item_name || "";
      img.addEventListener("error", () => img.remove());
      imgWrap.appendChild(img);
    }

    imgWrap.appendChild(el("span", "badge", item.listing_status || item.status || "Available"));

    const body = el("div", "card-body");
    body.appendChild(el("h3", "", item.item_name));

    if (showButton) {
      body.appendChild(el("p", "", item.category_name + " • " + item.listing_type + " • " + item.location));
      body.appendChild(el("span", "tag " + (item.listing_type === "Exchange" ? "exchange" : "donate"), item.condition));
      const link = el("a", "btn btn-green", "View Details →");
      link.href = pageHref("item-details.html") + "?id=" + encodeURIComponent(item.listing_id);
      body.appendChild(link);
    } else {
      body.appendChild(el("p", "", item.category_name + " • " + item.condition));
      const tagClass = item.listing_type === "Exchange" ? "tag exchange" : "tag donate";
      const tagText = item.listing_type === "Exchange" ? "⇄ Exchange" : "🍃 Donate";
      body.appendChild(el("span", tagClass, tagText));
      card.style.cursor = "pointer";
      card.addEventListener("click", () => {
        window.location.href = pageHref("item-details.html") + "?id=" + encodeURIComponent(item.listing_id);
      });
    }

    card.append(imgWrap, body);
    return card;
  }

  // ---------- Home page (index.html) ----------
  async function initHomePage() {
    const hero = document.querySelector(".hero");
    if (!hero) return;

    const searchForm = document.getElementById("search");
    if (searchForm) {
      searchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const input = searchForm.querySelector('input[name="q"]');
        const q = input ? input.value.trim() : "";
        window.location.href = pageHref("explore.html") + (q ? "?q=" + encodeURIComponent(q) : "");
      });
    }

    document.querySelectorAll(".categories a.category").forEach((link) => {
      const clone = link.cloneNode(true);
      const icon = clone.querySelector(".category-icon");
      if (icon) icon.remove();
      const label = clone.textContent.trim();
      if (label && label !== "More") {
        link.href = pageHref("explore.html") + "?category=" + encodeURIComponent(label);
      }
    });

    const cardsWrap = document.querySelector(".content .cards");
    if (!cardsWrap) return;

    try {
      const res = await apiFetch("/listings?limit=4");
      if (Array.isArray(res.listings) && res.listings.length > 0) {
        cardsWrap.replaceChildren();
        res.listings.forEach((item) => {
          cardsWrap.appendChild(buildListingCard(item, { showButton: false }));
        });
      }
    } catch {
      // Keep page rendered gracefully if API is unreachable
    }
  }

  // ---------- Explore page (pages/explore.html) ----------
  async function initExplorePage() {
    const exploreMain = document.querySelector("main.explore");
    if (!exploreMain) return;

    const cardsWrap = exploreMain.querySelector(".results .cards");
    const searchForm = exploreMain.querySelector("form.search");
    const searchInput = searchForm ? searchForm.querySelector('input[type="search"]') : null;
    const catList = exploreMain.querySelector(".cat-list");
    const conditionList = exploreMain.querySelector(".condition-list");
    const toolbar = exploreMain.querySelector(".toolbar");
    const sortSelect = toolbar ? toolbar.querySelector("select") : null;
    const typeButtons = toolbar ? Array.from(toolbar.querySelectorAll("button")) : [];

    const urlParams = new URLSearchParams(window.location.search);
    let selectedCategoryId = "";
    let selectedType = "";
    let searchQuery = urlParams.get("q") || "";
    const wantedCategoryLabel = (urlParams.get("category") || "").toLowerCase();

    if (searchInput && searchQuery) {
      searchInput.value = searchQuery;
    }

    function matchCategoryAlias(name, wanted) {
      if (!wanted) return false;
      const n = name.toLowerCase();
      if (n === wanted || n.includes(wanted) || wanted.includes(n)) return true;
      if (wanted === "clothes" && n.includes("cloth")) return true;
      if (wanted === "home & living" && n.includes("household")) return true;
      if (wanted === "bags" && n.includes("other")) return true;
      if (wanted === "toys" && n.includes("other")) return true;
      return false;
    }

    // Populate real categories from database
    try {
      const catRes = await apiFetch("/categories");
      const categories = catRes.categories || [];
      if (catList && categories.length > 0) {
        catList.replaceChildren();
        catList.appendChild(el("legend", "", "📣 Browse by Category ♡"));

        const allLabel = el("label");
        const allRadio = document.createElement("input");
        allRadio.type = "radio";
        allRadio.name = "category";
        allRadio.value = "";
        allRadio.checked = true;
        allLabel.append(allRadio, document.createTextNode(" 🔠 All Categories"));
        catList.appendChild(allLabel);

        categories.forEach((cat) => {
          const label = el("label");
          const radio = document.createElement("input");
          radio.type = "radio";
          radio.name = "category";
          radio.value = String(cat.category_id);
          if (wantedCategoryLabel && matchCategoryAlias(cat.category_name, wantedCategoryLabel)) {
            radio.checked = true;
            selectedCategoryId = String(cat.category_id);
          }
          label.append(
            radio,
            document.createTextNode(" " + getEmoji(cat.category_name, "") + " " + cat.category_name)
          );
          catList.appendChild(label);
        });

        catList.querySelectorAll('input[name="category"]').forEach((radio) => {
          radio.addEventListener("change", () => {
            selectedCategoryId = radio.value;
            loadListings();
          });
        });
      }
    } catch {
      // Fall back to existing radio list if categories API fails
    }

    // Ensure condition checkboxes include "New" from the DB schema too
    if (conditionList) {
      const existingLabels = Array.from(conditionList.querySelectorAll("label")).map((l) =>
        l.textContent.trim()
      );
      if (!existingLabels.includes("New")) {
        const newLabel = el("label");
        const newCb = document.createElement("input");
        newCb.type = "checkbox";
        newCb.value = "New";
        newLabel.append(newCb, document.createTextNode(" New"));
        const legend = conditionList.querySelector("legend");
        if (legend && legend.nextSibling) {
          conditionList.insertBefore(newLabel, legend.nextSibling);
        } else {
          conditionList.appendChild(newLabel);
        }
      }
      conditionList.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
        if (!cb.value || cb.value === "on") {
          cb.value = cb.parentElement ? cb.parentElement.textContent.trim() : "";
        }
        cb.addEventListener("change", loadListings);
      });
    }

    function updateTypeButtonStyles() {
      typeButtons.forEach((btn) => {
        const isDonation = btn.textContent.toLowerCase().includes("donation");
        const active =
          (isDonation && selectedType === "Donation") ||
          (!isDonation && selectedType === "Exchange");
        btn.classList.toggle("btn-green", active);
        btn.classList.toggle("btn-white", !active);
      });
    }

    typeButtons.forEach((btn) => {
      const isDonation = btn.textContent.toLowerCase().includes("donation");
      btn.addEventListener("click", () => {
        const targetType = isDonation ? "Donation" : "Exchange";
        selectedType = selectedType === targetType ? "" : targetType;
        updateTypeButtonStyles();
        loadListings();
      });
    });

    if (searchForm) {
      searchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        searchQuery = searchInput ? searchInput.value.trim() : "";
        loadListings();
      });
    }
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        if (searchInput.value.trim() === "") {
          searchQuery = "";
          loadListings();
        }
      });
    }

    if (sortSelect) {
      sortSelect.addEventListener("change", loadListings);
    }

    async function loadListings() {
      if (!cardsWrap) return;
      const params = new URLSearchParams();
      if (searchQuery) params.set("q", searchQuery);
      if (selectedCategoryId) params.set("category_id", selectedCategoryId);
      if (selectedType) params.set("type", selectedType);

      if (conditionList) {
        conditionList.querySelectorAll('input[type="checkbox"]:checked').forEach((cb) => {
          if (cb.value) params.append("condition", cb.value);
        });
      }

      if (sortSelect && sortSelect.value.toLowerCase().includes("name")) {
        params.set("sort", "name_asc");
      } else {
        params.set("sort", "newest");
      }

      try {
        const res = await apiFetch("/listings?" + params.toString());
        const items = res.listings || [];
        cardsWrap.replaceChildren();
        if (items.length === 0) {
          const empty = el("p", "empty-box", "🌱 No matching listings found right now. Try adjusting your filters!");
          empty.style.gridColumn = "1 / -1";
          cardsWrap.appendChild(empty);
          return;
        }
        items.forEach((item) => {
          cardsWrap.appendChild(buildListingCard(item, { showButton: true }));
        });
      } catch (err) {
        cardsWrap.replaceChildren(
          el("p", "empty-box", "Could not load listings: " + err.message)
        );
      }
    }

    await loadListings();
  }

  window.ReUseHub = {
    API_BASE,
    el,
    isSafeImageUrl,
    getEmoji,
    formatDate,
    timeAgo,
    apiFetch,
    getCurrentUser,
    logout,
    pageHref,
    buildListingCard,
  };

  document.addEventListener("DOMContentLoaded", () => {
    updateNavbarAuth();
    wireLogoutLinks();
    initHomePage();
    initExplorePage();
  });
})();
