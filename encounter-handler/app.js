/* Encounter Handler — Daggerheart adversary library for Owlbear Rodeo.
   Imports statblocks from a URL (heartofdaggers.com and similar), a local
   folder of statblock cards, or pasted text, and places tokens with the key
   stats in small circles around them. Library lives in this browser's
   IndexedDB, like the card compendium. */

import OBR, { buildShape, buildText, buildImage } from "https://esm.sh/@owlbear-rodeo/sdk@3";

const NS = "se.filip.encounter-handler";
const MK = `${NS}/token`;

const IMG_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "svg", "avif"]);
const TEXT_EXTS = new Set(["txt", "md"]);
const TYPES = ["Bruiser", "Horde", "Leader", "Minion", "Ranged", "Skulk", "Social", "Solo", "Standard", "Support"];
/* "Very Close" before "Close", "Very Far" before "Far", so alternation matches greedily */
const RANGES = ["Melee", "Very Close", "Very Far", "Close", "Far"];

const TYPE_COLORS = {
  solo: "#a82828", bruiser: "#c05a2b", horde: "#4f7d3a", leader: "#6a3fa0",
  minion: "#8f9a99", ranged: "#2c4a7f", skulk: "#221c33", standard: "#5b6273",
  support: "#3f7d5f", social: "#b8408f",
};

let advs = [];
const urls = new Map();
const openSections = new Set();
let query = "";
let currentId = null;
let obrMode = false;
let saveTimer = null;

const $ = (s) => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function status(msg, isError = false) {
  const el = $("#status");
  el.textContent = msg || "";
  el.classList.toggle("hidden", !msg);
  el.classList.toggle("err", isError);
}

/* ------------------------------------------------------------------ */
/* IndexedDB                                                           */
/* ------------------------------------------------------------------ */

function withDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("encounter-handler", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("adversaries", { keyPath: "id" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function dbPutAll(records) {
  const db = await withDB();
  await new Promise((res, rej) => {
    const tx = db.transaction("adversaries", "readwrite");
    for (const rec of records) tx.objectStore("adversaries").put(rec);
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
  db.close();
}

async function dbAll() {
  const db = await withDB();
  const out = await new Promise((res, rej) => {
    const rq = db.transaction("adversaries").objectStore("adversaries").getAll();
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  db.close();
  return out;
}

async function dbDelete(id) {
  const db = await withDB();
  await new Promise((res, rej) => {
    const rq = db.transaction("adversaries", "readwrite").objectStore("adversaries").delete(id);
    rq.onsuccess = res;
    rq.onerror = () => rej(rq.error);
  });
  db.close();
}

async function dbClear() {
  const db = await withDB();
  await new Promise((res, rej) => {
    const rq = db.transaction("adversaries", "readwrite").objectStore("adversaries").clear();
    rq.onsuccess = res;
    rq.onerror = () => rej(rq.error);
  });
  db.close();
}

/* ------------------------------------------------------------------ */
/* Statblock parsing — plain-text regexes over the standard format,    */
/* so the same parser handles pasted text, .txt files, and web pages   */
/* ------------------------------------------------------------------ */

function newAdversary(patch = {}) {
  return {
    id: uid(),
    name: "Unnamed adversary",
    group: "Adversaries",
    tier: null, type: null, desc: "", motives: "",
    difficulty: null, major: null, severe: null,
    hp: null, stress: null,
    atk: null, atkName: "", atkRange: "", atkDmg: "",
    experience: "",
    features: [],
    image: null,      /* Blob from a folder import */
    imageUrl: null,   /* public URL from a web import */
    source: null,
    ...patch,
  };
}

function titleCase(s) {
  return s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}

const CHROME_RE = /^(©|Copyright|Privacy|Cookies?|Share|Related|Comments?|Leave a|Tags?:|Categor|Navigation|Search|Menu|Home$|About$|Login|Sign)/i;

function parseStatblock(raw) {
  const text = String(raw || "")
    .replace(/ /g, " ")
    .replace(/[–—]/g, "-")
    .replace(/−/g, "-")
    /* markdown emphasis/heading markers (text-mirror fetches return markdown) */
    .replace(/[*`#]/g, "");
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const joined = lines.join("\n");
  const out = {};
  let m;

  if ((m = joined.match(new RegExp(`Tier\\s*(\\d)\\s*(${TYPES.join("|")})`, "i")))) {
    out.tier = Number(m[1]);
    out.type = titleCase(m[2]);
  }
  if ((m = joined.match(/Difficulty:?\s*(\d+)/i))) out.difficulty = Number(m[1]);
  if ((m = joined.match(/Thresholds:?\s*(\d+)\s*\/\s*(\d+)/i))) {
    out.major = Number(m[1]);
    out.severe = Number(m[2]);
  }
  if ((m = joined.match(/\bHP:?\s*(\d+)/i))) out.hp = Number(m[1]);
  if ((m = joined.match(/\bStress:?\s*(\d+)/i))) out.stress = Number(m[1]);

  const atkMatch = joined.match(/\bATK:?\s*([+-]?\s*\d+)/i);
  if (atkMatch) out.atk = Number(atkMatch[1].replace(/\s+/g, ""));

  /* Attack: "Tail Whip: Very Close | 2d8+6 phy" — search after the ATK
     bonus so page chrome before the statblock can't false-match */
  const after = atkMatch ? joined.slice(atkMatch.index) : joined;
  const rm = after.match(new RegExp(`([A-Za-z][\\w'’ -]{1,40}?):\\s*(${RANGES.join("|")})`, "i"));
  if (rm) {
    out.atkName = rm[1].trim();
    out.atkRange = titleCase(rm[2]);
    const rest = after.slice(rm.index + rm[0].length, rm.index + rm[0].length + 90);
    const dm = rest.match(/(\d+\s*d\s*\d+(?:\s*[+-]\s*\d+)?(?:\s*[A-Za-z]+)?|\b\d+\s*(?:phy|mag|physical|magic|direct)[a-z]*)/i);
    if (dm) out.atkDmg = dm[1].replace(/\s+/g, " ").trim();
  }

  if ((m = joined.match(/Experiences?:?\s*([^\n|]+)/i))) {
    const exp = m[1].trim();
    if (exp && !/^(none|-)$/i.test(exp)) out.experience = exp;
  }
  if ((m = joined.match(/Motives?\s*(?:&|and)?\s*Tactics:?\s*([^\n]+)/i))) out.motives = m[1].trim();

  /* Description: the line after "Tier N Type", unless it's the next stat */
  const ti = lines.findIndex((l) => /Tier\s*\d/i.test(l));
  if (ti >= 0 && lines[ti + 1] &&
      !/^(Motives|Difficulty|Thresholds|HP|Stress|ATK|Experience|Features)/i.test(lines[ti + 1])) {
    out.desc = lines[ti + 1];
  }

  /* Name: first line, when it reads like a title rather than a stat */
  if (lines[0] && !/[:|]/.test(lines[0]) && !/Tier\s*\d/i.test(lines[0]) && lines[0].length <= 40) {
    out.name = titleCase(lines[0].toLowerCase());
  }

  /* Features: "Name - Passive: text" lines after a FEATURES heading */
  const fi = lines.findIndex((l) => /^Features:?$/i.test(l));
  if (fi >= 0) {
    const feats = [];
    for (let i = fi + 1; i < lines.length; i++) {
      const line = lines[i];
      if (CHROME_RE.test(line)) break;
      const fm = line.match(/^(.{2,60}?)\s*-\s*(Passive|Action|Reaction)\s*:?\s*(.*)$/i);
      if (fm) {
        feats.push({ name: fm[1].trim(), kind: titleCase(fm[2]), text: fm[3].trim() });
      } else if (feats.length && feats[feats.length - 1].text.length < 600) {
        feats[feats.length - 1].text = `${feats[feats.length - 1].text} ${line}`.trim();
      }
    }
    if (feats.length) out.features = feats;
  }
  return out;
}

function parsedAnything(p) {
  return ["difficulty", "hp", "stress", "atk", "tier"].some((k) => p[k] !== undefined);
}

/* ------------------------------------------------------------------ */
/* URL import — fetch the page (CORS fallback chain), extract text     */
/* ------------------------------------------------------------------ */

function fetchAttempts(url) {
  const encoded = encodeURIComponent(url);
  const attempts = [{ u: url, kind: "html" }];
  /* our Cloudflare worker's /proxy route (not available on github.io) */
  if (!location.hostname.endsWith("github.io")) {
    attempts.push({ u: new URL(`/proxy?url=${encoded}`, location.origin).toString(), kind: "html" });
  }
  attempts.push(
    { u: `https://api.allorigins.win/raw?url=${encoded}`, kind: "html" },
    { u: `https://corsproxy.io/?url=${encoded}`, kind: "html" },
    { u: `https://api.codetabs.com/v1/proxy?quest=${encoded}`, kind: "html" },
    /* text mirror: renders JS-built pages and returns markdown, so it also
       covers sites whose raw HTML carries no statblock */
    { u: `https://r.jina.ai/${url}`, kind: "text" },
  );
  return attempts;
}

function htmlToText(html) {
  const cleaned = html
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|th|td|section|article|blockquote|dt|dd|summary|figcaption)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n");
  const doc = new DOMParser().parseFromString(cleaned, "text/html");
  return doc.body ? doc.body.textContent : "";
}

/* sitewide art we never want as a token: logos, banners, icons */
const BAD_IMG_RE = /logo|banner|header|icon|avatar|favicon|placeholder|og-|opengraph/i;

function cleanTitle(s) {
  return String(s || "").split(/\s*[|•·–—-]\s+/)[0].trim();
}

function pickImage(name, candidates, fallback) {
  const ok = candidates.filter((c) => c.src && !BAD_IMG_RE.test(c.src) && !BAD_IMG_RE.test(c.alt));
  const words = String(name || "").toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const matched = ok.find((c) => words.some((w) => `${c.alt} ${c.src}`.toLowerCase().includes(w)));
  return matched?.src
    || (fallback && !BAD_IMG_RE.test(fallback) ? fallback : null)
    || ok[0]?.src
    || null;
}

function htmlMeta(html, pageUrl) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const og = (p) => doc.querySelector(`meta[property="og:${p}"], meta[name="og:${p}"]`)?.content || null;
  const name = cleanTitle(og("title") || doc.querySelector("h1")?.textContent || doc.title);
  const candidates = [...doc.querySelectorAll("main img, article img, .content img, img")]
    .map((i) => ({ src: i.getAttribute("src") || "", alt: i.getAttribute("alt") || "" }));
  let image = pickImage(name, candidates, og("image"));
  if (image) {
    try { image = new URL(image, pageUrl).toString(); } catch { image = null; }
  }
  return { name, image };
}

/* markdown from the text mirror: "Title: …" header + inline images */
function textMeta(text, pageUrl) {
  const name = cleanTitle((text.match(/^Title:\s*(.+)$/m) || [])[1]);
  const candidates = [...text.matchAll(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g)]
    .map((m) => ({ alt: m[1], src: m[2] }));
  let image = pickImage(name, candidates, null);
  if (image) {
    try { image = new URL(image, pageUrl).toString(); } catch { image = null; }
  }
  return { name, image };
}

async function importFromUrl(url) {
  let parsed = null;
  let meta = null;
  let sawPage = false;
  for (const attempt of fetchAttempts(url)) {
    let body;
    try {
      const res = await fetch(attempt.u, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) continue;
      body = await res.text();
    } catch {
      continue; /* try the next route */
    }
    if (!body || body.length < 100) continue;
    sawPage = true;
    const isHtml = attempt.kind === "html";
    const p = parseStatblock(isHtml ? htmlToText(body) : body);
    if (isHtml && !meta) {
      const m = htmlMeta(body, url);
      if (m.name || m.image) meta = m;
    }
    if (parsedAnything(p)) {
      parsed = p;
      if (!meta && !isHtml) meta = textMeta(body, url);
      break;
    }
  }
  if (!parsed) {
    throw new Error(sawPage
      ? "Fetched the page but couldn't find a statblock on it — paste the text instead"
      : "Couldn't reach that page from the browser (CORS blocked every route) — paste the text instead");
  }
  const adv = newAdversary({
    ...parsed,
    name: meta?.name || parsed.name || "Unnamed adversary",
    imageUrl: meta?.image || null,
    source: url,
    group: "Web imports",
  });
  await dbPutAll([adv]);
  await reload();
  return adv;
}

/* ------------------------------------------------------------------ */
/* Folder import — images become entries; matching .txt/.md files      */
/* (same basename, or the only text file in the folder) fill in stats  */
/* ------------------------------------------------------------------ */

function extOf(name) {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

function baseOf(name) {
  return name.replace(/\.[^.]+$/, "").replace(/^\d{1,3}[ ._-]+/, "").trim();
}

async function ingestFolder(entries) {
  const images = entries.filter((e) => IMG_EXTS.has(extOf(e.file.name)));
  const texts = entries.filter((e) => TEXT_EXTS.has(extOf(e.file.name)));
  const textByKey = new Map();
  for (const t of texts) {
    textByKey.set(`${t.relPath}/${baseOf(t.file.name).toLowerCase()}`, t);
  }

  const records = [];
  const usedTexts = new Set();
  for (const e of images) {
    const base = baseOf(e.file.name);
    const key = `${e.relPath}/${base.toLowerCase()}`;
    const group = e.relPath.split("/").filter(Boolean).pop() || "Adversaries";
    let parsed = {};
    const match = textByKey.get(key);
    if (match) {
      usedTexts.add(match);
      parsed = parseStatblock(await match.file.text());
    }
    records.push(newAdversary({ ...parsed, name: base, group, image: e.file }));
  }
  /* statblock text files without a matching image still become entries */
  for (const t of texts) {
    if (usedTexts.has(t)) continue;
    const parsed = parseStatblock(await t.file.text());
    if (!parsedAnything(parsed)) continue;
    const group = t.relPath.split("/").filter(Boolean).pop() || "Adversaries";
    records.push(newAdversary({ ...parsed, name: parsed.name || baseOf(t.file.name), group }));
  }

  if (records.length === 0) {
    status("Nothing importable found in that folder", true);
    return;
  }
  await dbPutAll(records);
  await reload();
  status(`Imported ${records.length} adversar${records.length === 1 ? "y" : "ies"}`);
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
    if (entry.isDirectory) await walkDirectory(entry, entry.name, out);
    else if (entry.isFile) out.push({ file: await entryFile(entry), relPath: "" });
  }
  await ingestFolder(out);
}

function handlePicked(fileList) {
  const out = [...fileList].map((file) => {
    const parts = (file.webkitRelativePath || file.name).split("/");
    return { file, relPath: parts.slice(0, -1).join("/") };
  });
  ingestFolder(out);
}

/* ------------------------------------------------------------------ */
/* Library rendering                                                   */
/* ------------------------------------------------------------------ */

function imgUrl(adv) {
  if (adv.image) {
    if (!urls.has(adv.id)) urls.set(adv.id, URL.createObjectURL(adv.image));
    return urls.get(adv.id);
  }
  return adv.imageUrl;
}

function typeColor(type) {
  return TYPE_COLORS[String(type || "").toLowerCase()] || "#5b6273";
}

function initials(name) {
  return name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
}

function advRow(a) {
  const u = imgUrl(a);
  const thumb = u
    ? `<img class="thumb" src="${esc(u)}" loading="lazy" alt="" />`
    : `<span class="thumb" style="background:${typeColor(a.type)}">${esc(initials(a.name))}</span>`;
  const chip = a.tier || a.type
    ? `<span class="tierchip" style="background:${typeColor(a.type)}">${a.tier ? `T${esc(a.tier)}` : ""} ${esc(a.type || "")}</span>`
    : "";
  const sub = [
    a.difficulty != null ? `Diff ${a.difficulty}` : null,
    a.hp != null ? `HP ${a.hp}` : null,
    a.stress != null ? `Stress ${a.stress}` : null,
  ].filter(Boolean).join(" · ");
  return `<div class="adv-row" data-adv="${esc(a.id)}">
    ${thumb}
    <span class="alabel">${esc(a.name)}${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</span>
    ${chip}
    <button class="rowadd" data-place="${esc(a.id)}" title="Add token to scene">＋</button>
  </div>`;
}

function advSort(a, b) {
  return (a.tier ?? 99) - (b.tier ?? 99) || a.name.localeCompare(b.name);
}

function render() {
  const has = advs.length > 0;
  $("#empty").classList.toggle("hidden", has);
  $("#footer").classList.toggle("hidden", !has);
  if (has) $("#stats").textContent = `${advs.length} adversar${advs.length === 1 ? "y" : "ies"}`;

  const tree = $("#tree");
  if (!has) {
    tree.innerHTML = "";
    return;
  }

  if (query) {
    const q = query.toLowerCase();
    const hits = advs
      .filter((a) => a.name.toLowerCase().includes(q) || String(a.type || "").toLowerCase().includes(q))
      .sort(advSort)
      .slice(0, 60);
    tree.innerHTML = hits.length
      ? hits.map(advRow).join("")
      : `<p class="hint pad">No adversaries match "${esc(query)}"</p>`;
    return;
  }

  const sections = [...new Set(advs.map((a) => a.group))].sort((a, b) => a.localeCompare(b));
  let html = "";
  for (const section of sections) {
    const inSection = advs.filter((a) => a.group === section).sort(advSort);
    const open = openSections.has(section) || sections.length === 1;
    html += `<div class="sec" data-sec="${esc(section)}">
      <span class="chev">${open ? "▾" : "▸"}</span>${esc(section)}
      <span class="count">${inSection.length}</span>
    </div>`;
    if (open) html += inSection.map(advRow).join("");
  }
  tree.innerHTML = html;
}

/* ------------------------------------------------------------------ */
/* Detail view — the statblock as an editable form                     */
/* ------------------------------------------------------------------ */

const adv = () => advs.find((a) => a.id === currentId);

function featuresText(a) {
  return a.features.map((f) => `${f.name} - ${f.kind}: ${f.text}`).join("\n");
}

function parseFeaturesText(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(.{2,60}?)\s*[-–—]\s*(Passive|Action|Reaction)\s*:?\s*(.*)$/i);
    return m
      ? { name: m[1].trim(), kind: titleCase(m[2]), text: m[3].trim() }
      : { name: line, kind: "", text: "" };
  });
}

function openDetail(id) {
  currentId = id;
  renderDetail();
  $("#detail").classList.remove("hidden");
}

function closeDetail() {
  currentId = null;
  $("#detail").classList.add("hidden");
  render();
}

function renderDetail() {
  const a = adv();
  if (!a) return;
  const u = imgUrl(a);
  const num = (k, v) => `<input class="num" data-bind="${k}" data-type="num" value="${v ?? ""}" inputmode="numeric" />`;
  $("#d-body").innerHTML = `<div class="sb">
    ${u ? `<img class="portrait" src="${esc(u)}" alt="" />` : ""}
    <input class="name" data-bind="name" value="${esc(a.name)}" spellcheck="false" />
    <div class="row">
      <div class="field" style="flex:0 0 64px"><span class="eyebrow">Tier</span>${num("tier", a.tier)}</div>
      <div class="field"><span class="eyebrow">Type</span>
        <select data-bind="type">
          <option value=""></option>
          ${TYPES.map((t) => `<option ${a.type === t ? "selected" : ""}>${t}</option>`).join("")}
        </select></div>
      <div class="field"><span class="eyebrow">Group</span><input data-bind="group" value="${esc(a.group)}" /></div>
    </div>
    ${a.image ? "" : `<div class="field" style="margin-top:6px"><span class="eyebrow">Image URL (token art)</span>
      <input data-bind="imageUrl" value="${esc(a.imageUrl || "")}" placeholder="https://…" spellcheck="false" /></div>`}
    <div class="field" style="margin-top:6px"><span class="eyebrow">Description</span>
      <input data-bind="desc" value="${esc(a.desc)}" /></div>
    <div class="field" style="margin-top:6px"><span class="eyebrow">Motives &amp; tactics</span>
      <input data-bind="motives" value="${esc(a.motives)}" /></div>
    <div class="statline">
      <div class="row">
        <div class="field"><span class="eyebrow">Difficulty</span>${num("difficulty", a.difficulty)}</div>
        <div class="field"><span class="eyebrow">Major</span>${num("major", a.major)}</div>
        <div class="field"><span class="eyebrow">Severe</span>${num("severe", a.severe)}</div>
        <div class="field"><span class="eyebrow">HP</span>${num("hp", a.hp)}</div>
        <div class="field"><span class="eyebrow">Stress</span>${num("stress", a.stress)}</div>
      </div>
      <div class="row">
        <div class="field" style="flex:0 0 60px"><span class="eyebrow">ATK</span>${num("atk", a.atk)}</div>
        <div class="field"><span class="eyebrow">Attack</span><input data-bind="atkName" value="${esc(a.atkName)}" /></div>
        <div class="field"><span class="eyebrow">Range</span>
          <select data-bind="atkRange">
            <option value=""></option>
            ${["Melee", "Very Close", "Close", "Far", "Very Far"].map((r) => `<option ${a.atkRange === r ? "selected" : ""}>${r}</option>`).join("")}
          </select></div>
        <div class="field"><span class="eyebrow">Damage</span><input data-bind="atkDmg" value="${esc(a.atkDmg)}" /></div>
      </div>
      <div class="field" style="margin-top:6px"><span class="eyebrow">Experience</span>
        <input data-bind="experience" value="${esc(a.experience)}" placeholder="Wind Rider +2" /></div>
    </div>
    <div class="field" style="margin-top:8px"><span class="eyebrow">Features — one per line: Name - Passive: text</span>
      <textarea data-bind="featuresText" rows="5" spellcheck="false">${esc(featuresText(a))}</textarea></div>
    <div class="field" style="margin-top:8px"><span class="eyebrow">Paste a statblock to fill the fields</span>
      <textarea id="d-paste" rows="3" spellcheck="false" placeholder="Difficulty: 13 | Thresholds: 14/27 | HP: 10 | Stress: 5&#10;ATK: +4 | Tail Whip: Very Close | 2d8+6 phy"></textarea>
      <div class="row end"><button id="d-parse" class="ghost">Parse into fields</button></div></div>
    ${a.source ? `<p class="hint src">Source: ${esc(a.source)}</p>` : ""}
  </div>`;
}

function saveCurrent() {
  const a = adv();
  if (!a) return;
  clearTimeout(saveTimer);
  /* a is mutated in place, so a late write still persists the newest values */
  saveTimer = setTimeout(() => dbPutAll([a]), 400);
}

/* ------------------------------------------------------------------ */
/* Token building — the statblock as circles around a scene token      */
/* ------------------------------------------------------------------ */

function fmtSigned(n) {
  return n == null ? "" : n >= 0 ? `+${n}` : `${n}`;
}

function attackSummary(a) {
  return [a.atkName, a.atkRange, a.atkDmg].filter(Boolean).join(" · ");
}

/* Downscale a local blob to a small square data URI the whole room can
   render (blob: URLs only exist in this browser). */
function blobToTokenDataUrl(blob) {
  return new Promise((resolve) => {
    const u = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const S = 256;
        const canvas = document.createElement("canvas");
        canvas.width = S;
        canvas.height = S;
        const ctx = canvas.getContext("2d");
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        ctx.beginPath();
        ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, S, S);
        const dataUrl = canvas.toDataURL("image/webp", 0.85);
        resolve(dataUrl.length < 200000 ? dataUrl : null);
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(u);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(u);
      resolve(null);
    };
    img.src = u;
  });
}

function measureImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function badgeItems(tokenId, cx, cy, w, h, fill, label, fontSize, role, name) {
  const shape = buildShape()
    .shapeType("CIRCLE")
    .width(w)
    .height(h)
    .position({ x: cx, y: cy })
    .fillColor(fill)
    .strokeColor("#efe8d8")
    .strokeWidth(Math.max(1, h * 0.05))
    .attachedTo(tokenId)
    .layer("ATTACHMENT")
    .locked(true)
    .disableHit(true)
    .disableAttachmentBehavior(["SCALE", "ROTATION"])
    .name(name)
    .build();
  const text = buildText()
    .textType("PLAIN")
    .plainText(label)
    .position({ x: cx - w / 2, y: cy - h / 2 })
    .width(w)
    .height(h)
    .fontSize(fontSize)
    .fontWeight(700)
    .fillColor("#ffffff")
    .textAlign("CENTER")
    .textAlignVertical("MIDDLE")
    .attachedTo(tokenId)
    .layer("TEXT")
    .locked(true)
    .disableHit(true)
    .disableAttachmentBehavior(["SCALE", "ROTATION"])
    .name(`${name} value`)
    .metadata(role ? { [MK]: { role } } : {})
    .build();
  return [shape, text];
}

async function addToScene(a) {
  if (!obrMode) {
    window.alert("Tokens can only be placed inside Owlbear Rodeo");
    return;
  }
  const dpi = await OBR.scene.grid.getDpi();
  const d = dpi;
  const r = d / 2;

  /* center of the viewport, snapped to the grid, nudged per copy */
  let center = { x: 0, y: 0 };
  try {
    const [w, h] = [await OBR.viewport.getWidth(), await OBR.viewport.getHeight()];
    center = await OBR.viewport.inverseTransformPoint({ x: w / 2, y: h / 2 });
    center = await OBR.scene.grid.snapPosition(center);
  } catch { /* keep origin */ }
  const copies = (await OBR.scene.items.getItems((i) => i.metadata?.[MK]?.advId === a.id && !i.attachedTo)).length;
  const label = copies ? `${a.name} ${copies + 1}` : a.name;
  center = { x: center.x + copies * dpi * 0.4, y: center.y + copies * dpi * 0.2 };

  /* main token: adversary art when available, else a colored circle */
  const color = typeColor(a.type);
  const meta = {
    [MK]: {
      advId: a.id, name: label,
      hpMax: a.hp ?? 0, hpMarked: 0,
      stressMax: a.stress ?? 0, stressMarked: 0,
      difficulty: a.difficulty, major: a.major, severe: a.severe,
      atk: a.atk, attack: attackSummary(a), experience: a.experience,
    },
  };
  let token = null;
  let tokenUrl = a.imageUrl;
  let size = tokenUrl ? await measureImage(tokenUrl) : null;
  if (!size && a.image) {
    tokenUrl = await blobToTokenDataUrl(a.image);
    if (tokenUrl) size = { w: 256, h: 256 };
  }
  if (tokenUrl && size) {
    const mime = tokenUrl.startsWith("data:")
      ? "image/webp"
      : { png: "image/png", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml" }[
          (tokenUrl.split("?")[0].match(/\.(\w+)$/) || [])[1]?.toLowerCase()
        ] || "image/jpeg";
    token = buildImage(
      { width: size.w, height: size.h, url: tokenUrl, mime },
      { dpi: Math.max(size.w, size.h), offset: { x: size.w / 2, y: size.h / 2 } },
    )
      .position(center)
      .layer("CHARACTER")
      .name(label)
      .metadata(meta)
      .build();
  } else {
    token = buildShape()
      .shapeType("CIRCLE")
      .width(d * 0.92)
      .height(d * 0.92)
      .position(center)
      .fillColor(color)
      .strokeColor("#efe8d8")
      .strokeWidth(d * 0.03)
      .layer("CHARACTER")
      .name(label)
      .metadata(meta)
      .build();
  }
  const items = [token];

  if (!tokenUrl) {
    items.push(
      buildText()
        .textType("PLAIN")
        .plainText(initials(a.name))
        .position({ x: center.x - r, y: center.y - r })
        .width(d)
        .height(d)
        .fontSize(d * 0.34)
        .fontWeight(700)
        .fillColor("#ffffff")
        .textAlign("CENTER")
        .textAlignVertical("MIDDLE")
        .attachedTo(token.id)
        .layer("TEXT")
        .locked(true)
        .disableHit(true)
        .disableAttachmentBehavior(["SCALE", "ROTATION"])
        .name(`${label} initials`)
        .build(),
    );
  }

  /* name above the token */
  items.push(
    buildText()
      .textType("PLAIN")
      .plainText(label)
      .position({ x: center.x - d * 1.5, y: center.y - r - d * 0.62 })
      .width(d * 3)
      .height(d * 0.3)
      .fontSize(d * 0.17)
      .fontWeight(700)
      .fillColor("#ffffff")
      .strokeColor("#14101d")
      .strokeWidth(d * 0.012)
      .textAlign("CENTER")
      .textAlignVertical("BOTTOM")
      .attachedTo(token.id)
      .layer("TEXT")
      .locked(true)
      .disableHit(true)
      .disableAttachmentBehavior(["SCALE", "ROTATION"])
      .name(`${label} name`)
      .build(),
  );

  /* small stat circles on the token's rim */
  const b = d * 0.34;
  const font = b * 0.42;
  const smallFont = b * 0.3;
  const rim = r * 1.04;
  if (a.difficulty != null) {
    items.push(...badgeItems(token.id, center.x - rim * 0.72, center.y - rim * 0.72, b, b, "#6a3fa0", String(a.difficulty), font, null, `${label} difficulty`));
  }
  if (a.hp != null) {
    items.push(...badgeItems(token.id, center.x + rim * 0.72, center.y - rim * 0.72, b, b, "#a82828", `0/${a.hp}`, smallFont, "hp", `${label} HP`));
  }
  if (a.atk != null) {
    items.push(...badgeItems(token.id, center.x - rim * 1.05, center.y + rim * 0.3, b, b, "#2c4a7f", fmtSigned(a.atk), font, null, `${label} ATK`));
  }
  if (a.stress != null) {
    items.push(...badgeItems(token.id, center.x + rim * 1.05, center.y + rim * 0.3, b, b, "#b07d10", `0/${a.stress}`, smallFont, "stress", `${label} Stress`));
  }
  if (a.major != null && a.severe != null) {
    items.push(...badgeItems(token.id, center.x, center.y + rim * 1.02, b * 1.9, b * 0.78, "#3a3157", `${a.major}/${a.severe}`, smallFont, null, `${label} thresholds`));
  }

  /* attack + experience pills under the token */
  const pill = (text, y, fill, name) => {
    const w = Math.max(d * 0.9, text.length * smallFont * 0.62 + b * 0.7);
    return badgeItems(token.id, center.x, center.y + y, w, b * 0.72, fill, text, smallFont, null, name);
  };
  const atkText = attackSummary(a);
  if (atkText) items.push(...pill(atkText, r + d * 0.42, "#2c4a7f", `${label} attack`));
  if (a.experience) items.push(...pill(a.experience, r + d * 0.7, "#2f6b45", `${label} experience`));

  await OBR.scene.items.addItems(items);
  OBR.notification.show(`${label} added to the scene`).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Events + boot                                                       */
/* ------------------------------------------------------------------ */

async function reload() {
  advs = await dbAll();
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
  $("#folder-btn").addEventListener("click", () => $("#dir-input").click());
  $("#dir-input").addEventListener("change", (e) => {
    handlePicked(e.target.files);
    e.target.value = "";
  });

  $("#url-fetch").addEventListener("click", async () => {
    const url = $("#url-input").value.trim();
    if (!url) return;
    const btn = $("#url-fetch");
    btn.disabled = true;
    status("Fetching statblock…");
    try {
      const a = await importFromUrl(url);
      $("#url-input").value = "";
      status(`Imported ${a.name}`);
      openDetail(a.id);
    } catch (err) {
      status(err.message || "Import failed", true);
    } finally {
      btn.disabled = false;
    }
  });
  $("#url-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("#url-fetch").click();
  });

  $("#paste-btn").addEventListener("click", () => {
    $("#paste-text").value = "";
    $("#paste").classList.remove("hidden");
    $("#paste-text").focus();
  });
  $("#paste-cancel").addEventListener("click", () => $("#paste").classList.add("hidden"));
  $("#paste-save").addEventListener("click", async () => {
    const parsed = parseStatblock($("#paste-text").value);
    if (!parsedAnything(parsed)) {
      status("Couldn't find any stats in that text", true);
      return;
    }
    const a = newAdversary({ ...parsed, name: parsed.name || "Unnamed adversary", group: "Pasted" });
    await dbPutAll([a]);
    await reload();
    $("#paste").classList.add("hidden");
    openDetail(a.id);
  });

  $("#blank-btn").addEventListener("click", async () => {
    const a = newAdversary();
    await dbPutAll([a]);
    await reload();
    openDetail(a.id);
  });

  $("#clear-btn").addEventListener("click", async () => {
    if (!window.confirm("Remove all adversaries from this browser?")) return;
    await dbClear();
    for (const u of urls.values()) URL.revokeObjectURL(u);
    urls.clear();
    openSections.clear();
    await reload();
  });

  $("#search").addEventListener("input", (e) => {
    query = e.target.value.trim();
    render();
  });

  $("#tree").addEventListener("click", (e) => {
    const place = e.target.closest("[data-place]");
    if (place) {
      const a = advs.find((x) => x.id === place.dataset.place);
      if (a) addToScene(a).catch((err) => status(err.message || "Couldn't place the token", true));
      return;
    }
    const sec = e.target.closest("[data-sec]");
    if (sec) {
      const s = sec.dataset.sec;
      openSections.has(s) ? openSections.delete(s) : openSections.add(s);
      render();
      return;
    }
    const row = e.target.closest("[data-adv]");
    if (row) openDetail(row.dataset.adv);
  });

  /* detail view */
  $("#d-back").addEventListener("click", closeDetail);
  $("#d-add").addEventListener("click", () => {
    const a = adv();
    if (a) addToScene(a).catch((err) => status(err.message || "Couldn't place the token", true));
  });
  $("#d-del").addEventListener("click", async () => {
    const a = adv();
    if (!a || !window.confirm(`Delete ${a.name}?`)) return;
    await dbDelete(a.id);
    if (urls.has(a.id)) {
      URL.revokeObjectURL(urls.get(a.id));
      urls.delete(a.id);
    }
    await reload();
    closeDetail();
  });
  $("#d-body").addEventListener("input", (e) => {
    const a = adv();
    const bindKey = e.target.dataset.bind;
    if (!a || !bindKey) return;
    if (bindKey === "featuresText") {
      a.features = parseFeaturesText(e.target.value);
    } else if (e.target.dataset.type === "num") {
      a[bindKey] = e.target.value.trim() === "" ? null : Number(e.target.value) || 0;
    } else {
      a[bindKey] = e.target.value;
    }
    saveCurrent();
  });
  document.addEventListener("click", (e) => {
    if (e.target.id === "d-parse") {
      const a = adv();
      const parsed = parseStatblock($("#d-paste").value);
      if (!a || !parsedAnything(parsed)) {
        status("Couldn't find any stats in that text", true);
        return;
      }
      delete parsed.name; /* keep the entry's name */
      Object.assign(a, parsed);
      dbPutAll([a]);
      renderDetail();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("#paste").classList.contains("hidden")) $("#paste").classList.add("hidden");
    else if (!$("#detail").classList.contains("hidden")) closeDetail();
  });
}

/* exposed for testing in a plain browser tab */
window.__parse = parseStatblock;
window.__ingest = ingestFolder;

bind();
if (OBR.isAvailable) {
  OBR.onReady(() => {
    obrMode = true;
    reload();
  });
} else {
  $("#mode-banner").classList.remove("hidden");
  reload();
}
