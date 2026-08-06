/* Card Compendium — browse folders of card images in color-coded menus.
   No server, no accounts: imported cards live in this browser's IndexedDB. */

const EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "svg", "avif"]);
const SECTION_ORDER = ["Classes", "Subclasses", "Domains", "Ancestries", "Communities"];

/* Daggerheart domain + class colors; anything unknown gets a stable hashed hue */
const GROUP_COLORS = {
  arcana: "#6a3fa0", blade: "#a82828", bone: "#8f9a99", codex: "#2c4a7f",
  grace: "#b8408f", midnight: "#221c33", sage: "#2f6b45", splendor: "#c9a227",
  valor: "#d97a1f",
  bard: "#b8408f", druid: "#4f7d3a", guardian: "#a82828", ranger: "#3f7d5f",
  rogue: "#5b3660", seraph: "#c9a227", sorcerer: "#6a3fa0", warrior: "#c05a2b",
  wizard: "#2c4a7f",
};

let cards = [];
const urls = new Map();
const openSections = new Set();
const openGroups = new Set();
let viewList = [];
let viewIndex = -1;
let query = "";

const $ = (s) => document.querySelector(s);

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/* ------------------------------------------------------------------ */
/* IndexedDB                                                           */
/* ------------------------------------------------------------------ */

function withDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("card-compendium", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("cards", { keyPath: "path" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function dbPutAll(records) {
  const db = await withDB();
  await new Promise((res, rej) => {
    const tx = db.transaction("cards", "readwrite");
    const store = tx.objectStore("cards");
    for (const rec of records) store.put(rec);
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
  db.close();
}

async function dbAll() {
  const db = await withDB();
  const out = await new Promise((res, rej) => {
    const rq = db.transaction("cards").objectStore("cards").getAll();
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  db.close();
  return out;
}

async function dbClear() {
  const db = await withDB();
  await new Promise((res, rej) => {
    const rq = db.transaction("cards", "readwrite").objectStore("cards").clear();
    rq.onsuccess = res;
    rq.onerror = () => rej(rq.error);
  });
  db.close();
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

function isImage(name) {
  const i = name.lastIndexOf(".");
  return i >= 0 && EXTS.has(name.slice(i + 1).toLowerCase());
}

function toRecord(file, relPath) {
  const parts = relPath.split("/").filter(Boolean);
  const section = parts[0] || "Cards";
  const group = parts.length > 1 ? parts.slice(1).join(" / ") : null;
  let label = file.name.replace(/\.[^.]+$/, "");
  let sort = 9999;
  let badge = null;
  let m = label.match(/^L(\d{1,3})[ ._-]+(.+)$/i);
  if (m) {
    sort = Number(m[1]);
    badge = String(Number(m[1]));
    label = m[2];
  } else if ((m = label.match(/^(\d{1,3})[ ._-]+(.+)$/))) {
    sort = Number(m[1]);
    label = m[2];
  }
  return {
    path: `${section}/${group ? group + "/" : ""}${file.name}`,
    section, group, label, sort, badge,
    blob: file,
  };
}

async function ingest(entries) {
  const records = entries.filter((e) => isImage(e.file.name)).map((e) => toRecord(e.file, e.relPath));
  if (records.length === 0) return;
  await dbPutAll(records);
  await reload();
}

function readEntries(reader) {
  return new Promise((res, rej) => reader.readEntries(res, rej));
}

function entryFile(entry) {
  return new Promise((res, rej) => entry.file(res, rej));
}

async function walkDirectory(dirEntry, dirPath, out) {
  const reader = dirEntry.createReader();
  for (;;) {
    const batch = await readEntries(reader);
    if (batch.length === 0) break;
    for (const e of batch) {
      if (e.isFile) out.push({ file: await entryFile(e), relPath: dirPath });
      else if (e.isDirectory) await walkDirectory(e, dirPath ? `${dirPath}/${e.name}` : e.name, out);
    }
  }
}

async function handleDrop(dataTransfer) {
  const entries = [...dataTransfer.items]
    .filter((i) => i.kind === "file")
    .map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry())
    .filter(Boolean);
  const out = [];
  for (const entry of entries) {
    if (entry.isDirectory) await walkDirectory(entry, "", out);
    else if (entry.isFile) out.push({ file: await entryFile(entry), relPath: "" });
  }
  await ingest(out);
}

function handlePicked(fileList) {
  const out = [...fileList].map((file) => {
    const parts = (file.webkitRelativePath || file.name).split("/");
    return { file, relPath: parts.slice(1, -1).join("/") };
  });
  ingest(out);
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function url(card) {
  if (!urls.has(card.path)) urls.set(card.path, URL.createObjectURL(card.blob));
  return urls.get(card.path);
}

function groupColor(name) {
  const key = name.toLowerCase();
  if (GROUP_COLORS[key]) return GROUP_COLORS[key];
  const first = key.split(/[^a-z]+/)[0];
  if (GROUP_COLORS[first]) return GROUP_COLORS[first];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h}, 42%, 36%)`;
}

function textColorFor(bg) {
  if (!bg.startsWith("#")) return "#fff";
  const n = parseInt(bg.slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? "#1c1626" : "#fff";
}

function sectionNames() {
  const present = [...new Set(cards.map((c) => c.section))];
  const ordered = SECTION_ORDER.filter((s) => present.includes(s));
  const rest = present.filter((s) => !SECTION_ORDER.includes(s)).sort((a, b) => a.localeCompare(b));
  return [...ordered, ...rest];
}

function cardSort(a, b) {
  return a.sort - b.sort || a.label.localeCompare(b.label);
}

function cardRow(c) {
  return `<div class="card-row" data-card="${esc(c.path)}">
    <img class="thumb" src="${url(c)}" loading="lazy" alt="" />
    <span class="clabel">${esc(c.label)}</span>
    ${c.badge ? `<span class="badge">Lv ${esc(c.badge)}</span>` : ""}
  </div>`;
}

function render() {
  const has = cards.length > 0;
  $("#empty").classList.toggle("hidden", has);
  $("#footer").classList.toggle("hidden", !has);
  if (has) {
    const bytes = cards.reduce((n, c) => n + (c.blob.size || 0), 0);
    $("#stats").textContent = `${cards.length} cards · ${(bytes / 1048576).toFixed(1)} MB`;
  }

  const tree = $("#tree");
  if (!has) {
    tree.innerHTML = "";
    return;
  }

  if (query) {
    const q = query.toLowerCase();
    const hits = cards
      .filter((c) => c.label.toLowerCase().includes(q) || (c.group || "").toLowerCase().includes(q))
      .sort(cardSort)
      .slice(0, 80);
    tree.innerHTML = hits.length
      ? hits.map((c) => `<div class="hitwrap">${cardRow(c)}<span class="hint crumb">${esc(c.section)}${c.group ? " · " + esc(c.group) : ""}</span></div>`).join("")
      : `<p class="hint pad">No cards match "${esc(query)}"</p>`;
    return;
  }

  let html = "";
  for (const section of sectionNames()) {
    const inSection = cards.filter((c) => c.section === section);
    const open = openSections.has(section);
    html += `<div class="sec ${open ? "open" : ""}" data-sec="${esc(section)}">
      <span class="chev">${open ? "▾" : "▸"}</span>${esc(section)}
      <span class="count">${inSection.length}</span>
    </div>`;
    if (!open) continue;

    const loose = inSection.filter((c) => !c.group).sort(cardSort);
    html += loose.map(cardRow).join("");

    const groups = [...new Set(inSection.filter((c) => c.group).map((c) => c.group))].sort((a, b) => a.localeCompare(b));
    for (const g of groups) {
      const key = `${section}/${g}`;
      const gOpen = openGroups.has(key);
      const bg = groupColor(g);
      html += `<div class="grp ${gOpen ? "open" : ""}" data-grp="${esc(key)}"
        style="background:${bg};color:${textColorFor(bg)}">
        <span class="chev">${gOpen ? "▾" : "▸"}</span>${esc(g)}
      </div>`;
      if (gOpen) {
        html += `<div class="cards">${inSection.filter((c) => c.group === g).sort(cardSort).map(cardRow).join("")}</div>`;
      }
    }
  }
  tree.innerHTML = html;
}

/* ------------------------------------------------------------------ */
/* Viewer                                                              */
/* ------------------------------------------------------------------ */

function openViewer(path) {
  const card = cards.find((c) => c.path === path);
  if (!card) return;
  const siblings = cards
    .filter((c) => c.section === card.section && c.group === card.group)
    .sort(cardSort);
  viewList = query
    ? cards.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()) || (c.group || "").toLowerCase().includes(query.toLowerCase())).sort(cardSort)
    : siblings;
  viewIndex = viewList.findIndex((c) => c.path === path);
  showViewer();
}

function showViewer() {
  const c = viewList[viewIndex];
  if (!c) return;
  $("#v-img").src = url(c);
  $("#v-cap").textContent = `${c.label}${c.badge ? ` — Level ${c.badge}` : ""}`;
  $("#viewer").classList.remove("hidden");
}

function stepViewer(d) {
  if (viewList.length === 0) return;
  viewIndex = (viewIndex + d + viewList.length) % viewList.length;
  showViewer();
}

function closeViewer() {
  $("#viewer").classList.add("hidden");
  $("#v-img").removeAttribute("src");
  viewIndex = -1;
}

/* ------------------------------------------------------------------ */
/* Events + boot                                                       */
/* ------------------------------------------------------------------ */

async function reload() {
  cards = await dbAll();
  render();
}

function bind() {
  const dz = $("#dropzone");
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    handleDrop(e.dataTransfer);
  });
  dz.addEventListener("dragover", () => dz.classList.add("over"));
  dz.addEventListener("dragleave", () => dz.classList.remove("over"));
  dz.addEventListener("click", () => $("#dir-input").click());
  dz.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") $("#dir-input").click();
  });
  $("#add-btn").addEventListener("click", () => $("#dir-input").click());
  $("#dir-input").addEventListener("change", (e) => {
    handlePicked(e.target.files);
    e.target.value = "";
  });

  $("#clear-btn").addEventListener("click", async () => {
    if (!window.confirm("Remove all imported cards from this browser?")) return;
    await dbClear();
    for (const u of urls.values()) URL.revokeObjectURL(u);
    urls.clear();
    openSections.clear();
    openGroups.clear();
    await reload();
  });

  $("#search").addEventListener("input", (e) => {
    query = e.target.value.trim();
    render();
  });

  $("#tree").addEventListener("click", (e) => {
    const sec = e.target.closest("[data-sec]");
    if (sec) {
      const s = sec.dataset.sec;
      openSections.has(s) ? openSections.delete(s) : openSections.add(s);
      render();
      return;
    }
    const grp = e.target.closest("[data-grp]");
    if (grp) {
      const g = grp.dataset.grp;
      openGroups.has(g) ? openGroups.delete(g) : openGroups.add(g);
      render();
      return;
    }
    const card = e.target.closest("[data-card]");
    if (card) openViewer(card.dataset.card);
  });

  $("#v-close").addEventListener("click", closeViewer);
  $("#v-prev").addEventListener("click", () => stepViewer(-1));
  $("#v-next").addEventListener("click", () => stepViewer(1));
  $("#viewer").addEventListener("click", (e) => {
    if (e.target === $("#viewer")) closeViewer();
  });
  document.addEventListener("keydown", (e) => {
    if ($("#viewer").classList.contains("hidden")) return;
    if (e.key === "Escape") closeViewer();
    if (e.key === "ArrowLeft") stepViewer(-1);
    if (e.key === "ArrowRight") stepViewer(1);
  });
}

/* exposed for testing in a plain browser tab */
window.__ingest = ingest;

bind();
reload();
