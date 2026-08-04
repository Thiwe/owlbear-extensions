import OBR, { buildImage } from "https://esm.sh/@owlbear-rodeo/sdk@3";

/* ------------------------------------------------------------------ */
/* Config — labels live here, so translating the UI is a one-stop edit */
/* ------------------------------------------------------------------ */

const KEY = "se.filip.daggerheart-sheet/state";

const SLOTS = {
  helm:      { label: "Helm",      w: 88,  h: 88,  ph: "⛑️" },
  primary:   { label: "Primary",   w: 88,  h: 148, ph: "⚔️", mech: true },
  amulet:    { label: "Amulet",    w: 88,  h: 88,  ph: "📿" },
  secondary: { label: "Secondary", w: 88,  h: 148, ph: "🛡️", mech: true },
  armor:     { label: "Armor",     w: 128, h: 192, ph: "👕", mech: true },
  boots:     { label: "Boots",     w: 128, h: 96,  ph: "🥾" },
  portrait:  { label: "Portrait",  w: 200, h: 244, ph: "🧙" },
};

const TABS = [
  ["general", "General"],
  ["rest", "Rest"],
  ["inventory", "Inventory"],
  ["background", "Background"],
  ["journal", "Journal"],
  ["cards", "Cards"],
];

const PIP_ROWS = [
  { key: "hp",       label: "HP",     color: "var(--hp)",     step: true },
  { key: "stress",   label: "Stress", color: "var(--stress)", step: true },
  { key: "armorPips", label: "Armor",  color: "var(--armor)",  step: true },
  { key: "hope",     label: "Hope",   color: "var(--hope)",   step: false },
];

const CONDITIONS = [
  ["hidden", "Hidden"],
  ["restrained", "Restrained"],
  ["vulnerable", "Vulnerable"],
];

const DOMAINS = ["Arcana", "Blade", "Bone", "Codex", "Grace", "Midnight", "Sage", "Splendor", "Valor"];
const GOLD = [["handfuls", "Handfuls"], ["bags", "Bags"], ["chests", "Chests"]];
const LOADOUT_CAP = 5;

/* ------------------------------------------------------------------ */
/* Sheet model                                                         */
/* ------------------------------------------------------------------ */

const uid = () => Math.random().toString(36).slice(2, 10);

function newItem() {
  return { name: "", tier: "", details: "", img: null };
}

function newSheet(name) {
  return {
    id: uid(),
    name,
    portrait: null,
    token: { x: 0, y: -40, r: 55 },
    evasion: 10,
    armorScore: 3,
    thresholds: { major: 7, severe: 14 },
    hp: { max: 6, marked: 0 },
    stress: { max: 6, marked: 0 },
    armorPips: { max: 3, marked: 0 },
    hope: { max: 6, marked: 2 },
    conditions: { hidden: false, restrained: false, vulnerable: false },
    level: 1,
    cls: "",
    subclass: "",
    ancestry: "",
    community: "",
    features: "",
    experiences: [],
    slots: {
      helm: newItem(),
      primary: newItem(),
      amulet: newItem(),
      secondary: newItem(),
      armor: newItem(),
      boots: newItem(),
    },
    gold: { handfuls: 1, bags: 0, chests: 0 },
    inventory: [],
    background: "",
    connections: "",
    journal: "",
    cards: [],
  };
}

function deepDefaults(target, template) {
  for (const k of Object.keys(template)) {
    const tv = template[k];
    if (target[k] === undefined || target[k] === null) {
      if (k === "portrait" || k === "img") continue;
      target[k] = structuredClone(tv);
    } else if (tv && typeof tv === "object" && !Array.isArray(tv) && typeof target[k] === "object" && !Array.isArray(target[k])) {
      deepDefaults(target[k], tv);
    }
  }
  return target;
}

/* ------------------------------------------------------------------ */
/* Storage — Owlbear room metadata, or localStorage in preview mode    */
/* ------------------------------------------------------------------ */

const store = {
  mode: "local",
  async read() {
    if (this.mode === "obr") {
      const md = await OBR.room.getMetadata();
      return md[KEY] ?? null;
    }
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  },
  async write(value) {
    if (this.mode === "obr") {
      await OBR.room.setMetadata({ [KEY]: value });
    } else {
      localStorage.setItem(KEY, JSON.stringify(value));
    }
  },
  onChange(cb) {
    if (this.mode === "obr") {
      OBR.room.onMetadataChange((md) => cb(md[KEY]));
    }
  },
};

