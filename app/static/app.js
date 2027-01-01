const $ = (selector) => document.querySelector(selector);
async function api(path, options = {}) {
  const response = await fetch("/api" + path, { headers: { "Content-Type": "application/json" }, ...options });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw new Error(data.detail || response.statusText);
  return data;
}
function notice(message, isError = false) {
  const el = $("#notice"); el.textContent = message;
  el.className = "notice" + (isError ? " error" : "");
  setTimeout(() => el.classList.add("hidden"), 7000);
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
document.querySelectorAll(".tab").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach(item => item.classList.toggle("active", item === button));
  document.querySelectorAll(".panel").forEach(panel => panel.classList.toggle("hidden", panel.id !== button.dataset.tab));
}));
async function loadWsl() {
  try {
    const data = await api("/wsl");
    const distro = data.distributions.find(item => item.name.toLowerCase() === data.configured.toLowerCase());
    $("#wslState").textContent = distro?.state || "Not listed";
    $("#wslState").style.color = distro?.state === "Running" ? "#8ee0c0" : "#ffc17c";
    $("#wslMeta").textContent = data.configured + " · WSL " + (distro?.version || "?");
  } catch (error) { $("#wslState").textContent = "Unavailable"; notice(error.message, true); }
}
async function refreshDocker() {
  try {
    const data = await api("/docker/status");
    $("#dockerState").textContent = "Connected"; $("#dockerState").style.color = "#8ee0c0";
    $("#dockerMeta").textContent = "Engine " + (data.version || "—") + " · " + (data.name || "WSL");
    $("#runningCount").textContent = data.running ?? "—";
    $("#containerCount").textContent = (data.containers ?? "—") + " total containers";
    $("#imageCount").textContent = data.images ?? "—";
  } catch (error) {
    $("#dockerState").textContent = "Unavailable"; $("#dockerState").style.color = "#ffb4c1";
    $("#dockerMeta").textContent = error.message; notice(error.message, true);
  }
}
async function dockerAction(action) {
  if (action === "stop" && !confirm("Stop Docker Engine? Running containers will stop.")) return;
  try {
    const data = await api("/docker/" + action, { method: "POST" });
    notice(data.message);
    setTimeout(async () => { await refreshDocker(); await loadContainers(); }, 1200);
  } catch (error) { notice(error.message, true); }
}
document.querySelectorAll("[data-docker]").forEach(button => button.addEventListener("click", () => dockerAction(button.dataset.docker)));
async function refreshAll() { await loadWsl(); await refreshDocker(); await loadContainers(); await loadImages(); }
async function wslAction(action) {
  if (action === "stop" && !confirm("Terminate the Ubuntu WSL distribution? Services running inside it will stop.")) return;
  try { const data = await api("/wsl/" + action, { method: "POST" }); notice(data.message); setTimeout(refreshAll, 1200); }
  catch (error) { notice(error.message, true); }
}
document.querySelectorAll("[data-wsl]").forEach(button => button.addEventListener("click", () => wslAction(button.dataset.wsl)));
$("#refresh").addEventListener("click", refreshAll);
$("#dockerCheck").addEventListener("click", refreshDocker);
async function loadContainers() {
  try {
    const items = (await api("/containers")).items || [];
    $("#containerList").innerHTML = items.length ? `<div class="tablewrap"><table><thead><tr><th>Name</th><th>Image</th><th>Status</th><th>Ports</th><th>Actions</th></tr></thead><tbody>${items.map(item => {
      const name = item.Names || item.Name || item.ID; const id = item.ID || item.Id;
      const running = /up/i.test(item.Status || "");
      return `<tr><td><b>${esc(name)}</b><br><small>${esc(id)}</small></td><td>${esc(item.Image)}</td><td><span class="pill ${running ? "good" : "bad"}">${esc(item.Status)}</span></td><td>${esc(item.Ports || "—")}</td><td><div class="rowactions">${running ? `<button class="secondary" data-id="${esc(id)}" data-action="stop">Stop</button><button class="secondary" data-id="${esc(id)}" data-action="restart">Restart</button>` : `<button data-id="${esc(id)}" data-action="start">Start</button>`}<button class="secondary" data-id="${esc(id)}" data-action="logs">Logs</button><button class="danger" data-id="${esc(id)}" data-action="remove">Remove</button></div></td></tr>`;
    }).join("")}</tbody></table></div>` : "No containers found.";
    $("#containerList").querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", () => {
      const { id, action } = button.dataset;
      if (action === "logs") showLogs(id); else containerAction(id, action);
    }));
  } catch (error) { $("#containerList").textContent = error.message; }
}
async function containerAction(id, action) {
  if (["remove", "stop"].includes(action) && !confirm(action + " container " + id + "?")) return;
  try {
    const data = await api("/containers/" + encodeURIComponent(id) + "/" + action, { method: "POST" });
    notice(data.message); await loadContainers(); await refreshDocker();
  } catch (error) { notice(error.message, true); }
}
async function showLogs(id) {
  try { const data = await api("/containers/" + encodeURIComponent(id) + "/logs"); $("#logsText").textContent = data.logs || "(No log output)"; $("#logsDialog").showModal(); }
  catch (error) { notice(error.message, true); }
}
$("#closeLogs").addEventListener("click", () => $("#logsDialog").close());
async function loadImages() {
  try {
    const items = (await api("/images")).items || [];
    $("#imageList").innerHTML = items.length ? `<div class="tablewrap"><table><thead><tr><th>Repository</th><th>Tag</th><th>Image ID</th><th>Size</th><th></th></tr></thead><tbody>${items.map(item => `<tr><td>${esc(item.Repository)}</td><td>${esc(item.Tag)}</td><td>${esc(item.ID)}</td><td>${esc(item.Size)}</td><td><button class="danger" data-image="${esc(item.ID)}">Remove</button></td></tr>`).join("")}</tbody></table></div>` : "No images found.";
    $("#imageList").querySelectorAll("[data-image]").forEach(button => button.addEventListener("click", () => removeImage(button.dataset.image)));
  } catch (error) { $("#imageList").textContent = error.message; }
}
async function removeImage(id) {
  if (!confirm("Remove image " + id + "? Docker may refuse if a container uses it.")) return;
  try { await api("/images/" + encodeURIComponent(id), { method: "DELETE" }); notice("Image removed"); await loadImages(); await refreshDocker(); }
  catch (error) { notice(error.message, true); }
}
$("#pullForm").addEventListener("submit", async event => {
  event.preventDefault(); const image = $("#imageRef").value.trim();
  try { notice("Pulling " + image + "…"); const data = await api("/images/pull", { method: "POST", body: JSON.stringify({ image }) }); notice(data.output || "Image pull completed"); $("#imageRef").value = ""; await loadImages(); await refreshDocker(); }
  catch (error) { notice(error.message, true); }
});
async function loadVolumes() {
  try {
    const items = (await api("/volumes")).items || [];
    $("#volumeList").innerHTML = items.length ? `<div class="tablewrap"><table><thead><tr><th>Name</th><th>Driver</th><th>Mountpoint</th><th></th></tr></thead><tbody>${items.map(item => `<tr><td>${esc(item.Name)}</td><td>${esc(item.Driver)}</td><td>${esc(item.Mountpoint)}</td><td><button class="danger" data-volume="${esc(item.Name)}">Remove</button></td></tr>`).join("")}</tbody></table></div>` : "No volumes found.";
    $("#volumeList").querySelectorAll("[data-volume]").forEach(button => button.addEventListener("click", () => removeVolume(button.dataset.volume)));
  } catch (error) { $("#volumeList").textContent = error.message; }
}
async function removeVolume(name) {
  if (!confirm('Permanently remove volume "' + name + '" and its stored data?')) return;
  try { await api("/volumes/" + encodeURIComponent(name), { method: "DELETE" }); notice("Volume removed"); await loadVolumes(); }
  catch (error) { notice(error.message, true); }
}
async function loadNetworks() {
  try {
    const items = (await api("/networks")).items || [];
    $("#networkList").innerHTML = items.length ? `<div class="tablewrap"><table><thead><tr><th>Name</th><th>Driver</th><th>Scope</th><th>ID</th></tr></thead><tbody>${items.map(item => `<tr><td>${esc(item.Name)}</td><td>${esc(item.Driver)}</td><td>${esc(item.Scope)}</td><td>${esc(item.ID)}</td></tr>`).join("")}</tbody></table></div>` : "No networks found.";
  } catch (error) { $("#networkList").textContent = error.message; }
}
document.querySelectorAll("[data-refresh]").forEach(button => button.addEventListener("click", () => {
  ({ containers: loadContainers, images: loadImages, volumes: loadVolumes, networks: loadNetworks })[button.dataset.refresh]();
}));
refreshAll(); loadVolumes(); loadNetworks();
