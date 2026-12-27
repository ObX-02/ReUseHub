// Dashboard page: loads authenticated user summary and recent activity from /api/dashboard/summary.
const $ = (id) => document.getElementById(id);
const { apiFetch, getEmoji, timeAgo } = window.ReUseHub;

const sentences = {
  request_received: (name) => "Your item “" + name + "” was requested",
  request_accepted: (name) => "Your request for “" + name + "” was accepted",
  handover_completed: (name) => "The handover of “" + name + "” was completed",
};

async function initDashboard() {
  try {
    const data = await apiFetch("/dashboard/summary");
    const user = data.user;
    const stats = data.stats || {};
    const activity = data.recent_activity || [];

    $("user-first-name").textContent = (user.full_name || "Friend").split(" ")[0];
    $("account-name").textContent = user.full_name || "—";
    $("account-email").textContent = user.email || "—";
    $("account-phone").textContent = user.phone || "Not added yet";
    $("account-since").textContent = user.joined_at
      ? new Date(user.joined_at).getFullYear()
      : "—";

    $("stat-listings").textContent = stats.active_listings ?? 0;
    $("stat-requests").textContent = stats.pending_requests ?? 0;
    $("stat-active").textContent = stats.ongoing_transactions ?? 0;
    $("stat-completed").textContent = stats.completed_handovers ?? 0;

    const list = $("activity-list");
    list.replaceChildren();

    activity.forEach((entry) => {
      const li = document.createElement("li");

      const icon = document.createElement("span");
      icon.className = "activity-icon";
      icon.textContent = getEmoji("", entry.item_name);

      const text = document.createElement("p");
      const sentenceFn = sentences[entry.kind] || ((n) => "Activity on “" + n + "”");
      text.textContent = sentenceFn(entry.item_name);

      const time = document.createElement("time");
      time.textContent = timeAgo(entry.created_at);

      li.append(icon, text, time);
      list.appendChild(li);
    });

    $("no-activity").hidden = activity.length > 0;
  } catch (err) {
    if (err.status === 401) {
      window.location.href = "login.html";
      return;
    }
    $("no-activity").hidden = false;
    $("no-activity").textContent = "Could not load dashboard: " + err.message;
  }
}

initDashboard();