function notify(message, variant = "DEFAULT") {
  if (store.mode === "obr") {
    OBR.notification.show(message, variant).catch(() => {});
  } else {
    console.warn(message);
  }
}

/* ------------------------------------------------------------------ */
/* App state                                                           */
/* ------------------------------------------------------------------ */

let root = { characters: {}, order: [] };
let currentId = null;
let tab = "general";
let dirty = false;
let lastSaved = "";
let saveTimer = null;

const sheet = () => root.characters[currentId];

function ensureCurrent() {
  for (const id of root.order) {
    deepDefaults(root.characters[id], newSheet(""));
  }
  if (root.order.length === 0) {
    const s = newSheet("New hero");
    root.characters[s.id] = s;
    root.order = [s.id];
  }
  if (!root.characters[currentId]) currentId = root.order[0];
}

function markDirty() {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      lastSaved = JSON.stringify(root);
      await store.write(root);
    } catch (err) {
      console.error(err);
      notify("Couldn't save — the sheet may be too large for room storage", "ERROR");
    } finally {
      dirty = false;
    }
  }, 400);
}

function onRemote(value) {
  if (!value) return;
  const incoming = JSON.stringify(value);
  if (incoming === lastSaved || dirty) return;
  root = value;
  lastSaved = incoming;
  ensureCurrent();
  renderAll();
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const $ = (s) => document.querySelector(s);

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function setPath(obj, path, value) {
  const keys = path.split(".");
  let t = obj;
  for (let i = 0; i < keys.length - 1; i++) t = t[keys[i]];
  t[keys[keys.length - 1]] = value;
}

function imgTransform(img) {
  return `translate(calc(-50% + ${img.x}px), calc(-50% + ${img.y}px)) scale(${img.s})`;
}

function slotItem(key) {
  return key === "portrait" ? null : sheet().slots[key];
}

function slotImage(key) {
  return key === "portrait" ? sheet().portrait : sheet().slots[key].img;
}

function setSlotImage(key, value) {
  if (key === "portrait") sheet().portrait = value;
  else sheet().slots[key].img = value;
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function renderAll() {
  renderHeader();
  renderName();
  renderDoll();
  renderStats();
  renderTabs();
  renderPanel();
}

function renderHeader() {
  const selEl = $("#char-select");
  selEl.innerHTML = root.order
    .map((id) => {
      const name = root.characters[id].name || "Unnamed";
      return `<option value="${esc(id)}" ${id === currentId ? "selected" : ""}>${esc(name)}</option>`;
    })
    .join("");
}

function renderName() {
  $("#name-input").value = sheet().name;
}

function slotHtml(key) {
  const cfg = SLOTS[key];
  const img = slotImage(key);
  const item = slotItem(key);
  const named = item && item.name ? ` title="${esc(item.name)}"` : "";
  const imgHtml = img && img.url
    ? `<img src="${esc(img.url)}" draggable="false" style="transform:${imgTransform(img)}" onerror="this.classList.add('dead')" alt="" />`
    : "";
  const tag = key === "portrait" ? "" : `<span class="tag">${esc(cfg.label)}</span>`;
  return `<div class="slot" data-action="slot" data-slot="${key}"
    style="width:${cfg.w}px;height:${cfg.h}px"${named}>
    ${tag}<span class="ph">${cfg.ph}</span>${imgHtml}
  </div>`;
}

function renderDoll() {
  $("#doll").innerHTML = `
    <div class="doll-grid">
      <div class="doll-col">${slotHtml("helm")}${slotHtml("primary")}</div>
      ${slotHtml("portrait")}
      <div class="doll-col">${slotHtml("amulet")}${slotHtml("secondary")}</div>
    </div>
    <div class="doll-bottom">${slotHtml("armor")}${slotHtml("boots")}</div>`;
}

function pipRowHtml(row) {
  const s = sheet()[row.key];
  const pips = Array.from({ length: s.max }, (_, i) =>
    `<button class="pip ${i < s.marked ? "on" : ""}" style="--pc:${row.color}"
      data-action="pip" data-row="${row.key}" data-i="${i}" aria-label="${row.label} ${i + 1}"></button>`
  ).join("");
  const step = row.step
    ? `<span class="step">
        <button data-action="maxdec" data-row="${row.key}" title="Lower max">&minus;</button>
        <button data-action="maxinc" data-row="${row.key}" title="Raise max">+</button>
      </span>`
    : "";
  return `<div class="pip-row"><span class="eyebrow">${row.label}</span><span class="pips">${pips}</span>${step}</div>`;
}

function renderStats() {
  const s = sheet();
  $("#stats").innerHTML = `
    <div class="chip-row">
      <div class="chip"><span class="eyebrow">Evasion</span>
        <input data-bind="evasion" data-type="num" value="${esc(s.evasion)}" inputmode="numeric" /></div>
      <div class="chip"><span class="eyebrow">Armor</span>
        <input data-bind="armorScore" data-type="num" value="${esc(s.armorScore)}" inputmode="numeric" /></div>
      <div class="chip thresholds"><span class="eyebrow">Thresholds</span>
        <span class="pair">
          <input data-bind="thresholds.major" data-type="num" value="${esc(s.thresholds.major)}" inputmode="numeric" />
          <span class="sep">/</span>
          <input data-bind="thresholds.severe" data-type="num" value="${esc(s.thresholds.severe)}" inputmode="numeric" />
        </span></div>
    </div>
    ${PIP_ROWS.map(pipRowHtml).join("")}
    <div class="cond-row">
      ${CONDITIONS.map(([k, label]) =>
        `<button class="cond ${s.conditions[k] ? "on" : ""}" data-action="cond" data-key="${k}">${label}</button>`
      ).join("")}
    </div>`;
}

function renderTabs() {
  $("#tabs").innerHTML = TABS.map(
    ([key, label]) => `<button class="${tab === key ? "on" : ""}" data-action="tab" data-tab="${key}">${label}</button>`
  ).join("");
}

function renderPanel() {
  const s = sheet();
  const p = $("#panel");

  if (tab === "general") {
    p.innerHTML = `
      <div class="grid2">
        <div class="field"><span class="eyebrow">Level</span>
          <input data-bind="level" data-type="num" value="${esc(s.level)}" inputmode="numeric" /></div>
        <div class="field"><span class="eyebrow">Class</span>
          <input data-bind="cls" value="${esc(s.cls)}" /></div>
        <div class="field"><span class="eyebrow">Subclass</span>
          <input data-bind="subclass" value="${esc(s.subclass)}" /></div>
        <div class="field"><span class="eyebrow">Ancestry</span>
          <input data-bind="ancestry" value="${esc(s.ancestry)}" /></div>
        <div class="field"><span class="eyebrow">Community</span>
          <input data-bind="community" value="${esc(s.community)}" /></div>
      </div>
      <div class="field"><span class="eyebrow">Class &amp; heritage features</span>
        <textarea data-bind="features" rows="4">${esc(s.features)}</textarea></div>
      <span class="eyebrow">Experiences</span>
      <div class="list" style="margin-top:6px">
        ${s.experiences.map((e, i) => `
          <div class="item">
            <input class="grow" data-bind="experiences.${i}.name" value="${esc(e.name)}" placeholder="Experience" />
            <input class="num" data-bind="experiences.${i}.mod" data-type="num" value="${esc(e.mod)}" inputmode="numeric" />
            <button class="ghost danger" data-action="delexp" data-i="${i}">&#10005;</button>
          </div>`).join("")}
      </div>
      <button class="ghost" data-action="addexp">+ Add experience</button>`;
    return;
  }

  if (tab === "rest") {
    p.innerHTML = `
      <span class="eyebrow">Short rest &mdash; choose two</span>
      <p class="hint">Tend to wounds &middot; clear stress &middot; repair armor &middot; prepare (gain hope)</p>
      <div class="rest-actions">
        <button data-action="rest" data-what="hp">Clear HP marks</button>
        <button data-action="rest" data-what="stress">Clear Stress</button>
        <button data-action="rest" data-what="armor">Repair armor</button>
        <button data-action="rest" data-what="hope">+1 Hope</button>
      </div>
      <span class="eyebrow">Long rest &mdash; choose two</span>
      <p class="hint">Any short rest option at full strength &middot; work on a project</p>
      <div class="rest-actions">
        <button data-action="rest" data-what="full">Full recovery</button>
      </div>`;
    return;
  }

  if (tab === "inventory") {
    p.innerHTML = `
      <div class="gold-row">
        ${GOLD.map(([k, label]) => `
          <div class="gold"><span class="eyebrow">${label}</span>
            <div class="val">${esc(s.gold[k])}</div>
            <div class="step">
              <button data-action="gold" data-k="${k}" data-d="-1">&minus;</button>
              <button data-action="gold" data-k="${k}" data-d="1">+</button>
            </div>
          </div>`).join("")}
      </div>
      <span class="eyebrow">Items</span>
      <div class="list" style="margin-top:6px">
        ${s.inventory.map((it, i) => `
          <div class="item">
            <input class="grow" data-bind="inventory.${i}.name" value="${esc(it.name)}" placeholder="Item" />
            <input class="num" data-bind="inventory.${i}.qty" data-type="num" value="${esc(it.qty)}" inputmode="numeric" />
            <button class="ghost danger" data-action="delitem" data-i="${i}">&#10005;</button>
          </div>`).join("")}
      </div>
      <button class="ghost" data-action="additem">+ Add item</button>`;
    return;
  }

  if (tab === "background") {
    p.innerHTML = `
      <div class="field"><span class="eyebrow">Background</span>
        <textarea data-bind="background" rows="5">${esc(s.background)}</textarea></div>
      <div class="field"><span class="eyebrow">Connections</span>
        <textarea data-bind="connections" rows="5">${esc(s.connections)}</textarea></div>`;
    return;
  }

  if (tab === "journal") {
    p.innerHTML = `
      <div class="field"><span class="eyebrow">Journal</span>
        <textarea data-bind="journal" rows="12">${esc(s.journal)}</textarea></div>`;
    return;
  }

  if (tab === "cards") {
    const zone = (z) => s.cards.filter((c) => c.zone === z);
    const cardHtml = (c) => `
      <div class="card ${c.zone === "vault" ? "vaulted" : ""}">
        <div class="top"><b>${esc(c.name)}</b>
          <span class="meta">${esc(c.domain)}${c.level ? ` &middot; Lv ${esc(c.level)}` : ""}</span></div>
        ${c.text ? `<div class="text">${esc(c.text)}</div>` : ""}
        <div class="actions">
          <button class="ghost" data-action="movecard" data-id="${c.id}">
            ${c.zone === "vault" ? "To loadout" : "To vault"}</button>
          <button class="ghost danger" data-action="delcard" data-id="${c.id}">&#10005;</button>
        </div>
      </div>`;
    const loadout = zone("loadout");
    p.innerHTML = `
      <span class="eyebrow">Loadout &mdash; ${loadout.length}/${LOADOUT_CAP}</span>
      <div style="margin-top:6px">${loadout.map(cardHtml).join("") || `<p class="hint">No cards in your loadout.</p>`}</div>
      <span class="eyebrow">Vault</span>
      <div style="margin-top:6px">${zone("vault").map(cardHtml).join("") || `<p class="hint">The vault is empty.</p>`}</div>
      <div class="addbox">
        <div class="row">
          <input id="acName" class="grow" placeholder="Card name" />
          <select id="acDomain">${DOMAINS.map((d) => `<option>${d}</option>`).join("")}</select>
          <input id="acLevel" class="num" style="width:52px" placeholder="Lv" inputmode="numeric" />
        </div>
        <textarea id="acText" rows="3" placeholder="Card text"></textarea>
        <div class="row end" style="margin-top:6px">
          <button class="ghost" data-action="addcard" data-zone="vault">Add to vault</button>
          <button class="primary" data-action="addcard" data-zone="loadout">Add to loadout</button>
        </div>
      </div>`;
  }
}

/* ------------------------------------------------------------------ */
/* Slot editor — one window for everything: URL, framing, item fields, */
/* and (for the portrait) the token circle. All edits apply live.      */
/* Stores a camera { url, s, x, y }, never crops the source image.     */
/* ------------------------------------------------------------------ */

const ed = { open: false, slot: null, k: 1, t: null };
const ptrs = new Map();
let pinchDist = 0;
let circleDrag = null;

function openEditor(slotKey) {
  const cfg = SLOTS[slotKey];
  const existing = slotImage(slotKey);
  ed.open = true;
  ed.slot = slotKey;
  ed.t = existing ? { ...existing } : { url: "", s: 1, x: 0, y: 0 };
  ed.k = Math.min(320 / cfg.w, 340 / cfg.h);

  const vp = $("#editor-viewport");
  vp.style.width = `${Math.round(cfg.w * ed.k)}px`;
  vp.style.height = `${Math.round(cfg.h * ed.k)}px`;
  $("#editor-title").textContent = cfg.label;
  $("#editor-url").value = ed.t.url;
  $("#editor-empty").textContent = "No image yet — paste a URL above";
  const img = $("#editor-img");
  img.removeAttribute("src");
  if (ed.t.url) img.src = ed.t.url;
  renderEditorFields();
  applyEditor();
  $("#editor").classList.remove("hidden");
}

function renderEditorFields() {
  const isPortrait = ed.slot === "portrait";
  $("#editor-tokenrow").classList.toggle("hidden", !isPortrait);
  $("#editor-clear").classList.toggle("hidden", isPortrait);
  const box = $("#editor-fields");
  if (isPortrait) {
    box.innerHTML = "";
    return;
  }
  const cfg = SLOTS[ed.slot];
  const item = slotItem(ed.slot);
  const tierSel = cfg.mech
    ? `<select data-bind="slots.${ed.slot}.tier">
        <option value="">Tier —</option>
        ${[1, 2, 3, 4].map((t) => `<option value="${t}" ${String(item.tier) === String(t) ? "selected" : ""}>Tier ${t}</option>`).join("")}
      </select>`
    : "";
  box.innerHTML = `
    <div class="fields">
      <input data-bind="slots.${ed.slot}.name" value="${esc(item.name)}" placeholder="Item name" spellcheck="false" />
      ${tierSel}
    </div>
    <textarea data-bind="slots.${ed.slot}.details" rows="2"
      placeholder="Damage, range, features&hellip;">${esc(item.details)}</textarea>`;
}

function applyEditor() {
  const img = $("#editor-img");
  img.style.transform = `translate(calc(-50% + ${ed.t.x * ed.k}px), calc(-50% + ${ed.t.y * ed.k}px)) scale(${ed.t.s})`;
  $("#editor-zoom").value = Math.round(ed.t.s * 100);
  $("#editor-zoom-out").textContent = `${Math.round(ed.t.s * 100)}%`;
  $("#editor-empty").classList.toggle("hidden", Boolean(ed.t.url));
  positionCircle();
}

function positionCircle() {
  const circle = $("#editor-circle");
  const show = ed.open && ed.slot === "portrait" && Boolean(ed.t.url);
  circle.classList.toggle("hidden", !show);
  if (!show) return;
  const cfg = SLOTS.portrait;
  const tk = sheet().token;
  const d = Math.round(tk.r * 2 * ed.k);
  circle.style.width = `${d}px`;
  circle.style.height = `${d}px`;
  circle.style.left = `${Math.round((cfg.w / 2 + tk.x - tk.r) * ed.k)}px`;
  circle.style.top = `${Math.round((cfg.h / 2 + tk.y - tk.r) * ed.k)}px`;
  $("#editor-token-size").value = Math.round(tk.r);
}

function commitEditor() {
  const url = ed.t.url.trim();
  const value = url
    ? { url, s: Number(ed.t.s.toFixed(2)), x: Math.round(ed.t.x), y: Math.round(ed.t.y) }
    : null;
  setSlotImage(ed.slot, value);
  markDirty();
}

function closeEditor() {
  if (!ed.open) return;
  ed.open = false;
  ptrs.clear();
  pinchDist = 0;
  circleDrag = null;
  $("#editor").classList.add("hidden");
  renderDoll();
}

function loadEditorUrl() {
  const url = $("#editor-url").value.trim();
  if (url !== ed.t.url) ed.t = { url, s: 1, x: 0, y: 0 };
  $("#editor-empty").textContent = url ? "Loading&hellip;" : "No image yet — paste a URL above";
  const img = $("#editor-img");
  img.removeAttribute("src");
  if (url) img.src = url;
  commitEditor();
  applyEditor();
}

function clampScale(v) {
  return Math.min(4, Math.max(0.3, v));
}

function bindEditor() {
  const vp = $("#editor-viewport");
  const img = $("#editor-img");
  const circle = $("#editor-circle");
  const urlIn = $("#editor-url");

  img.addEventListener("error", () => {
    if (!ed.open || !ed.t.url) return;
    $("#editor-empty").textContent = "Couldn't load that image URL";
    $("#editor-empty").classList.remove("hidden");
  });

  $("#editor-load").addEventListener("click", loadEditorUrl);
  urlIn.addEventListener("change", loadEditorUrl);
  urlIn.addEventListener("paste", () => setTimeout(loadEditorUrl));

  vp.addEventListener("pointerdown", (e) => {
    try { vp.setPointerCapture(e.pointerId); } catch {}
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinchDist = 0;
    vp.classList.add("dragging");
  });

  vp.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0) ed.t.s = clampScale(ed.t.s * (d / pinchDist));
      pinchDist = d;
      applyEditor();
    } else {
      ed.t.x += (e.clientX - prev.x) / ed.k;
      ed.t.y += (e.clientY - prev.y) / ed.k;
      applyEditor();
    }
  });

  const lift = (e) => {
    ptrs.delete(e.pointerId);
    pinchDist = 0;
    if (ptrs.size === 0) {
      vp.classList.remove("dragging");
      commitEditor();
    }
  };
  vp.addEventListener("pointerup", lift);
  vp.addEventListener("pointercancel", lift);

  vp.addEventListener("wheel", (e) => {
    e.preventDefault();
    ed.t.s = clampScale(ed.t.s * (e.deltaY < 0 ? 1.1 : 0.9));
    applyEditor();
    commitEditor();
  }, { passive: false });

  $("#editor-zoom").addEventListener("input", (e) => {
    ed.t.s = clampScale(Number(e.target.value) / 100);
    applyEditor();
    commitEditor();
  });
  $("#editor-center").addEventListener("click", () => {
    ed.t.x = 0;
    ed.t.y = 0;
    applyEditor();
    commitEditor();
  });

  /* token circle — drag to move, scroll or slider to resize */
  circle.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    try { circle.setPointerCapture(e.pointerId); } catch {}
    circleDrag = { x: e.clientX, y: e.clientY };
  });
  circle.addEventListener("pointermove", (e) => {
    if (!circleDrag) return;
    const cfg = SLOTS.portrait;
    const tk = sheet().token;
    tk.x = Math.max(-cfg.w / 2, Math.min(cfg.w / 2, tk.x + (e.clientX - circleDrag.x) / ed.k));
    tk.y = Math.max(-cfg.h / 2, Math.min(cfg.h / 2, tk.y + (e.clientY - circleDrag.y) / ed.k));
    circleDrag = { x: e.clientX, y: e.clientY };
    markDirty();
    positionCircle();
  });
  const circleLift = () => { circleDrag = null; };
  circle.addEventListener("pointerup", circleLift);
  circle.addEventListener("pointercancel", circleLift);
  circle.addEventListener("wheel", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const tk = sheet().token;
    tk.r = Math.max(20, Math.min(100, tk.r * (e.deltaY < 0 ? 1.08 : 0.93)));
    markDirty();
    positionCircle();
  }, { passive: false });

  $("#editor-token-size").addEventListener("input", (e) => {
    sheet().token.r = Number(e.target.value);
    markDirty();
    positionCircle();
  });
  $("#editor-token-add").addEventListener("click", addTokenToScene);

  $("#editor-remove").addEventListener("click", () => {
    ed.t = { url: "", s: 1, x: 0, y: 0 };
    urlIn.value = "";
    img.removeAttribute("src");
    commitEditor();
    applyEditor();
  });
  $("#editor-clear").addEventListener("click", () => {
    sheet().slots[ed.slot] = newItem();
    ed.t = { url: "", s: 1, x: 0, y: 0 };
    urlIn.value = "";
    img.removeAttribute("src");
    markDirty();
    renderEditorFields();
    applyEditor();
  });
  $("#editor-done").addEventListener("click", closeEditor);
  $("#editor").addEventListener("pointerdown", (e) => {
    if (e.target === $("#editor")) closeEditor();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && ed.open) closeEditor();
  });
}

