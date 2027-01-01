const $ = (selector) => document.querySelector(selector);
const state = {
  currentTab: "overview",
  containers: [],
  images: [],
  volumes: [],
  networks: [],
  wslOk: false,
  dockerOk: false,
  autoRefresh: false,
  refreshTimer: null,
  refreshInProgress: false,
  noticeTimer: null
};

const pageMeta = {
  overview: ["Overview", "Your development environment, at a glance."],
  containers: ["Containers", "Manage container lifecycle, output and cleanup."],
  images: ["Images", "Pull and maintain your local Docker image cache."],
  volumes: ["Volumes", "Review persistent storage managed by Docker."],
  networks: ["Networks", "Inspect Docker network configuration."]
};

async function api(path, options = {}) {
  const response = await fetch("/api" + path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw new Error(data.detail || data.output || response.statusText || "Request failed");
  return data;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
}

function notice(message, isError = false) {
  const toast = $("#notice");
  $("#noticeText").textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.remove("hidden");
  if (state.noticeTimer) clearTimeout(state.noticeTimer);
  state.noticeTimer = setTimeout(() => toast.classList.add("hidden"), 6500);
}

$("#dismissNotice").addEventListener("click", () => $("#notice").classList.add("hidden"));

function openTab(tab) {
  if (!pageMeta[tab]) return;
  state.currentTab = tab;
  document.querySelectorAll(".workspace").forEach((section) => {
    section.classList.toggle("hidden", section.id !== tab);
  });
  document.querySelectorAll(".nav-item").forEach((button) => {
    const active = button.dataset.tab === tab;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  $("#pageTitle").textContent = pageMeta[tab][0];
  $("#pageSubtitle").textContent = pageMeta[tab][1];
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-tab]").forEach((button) => {
  button.addEventListener("click", () => openTab(button.dataset.tab));
});
document.querySelectorAll("[data-go-tab]").forEach((button) => {
  button.addEventListener("click", () => openTab(button.dataset.goTab));
});

function applyTheme(theme) {
  const allowed = ["midnight", "light", "oled"];
  const selected = allowed.includes(theme) ? theme : "midnight";
  document.documentElement.dataset.theme = selected;
  $("#themeSelect").value = selected;
  try { localStorage.setItem("dockside-theme", selected); } catch {}
}
let savedTheme = "midnight";
try { savedTheme = localStorage.getItem("dockside-theme") || "midnight"; } catch {}
applyTheme(savedTheme);
$("#themeSelect").addEventListener("change", (event) => applyTheme(event.target.value));

function setLastUpdated() {
  const now = new Date();
  $("#lastUpdated").textContent = "Synced " + now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function updateHealth() {
  const wslState = state.wslOk ? "Running" : "Unavailable";
  const dockerState = state.dockerOk ? "Connected" : "Unavailable";
  const rows = [
    ["WSL distribution", wslState, state.wslOk],
    ["Docker daemon", dockerState, state.dockerOk],
    ["Docker CLI access", state.dockerOk ? "Verified" : "Not verified", state.dockerOk]
  ];
  $("#healthRows").innerHTML = rows.map((row) =>
    '<div class="health-row"><span class="health-indicator ' + (row[2] ? "good" : "bad") + '"></span><span class="health-name">' +
    esc(row[0]) + '</span><span class="health-value">' + esc(row[1]) + "</span></div>"
  ).join("");

  const overall = state.wslOk && state.dockerOk;
  $("#overallState").innerHTML = '<span class="pulse-dot ' + (overall ? "good" : "bad") + '"></span>' +
    (overall ? "All systems operational" : "Attention required");
  $("#sidebarStatus").textContent = overall ? "All systems operational" : "Connection needs attention";
  $("#sidebarDot").className = "pulse-dot " + (overall ? "good" : "bad");
}

async function loadWsl() {
  try {
    const data = await api("/wsl");
    const configured = String(data.configured || "Ubuntu");
    const distro = (data.distributions || []).find((item) =>
      String(item.name).toLowerCase() === configured.toLowerCase()
    );
    const running = distro?.state === "Running";
    state.wslOk = Boolean(running);
    $("#wslState").textContent = distro?.state || "Not listed";
    $("#wslTag").textContent = running ? "RUNNING" : "STOPPED";
    $("#wslTag").style.color = running ? "var(--green)" : "var(--amber)";
    $("#wslMeta").textContent = configured + " · WSL " + (distro?.version || "?");
    $("#sidebarDistro").textContent = configured + " · WSL " + (distro?.version || "?");
  } catch (error) {
    state.wslOk = false;
    $("#wslState").textContent = "Unavailable";
    $("#wslTag").textContent = "OFFLINE";
    $("#wslMeta").textContent = error.message;
    notice("WSL status: " + error.message, true);
  }
  updateHealth();
}

async function refreshDocker() {
  try {
    const data = await api("/docker/status");
    state.dockerOk = data.available !== false;
    $("#dockerState").textContent = "Connected";
    $("#dockerTag").textContent = "CONNECTED";
    $("#dockerTag").style.color = "var(--green)";
    $("#dockerMeta").textContent = "Engine " + (data.version || "—") + " · " + (data.name || "WSL");
    $("#runningCount").textContent = data.running ?? "—";
    $("#containerCount").textContent = (data.containers ?? "—") + " total containers";
    $("#imageCount").textContent = data.images ?? "—";
    const total = Number(data.containers || 0);
    const running = Number(data.running || 0);
    $("#containerProgress").style.width = total > 0 ? Math.min(100, running / total * 100) + "%" : "0%";
    $("#imageProgress").style.width = Number(data.images || 0) > 0 ? "100%" : "0%";
  } catch (error) {
    state.dockerOk = false;
    $("#dockerState").textContent = "Unavailable";
    $("#dockerTag").textContent = "OFFLINE";
    $("#dockerTag").style.color = "var(--red)";
    $("#dockerMeta").textContent = error.message;
    $("#runningCount").textContent = "—";
    $("#containerCount").textContent = "Docker unavailable";
    $("#imageCount").textContent = "—";
    $("#containerProgress").style.width = "0%";
    $("#imageProgress").style.width = "0%";
  }
  updateHealth();
  return state.dockerOk;
}

function setButtonBusy(button, busy, label) {
  if (!button) return;
  if (busy) {
    button.dataset.originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = label || "Working…";
  } else {
    button.disabled = false;
    if (button.dataset.originalLabel) button.textContent = button.dataset.originalLabel;
    delete button.dataset.originalLabel;
  }
}

async function dockerAction(action, button) {
  if (action === "stop" && !confirm("Stop Docker Engine? All running containers will stop.")) return;
  setButtonBusy(button, true, "Working…");
  try {
    const data = await api("/docker/" + action, { method: "POST" });
    notice(data.message || "Docker Engine " + action + " completed.");
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await refreshAll();
  } catch (error) {
    notice(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
}

document.querySelectorAll("[data-docker]").forEach((button) => {
  button.addEventListener("click", () => dockerAction(button.dataset.docker, button));
});

async function wslAction(action, button) {
  if (action === "stop" && !confirm("Terminate the Ubuntu WSL distribution? Services and containers running inside it will stop.")) return;
  setButtonBusy(button, true, "Working…");
  try {
    const data = await api("/wsl/" + action, { method: "POST" });
    notice(data.message || "WSL " + action + " completed.");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await refreshAll();
  } catch (error) {
    notice(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
}

document.querySelectorAll("[data-wsl]").forEach((button) => {
  button.addEventListener("click", () => wslAction(button.dataset.wsl, button));
});

function statusPill(status) {
  const running = /^(up|running)/i.test(String(status || ""));
  const stopped = /^(exited|created|dead)/i.test(String(status || ""));
  return '<span class="status-pill ' + (running ? "good" : stopped ? "bad" : "") + '">' + esc(status || "Unknown") + "</span>";
}
function shortId(id) {
  const value = String(id || "");
  return value.length > 16 ? value.slice(0, 12) + "…" : value;
}
function cleanName(value) {
  return String(value || "").replace(/^\/+/, "");
}

function renderContainers() {
  const query = $("#containerSearch").value.trim().toLowerCase();
  const filter = $("#containerFilter").value;
  const filtered = state.containers.filter((item) => {
    const status = String(item.Status || "");
    const running = /^up/i.test(status);
    const matchesFilter = filter === "all" || (filter === "running" ? running : !running);
    const haystack = [item.Names, item.Name, item.Image, item.ID, item.Status, item.Ports].join(" ").toLowerCase();
    return matchesFilter && haystack.includes(query);
  });
  $("#containerTotal").textContent = filtered.length + " of " + state.containers.length + " containers";
  if (!filtered.length) {
    $("#containerList").innerHTML = '<div class="empty-state">' + (state.containers.length ? "No containers match your search or filter." : "No containers found in this Docker Engine.") + "</div>";
    return;
  }
  const rows = filtered.map((item) => {
    const name = cleanName(item.Names || item.Name || item.ID);
    const id = item.ID || item.Id;
    const running = /^up/i.test(String(item.Status || ""));
    const actions = running
      ? '<button data-id="' + esc(id) + '" data-action="stop">Stop</button><button data-id="' + esc(id) + '" data-action="restart">Restart</button>'
      : '<button data-id="' + esc(id) + '" data-action="start">Start</button>';
    return "<tr>" +
      '<td><div class="resource-name"><strong>' + esc(name) + '</strong><small class="mono">' + esc(shortId(id)) + "</small></div></td>" +
      "<td>" + esc(item.Image || "—") + "</td>" +
      "<td>" + statusPill(item.Status) + "</td>" +
      '<td class="mono">' + esc(item.Ports || "—") + "</td>" +
      '<td><div class="row-actions">' + actions +
      '<button data-id="' + esc(id) + '" data-action="logs">Logs</button>' +
      '<button class="danger" data-id="' + esc(id) + '" data-action="remove">Remove</button></div></td></tr>';
  }).join("");
  $("#containerList").innerHTML = '<table><thead><tr><th>Container</th><th>Image</th><th>Status</th><th>Ports</th><th>Actions</th></tr></thead><tbody>' + rows + "</tbody></table>";
}

async function loadContainers() {
  try {
    const items = (await api("/containers")).items || [];
    state.containers = items;
    $("#navContainers").textContent = items.length;
    renderContainers();
    const recent = items.slice(0, 4);
    $("#recentContainers").innerHTML = recent.length ? recent.map((item) => {
      const name = cleanName(item.Names || item.Name || item.ID);
      const running = /^up/i.test(String(item.Status || ""));
      return '<div class="recent-item"><span class="recent-icon">▣</span><span class="recent-info"><b>' + esc(name) +
        '</b><small>' + esc(item.Image || "Image unavailable") + '</small></span><span class="recent-state">' +
        statusPill(item.Status || (running ? "Up" : "Stopped")) + "</span></div>";
    }).join("") : '<div class="empty-state compact">No containers found.</div>';
  } catch (error) {
    $("#containerList").innerHTML = '<div class="empty-state">' + esc(error.message) + "</div>";
    $("#recentContainers").innerHTML = '<div class="empty-state compact">Container data unavailable.</div>';
  }
}

$("#containerList").addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const id = button.dataset.id;
  const action = button.dataset.action;
  if (action === "logs") showLogs(id);
  else containerAction(id, action, button);
});
$("#containerSearch").addEventListener("input", renderContainers);
$("#containerFilter").addEventListener("change", renderContainers);

async function containerAction(id, action, button) {
  if (["remove", "stop"].includes(action) && !confirm(action + " container " + id + "?")) return;
  setButtonBusy(button, true, "…");
  try {
    const data = await api("/containers/" + encodeURIComponent(id) + "/" + action, { method: "POST" });
    notice(data.message || "Container " + action + " completed.");
    await Promise.all([loadContainers(), refreshDocker()]);
  } catch (error) {
    notice(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
}

async function showLogs(id) {
  try {
    const data = await api("/containers/" + encodeURIComponent(id) + "/logs");
    $("#logsText").textContent = data.logs || "(No log output)";
    $("#logsDialog").showModal();
  } catch (error) {
    notice(error.message, true);
  }
}
$("#closeLogs").addEventListener("click", () => $("#logsDialog").close());
$("#logsDialog").addEventListener("click", (event) => {
  if (event.target === $("#logsDialog")) $("#logsDialog").close();
});

function renderImages() {
  const query = $("#imageSearch").value.trim().toLowerCase();
  const filtered = state.images.filter((item) =>
    [item.Repository, item.Tag, item.ID, item.Size, item.CreatedSince].join(" ").toLowerCase().includes(query)
  );
  $("#imageTotal").textContent = filtered.length + " of " + state.images.length + " images";
  if (!filtered.length) {
    $("#imageList").innerHTML = '<div class="empty-state">' + (state.images.length ? "No images match your search." : "No local images found.") + "</div>";
    return;
  }
  const rows = filtered.map((item) =>
    "<tr><td><div class=\"resource-name\"><strong>" + esc(item.Repository || "<none>") + "</strong><small>" +
    esc(item.CreatedSince || "Local image") + "</small></div></td><td>" + esc(item.Tag || "—") +
    '</td><td class="mono">' + esc(shortId(item.ID)) + "</td><td>" + esc(item.Size || "—") +
    '</td><td><div class="row-actions"><button class="danger" data-image="' + esc(item.ID) + '">Remove</button></div></td></tr>'
  ).join("");
  $("#imageList").innerHTML = '<table><thead><tr><th>Repository</th><th>Tag</th><th>Image ID</th><th>Size</th><th>Actions</th></tr></thead><tbody>' + rows + "</tbody></table>";
}

async function loadImages() {
  try {
    state.images = (await api("/images")).items || [];
    $("#navImages").textContent = state.images.length;
    renderImages();
  } catch (error) {
    $("#imageList").innerHTML = '<div class="empty-state">' + esc(error.message) + "</div>";
  }
}
$("#imageSearch").addEventListener("input", renderImages);
$("#imageList").addEventListener("click", (event) => {
  const button = event.target.closest("[data-image]");
  if (button) removeImage(button.dataset.image, button);
});

async function removeImage(id, button) {
  if (!confirm("Remove image " + id + "? Docker may refuse if a container is using it.")) return;
  setButtonBusy(button, true, "…");
  try {
    await api("/images/" + encodeURIComponent(id), { method: "DELETE" });
    notice("Image removed.");
    await Promise.all([loadImages(), refreshDocker()]);
  } catch (error) {
    notice(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
}

$("#pullForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $("#imageRef");
  const button = $("#pullButton");
  const image = input.value.trim();
  if (!image) return;
  setButtonBusy(button, true, "Pulling…");
  notice("Pulling " + image + " from its registry. This may take a while.");
  try {
    const data = await api("/images/pull", { method: "POST", body: JSON.stringify({ image }) });
    notice(data.output || "Image pull completed.");
    input.value = "";
    await Promise.all([loadImages(), refreshDocker()]);
  } catch (error) {
    notice(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
});

function renderVolumes() {
  const query = $("#volumeSearch").value.trim().toLowerCase();
  const filtered = state.volumes.filter((item) =>
    [item.Name, item.Driver, item.Mountpoint].join(" ").toLowerCase().includes(query)
  );
  $("#volumeTotal").textContent = filtered.length + " of " + state.volumes.length + " volumes";
  if (!filtered.length) {
    $("#volumeList").innerHTML = '<div class="empty-state">' + (state.volumes.length ? "No volumes match your search." : "No volumes found.") + "</div>";
    return;
  }
  const rows = filtered.map((item) =>
    '<tr><td><div class="resource-name"><strong>' + esc(item.Name) + '</strong><small>Docker volume</small></div></td>' +
    "<td>" + esc(item.Driver || "—") + '</td><td class="mono">' + esc(item.Mountpoint || "—") +
    '</td><td><div class="row-actions"><button class="danger" data-volume="' + esc(item.Name) + '">Remove</button></div></td></tr>'
  ).join("");
  $("#volumeList").innerHTML = '<table><thead><tr><th>Volume name</th><th>Driver</th><th>Mountpoint</th><th>Actions</th></tr></thead><tbody>' + rows + "</tbody></table>";
}

async function loadVolumes() {
  try {
    state.volumes = (await api("/volumes")).items || [];
    $("#navVolumes").textContent = state.volumes.length;
    renderVolumes();
  } catch (error) {
    $("#volumeList").innerHTML = '<div class="empty-state">' + esc(error.message) + "</div>";
  }
}
$("#volumeSearch").addEventListener("input", renderVolumes);
$("#volumeList").addEventListener("click", (event) => {
  const button = event.target.closest("[data-volume]");
  if (button) removeVolume(button.dataset.volume, button);
});

async function removeVolume(name, button) {
  if (!confirm('Permanently remove volume "' + name + '" and its stored data? This cannot be undone.')) return;
  setButtonBusy(button, true, "…");
  try {
    await api("/volumes/" + encodeURIComponent(name), { method: "DELETE" });
    notice("Volume removed.");
    await loadVolumes();
  } catch (error) {
    notice(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
}

function renderNetworks() {
  const query = $("#networkSearch").value.trim().toLowerCase();
  const filtered = state.networks.filter((item) =>
    [item.Name, item.Driver, item.Scope, item.ID].join(" ").toLowerCase().includes(query)
  );
  $("#networkTotal").textContent = filtered.length + " of " + state.networks.length + " networks";
  if (!filtered.length) {
    $("#networkList").innerHTML = '<div class="empty-state">' + (state.networks.length ? "No networks match your search." : "No networks found.") + "</div>";
    return;
  }
  const rows = filtered.map((item) =>
    '<tr><td><div class="resource-name"><strong>' + esc(item.Name) + '</strong><small>Docker network</small></div></td>' +
    "<td>" + esc(item.Driver || "—") + "</td><td>" + esc(item.Scope || "—") +
    '</td><td class="mono">' + esc(shortId(item.ID)) + "</td></tr>"
  ).join("");
  $("#networkList").innerHTML = '<table><thead><tr><th>Network</th><th>Driver</th><th>Scope</th><th>Network ID</th></tr></thead><tbody>' + rows + "</tbody></table>";
}

async function loadNetworks() {
  try {
    state.networks = (await api("/networks")).items || [];
    $("#navNetworks").textContent = state.networks.length;
    renderNetworks();
  } catch (error) {
    $("#networkList").innerHTML = '<div class="empty-state">' + esc(error.message) + "</div>";
  }
}
$("#networkSearch").addEventListener("input", renderNetworks);

document.querySelectorAll("[data-refresh]").forEach((button) => {
  button.addEventListener("click", async () => {
    const refreshers = {
      containers: loadContainers,
      images: loadImages,
      volumes: loadVolumes,
      networks: loadNetworks
    };
    const refresh = refreshers[button.dataset.refresh];
    if (!refresh) return;
    setButtonBusy(button, true, "Refreshing…");
    try { await refresh(); setLastUpdated(); }
    finally { setButtonBusy(button, false); }
  });
});

async function refreshAll() {
  if (state.refreshInProgress) return;
  state.refreshInProgress = true;
  $("#refresh").disabled = true;
  $("#refresh").classList.add("is-refreshing");
  try {
    await Promise.all([loadWsl(), refreshDocker()]);
    await Promise.all([loadContainers(), loadImages(), loadVolumes(), loadNetworks()]);
    setLastUpdated();
  } finally {
    state.refreshInProgress = false;
    $("#refresh").disabled = false;
    $("#refresh").classList.remove("is-refreshing");
  }
}
$("#refresh").addEventListener("click", refreshAll);
$("#dockerCheck").addEventListener("click", refreshDocker);

function setAutoRefresh(enabled) {
  state.autoRefresh = enabled;
  $("#autoRefresh").setAttribute("aria-pressed", String(enabled));
  $("#autoRefreshLabel").textContent = enabled ? "Auto refresh on" : "Auto refresh off";
  if (state.refreshTimer) clearInterval(state.refreshTimer);
  state.refreshTimer = enabled ? setInterval(refreshAll, 20000) : null;
  notice(enabled ? "Automatic refresh enabled (every 20 seconds)." : "Automatic refresh disabled.");
}
$("#autoRefresh").addEventListener("click", () => setAutoRefresh(!state.autoRefresh));

refreshAll();
