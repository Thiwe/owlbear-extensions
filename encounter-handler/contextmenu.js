/* Encounter Tracker — context-menu embed for tokens placed by the
   Encounter Handler. Marks HP/Stress on the token's metadata and keeps
   the stat circles around the token in sync. */

import OBR from "https://esm.sh/@owlbear-rodeo/sdk@3";

const NS = "se.filip.encounter-handler";
const MK = `${NS}/token`;

let tokenId = null;
let state = null;

const $ = (s) => document.querySelector(s);

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fmtSigned(n) {
  return n == null ? "" : n >= 0 ? `+${n}` : `${n}`;
}

function pips(kind, marked, max) {
  return Array.from({ length: max }, (_, i) =>
    `<span class="pip ${kind} ${i < marked ? "on" : ""}"></span>`).join("");
}

function render() {
  const app = $("#app");
  if (!state) {
    app.innerHTML = `<p class="hint">Select an encounter token&hellip;</p>`;
    return;
  }
  const s = state;
  const dead = s.hpMax > 0 && s.hpMarked >= s.hpMax;
  const metaBits = [
    s.difficulty != null ? `Diff ${s.difficulty}` : null,
    s.atk != null ? `ATK ${fmtSigned(s.atk)}` : null,
  ].filter(Boolean).join(" · ");
  app.innerHTML = `
    <div class="top"><b>${esc(s.name)}</b>${dead ? `<span class="dead">defeated</span>` : ""}
      <span class="meta">${esc(metaBits)}</span></div>
    <div class="track">
      <span class="lbl">HP</span>
      <button data-act="hp" data-d="-1">&minus;</button>
      <span class="pips">${pips("hp", s.hpMarked, s.hpMax)}</span>
      <span class="val">${s.hpMarked}/${s.hpMax}</span>
      <button data-act="hp" data-d="1">+</button>
    </div>
    <div class="track">
      <span class="lbl">Stress</span>
      <button data-act="stress" data-d="-1">&minus;</button>
      <span class="pips">${pips("stress", s.stressMarked, s.stressMax)}</span>
      <span class="val">${s.stressMarked}/${s.stressMax}</span>
      <button data-act="stress" data-d="1">+</button>
    </div>
    ${s.major != null && s.severe != null
      ? `<div class="line"><span class="k">Thresholds</span> ${s.major} / ${s.severe}
         <span class="k">&nbsp;&mdash; mark 1 below ${s.major}, 2 from ${s.major}, 3 from ${s.severe}</span></div>`
      : ""}
    ${s.attack ? `<div class="line"><span class="k">Attack</span> ${esc(s.attack)}</div>` : ""}
    ${s.experience ? `<div class="line"><span class="k">Experience</span> ${esc(s.experience)}</div>` : ""}`;
}

async function loadSelection(selection) {
  tokenId = null;
  state = null;
  const ids = selection || (await OBR.player.getSelection()) || [];
  if (ids.length) {
    const items = await OBR.scene.items.getItems(ids);
    const token = items.find((i) => i.metadata?.[MK]?.advId);
    if (token) {
      tokenId = token.id;
      state = token.metadata[MK];
    }
  }
  render();
}

async function bump(kind, delta) {
  if (!tokenId || !state) return;
  const markedKey = `${kind}Marked`;
  const max = state[`${kind}Max`] ?? 0;
  const next = Math.max(0, Math.min(max, (state[markedKey] ?? 0) + delta));
  if (next === state[markedKey]) return;
  state[markedKey] = next;
  render();
  await OBR.scene.items.updateItems([tokenId], (items) => {
    for (const item of items) item.metadata[MK][markedKey] = next;
  });
  const texts = await OBR.scene.items.getItems(
    (i) => i.attachedTo === tokenId && i.metadata?.[MK]?.role === kind,
  );
  if (texts.length) {
    await OBR.scene.items.updateItems(texts.map((t) => t.id), (items) => {
      for (const item of items) item.text.plainText = `${next}/${max}`;
    });
  }
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (btn) bump(btn.dataset.act, Number(btn.dataset.d));
});

OBR.onReady(async () => {
  await loadSelection();
  OBR.player.onChange((player) => loadSelection(player.selection));
});