/* ------------------------------------------------------------------ */
/* Token — crop the circle out of the portrait, add it to the scene    */
/* ------------------------------------------------------------------ */

const TOKEN_PX = 256;

/* Some hosts serve images without CORS headers, which blocks canvas
   cropping. Fall back to the images.weserv.nl proxy, which mirrors any
   public image with CORS enabled. */
function corsProxyUrl(url) {
  return `https://images.weserv.nl/?url=${encodeURIComponent(url)}`;
}

function loadCorsImage(url, isProxy = false) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => {
      if (!isProxy) {
        loadCorsImage(corsProxyUrl(url), true).then(resolve, reject);
      } else {
        reject(new Error("Couldn't read the portrait's pixels — its host blocks cropping (CORS), even via proxy"));
      }
    };
    image.src = url;
  });
}

function cropTokenImage(cam, tk) {
  return loadCorsImage(cam.url).then((image) => {
    return new Promise((resolve, reject) => {
      try {
        const q = image.naturalWidth / (SLOTS.portrait.w * cam.s);
        const rq = tk.r * q;
        const cx = image.naturalWidth / 2 + (tk.x - cam.x) * q;
        const cy = image.naturalHeight / 2 + (tk.y - cam.y) * q;
        const canvas = document.createElement("canvas");
        canvas.width = TOKEN_PX;
        canvas.height = TOKEN_PX;
        const ctx = canvas.getContext("2d");
        ctx.beginPath();
        ctx.arc(TOKEN_PX / 2, TOKEN_PX / 2, TOKEN_PX / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(image, cx - rq, cy - rq, rq * 2, rq * 2, 0, 0, TOKEN_PX, TOKEN_PX);
        let url = canvas.toDataURL("image/webp", 0.9);
        let mime = "image/webp";
        if (!url.startsWith("data:image/webp")) {
          url = canvas.toDataURL("image/png");
          mime = "image/png";
        }
        resolve({ url, mime });
      } catch {
        reject(new Error("The image host doesn't allow cropping (CORS)"));
      }
    });
  });
}

async function addTokenToScene() {
  if (store.mode !== "obr") {
    window.alert("Tokens can only be added inside Owlbear Rodeo");
    return;
  }
  const cam = sheet().portrait;
  if (!cam || !cam.url) {
    notify("Set a portrait image first", "WARNING");
    return;
  }
  if (!(await OBR.scene.isReady())) {
    notify("Open a scene first", "WARNING");
    return;
  }
  const btn = $("#editor-token-add");
  btn.disabled = true;
  try {
    const { url, mime } = await cropTokenImage(cam, sheet().token);
    const center = await OBR.viewport.inverseTransformPoint({
      x: (await OBR.viewport.getWidth()) / 2,
      y: (await OBR.viewport.getHeight()) / 2,
    });
    const item = buildImage(
      { url, mime, width: TOKEN_PX, height: TOKEN_PX },
      { dpi: TOKEN_PX, offset: { x: TOKEN_PX / 2, y: TOKEN_PX / 2 } }
    )
      .position(center)
      .layer("CHARACTER")
      .name(sheet().name || "Hero")
      .build();
    await OBR.scene.items.addItems([item]);
    notify("Token added to the scene");
  } catch (err) {
    console.error(err);
    notify(err && err.message ? err.message : "Couldn't create the token", "ERROR");
  } finally {
    btn.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

function handleAction(el) {
  const a = el.dataset.action;
  const s = sheet();

  if (a === "slot") {
    openEditor(el.dataset.slot);
  } else if (a === "pip") {
    const row = s[el.dataset.row];
    const i = Number(el.dataset.i);
    row.marked = i < row.marked ? i : i + 1;
    markDirty();
    renderStats();
  } else if (a === "maxinc" || a === "maxdec") {
    const row = s[el.dataset.row];
    row.max = Math.min(12, Math.max(1, row.max + (a === "maxinc" ? 1 : -1)));
    row.marked = Math.min(row.marked, row.max);
    markDirty();
    renderStats();
  } else if (a === "cond") {
    s.conditions[el.dataset.key] = !s.conditions[el.dataset.key];
    markDirty();
    renderStats();
  } else if (a === "tab") {
    tab = el.dataset.tab;
    renderTabs();
    renderPanel();
  } else if (a === "rest") {
    const what = el.dataset.what;
    if (what === "hp" || what === "full") s.hp.marked = 0;
    if (what === "stress" || what === "full") s.stress.marked = 0;
    if (what === "armor" || what === "full") s.armorPips.marked = 0;
    if (what === "hope") s.hope.marked = Math.min(s.hope.max, s.hope.marked + 1);
    markDirty();
    renderStats();
    notify(what === "full" ? "Long rest: fully recovered" : "Rest applied");
  } else if (a === "addexp") {
    s.experiences.push({ name: "", mod: 2 });
    markDirty();
    renderPanel();
  } else if (a === "delexp") {
    s.experiences.splice(Number(el.dataset.i), 1);
    markDirty();
    renderPanel();
  } else if (a === "additem") {
    s.inventory.push({ name: "", qty: 1 });
    markDirty();
    renderPanel();
  } else if (a === "delitem") {
    s.inventory.splice(Number(el.dataset.i), 1);
    markDirty();
    renderPanel();
  } else if (a === "gold") {
    const k = el.dataset.k;
    s.gold[k] = Math.max(0, s.gold[k] + Number(el.dataset.d));
    markDirty();
    renderPanel();
  } else if (a === "addcard") {
    const name = $("#acName").value.trim();
    if (!name) return;
    let zone = el.dataset.zone;
    if (zone === "loadout" && s.cards.filter((c) => c.zone === "loadout").length >= LOADOUT_CAP) {
      zone = "vault";
      notify("Loadout is full — card went to the vault");
    }
    s.cards.push({
      id: uid(),
      name,
      domain: $("#acDomain").value,
      level: $("#acLevel").value.trim(),
      text: $("#acText").value.trim(),
      zone,
    });
    markDirty();
    renderPanel();
  } else if (a === "movecard") {
    const card = s.cards.find((c) => c.id === el.dataset.id);
    if (!card) return;
    if (card.zone === "vault" && s.cards.filter((c) => c.zone === "loadout").length >= LOADOUT_CAP) {
      notify(`Loadout is full (${LOADOUT_CAP} cards)`, "WARNING");
      return;
    }
    card.zone = card.zone === "vault" ? "loadout" : "vault";
    markDirty();
    renderPanel();
  } else if (a === "delcard") {
    const i = s.cards.findIndex((c) => c.id === el.dataset.id);
    if (i >= 0) s.cards.splice(i, 1);
    markDirty();
    renderPanel();
  }
}

function bindStatic() {
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (el) handleAction(el);
  });

  document.addEventListener("input", (e) => {
    const el = e.target;
    const bind = el.dataset.bind;
    if (!bind) return;
    const value = el.dataset.type === "num" ? Number(el.value) || 0 : el.value;
    setPath(sheet(), bind, value);
    markDirty();
  });

  $("#name-input").addEventListener("input", (e) => {
    sheet().name = e.target.value;
    markDirty();
  });
  $("#name-input").addEventListener("change", renderHeader);

  $("#char-select").addEventListener("change", (e) => {
    currentId = e.target.value;
    closeEditor();
    renderAll();
  });

  $("#char-new").addEventListener("click", () => {
    const s = newSheet("New hero");
    root.characters[s.id] = s;
    root.order.push(s.id);
    currentId = s.id;
    closeEditor();
    markDirty();
    renderAll();
  });

  $("#char-del").addEventListener("click", () => {
    const name = sheet().name || "this character";
    if (!window.confirm(`Delete ${name}? This can't be undone.`)) return;
    delete root.characters[currentId];
    root.order = root.order.filter((id) => id !== currentId);
    currentId = null;
    closeEditor();
    ensureCurrent();
    markDirty();
    renderAll();
  });

  bindEditor();
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  const value = await store.read();
  root = value || { characters: {}, order: [] };
  ensureCurrent();
  lastSaved = JSON.stringify(root);
  bindStatic();
  renderAll();
  if (!value) markDirty();
}

if (OBR.isAvailable) {
  OBR.onReady(async () => {
    store.mode = "obr";
    store.onChange(onRemote);
    await boot();
  });
} else {
  $("#mode-banner").classList.remove("hidden");
  boot();
}
