import OBR, { buildImageUpload } from "https://esm.sh/@owlbear-rodeo/sdk@3";

/* Formats Owlbear Rodeo accepts (its own importer converts to WebP when
   Storage Saver is on). Anything else in the folder is silently skipped. */
const EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "svg", "avif"]);
const BATCH_MAX = 100;
const BATCH_BYTES = 64 * 1048576;

/* Windows drag-and-drop sometimes leaves File.type blank; Owlbear's
   importer needs a real MIME type to process the image. */
const MIME_BY_EXT = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  avif: "image/avif",
};

let obrMode = false;
let uploading = false;
/* path ("" = top level) -> [{ file, base }] */
const groups = new Map();

const $ = (s) => document.querySelector(s);

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isImage(name) {
  const i = name.lastIndexOf(".");
  return i >= 0 && EXTS.has(name.slice(i + 1).toLowerCase());
}

const baseName = (name) => name.replace(/\.[^.]+$/, "");
const mb = (bytes) => (bytes / 1048576).toFixed(1);

/* Files dropped on this iframe are disk handles that Owlbear's window is
   not allowed to read (cross-process sandboxing denies the upload with a
   "Network Error"). Copy the bytes into memory here — where we DO have
   permission — so Owlbear receives a self-contained file. Also fixes the
   blank MIME types Windows drag-and-drop sometimes produces. */
async function materialize(file) {
  const ext = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
  const type = file.type || MIME_BY_EXT[ext] || "application/octet-stream";
  const buf = await file.arrayBuffer();
  return new File([buf], file.name, { type });
}

/* "/" and very long strings risk tripping Owlbear's name validation */
function assetName(path, base, prefix) {
  const name = prefix && path ? `${path.replaceAll("/", " - ")} - ${base}` : base;
  return name.length > 100 ? `${name.slice(0, 99)}…` : name;
}

function errDetail(err) {
  return (
    (err && err.error && err.error.message) ||
    (err && err.message) ||
    (typeof err === "string" ? err : "Unknown error")
  );
}

/* ------------------------------------------------------------------ */
/* Collecting files                                                    */
/* ------------------------------------------------------------------ */

function ingest(entries) {
  for (const { file, relPath } of entries) {
    if (!isImage(file.name)) continue;
    const list = groups.get(relPath) ?? [];
    if (!groups.has(relPath)) groups.set(relPath, list);
    if (!list.some((f) => f.file.name === file.name && f.file.size === file.size)) {
      list.push({ file, base: baseName(file.name) });
    }
  }
  render();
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
      if (e.isFile) {
        out.push({ file: await entryFile(e), relPath: dirPath });
      } else if (e.isDirectory) {
        await walkDirectory(e, dirPath ? `${dirPath}/${e.name}` : e.name, out);
      }
    }
  }
}

async function handleDrop(dataTransfer) {
  /* getAsEntry must be called synchronously, before any await */
  const entries = [...dataTransfer.items]
    .filter((i) => i.kind === "file")
    .map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry())
    .filter(Boolean);
  const out = [];
  for (const entry of entries) {
    if (entry.isDirectory) await walkDirectory(entry, "", out);
    else if (entry.isFile) out.push({ file: await entryFile(entry), relPath: "" });
  }
  ingest(out);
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

function sortedPaths() {
  return [...groups.keys()].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)));
}

function render() {
  const has = groups.size > 0;
  $("#controls").classList.toggle("hidden", !has);
  $("#footer").classList.toggle("hidden", !has);
  $("#groups").innerHTML = sortedPaths()
    .map((path) => {
      const files = groups.get(path);
      const size = files.reduce((n, f) => n + f.file.size, 0);
      return `<div class="group">
        <label class="check"><input type="checkbox" data-path="${esc(path)}" checked /></label>
        <span class="gname" title="${esc(path || "(top level)")}">${esc(path || "(top level)")}</span>
        <span class="gmeta">${files.length} &middot; ${mb(size)} MB</span>
        <span class="gstatus" data-status="${esc(path)}"></span>
        <button class="gup" data-up="${esc(path)}" title="Upload only this folder — into whatever folder is open in your Asset Manager">&#8613;</button>
      </div>`;
    })
    .join("");
  updateSummary();
}

function selectedPaths() {
  return [...document.querySelectorAll("#groups input[type=checkbox]:checked")].map((el) => el.dataset.path);
}

function updateSummary() {
  const paths = selectedPaths();
  let count = 0;
  let size = 0;
  for (const p of paths) {
    for (const f of groups.get(p) ?? []) {
      count += 1;
      size += f.file.size;
    }
  }
  $("#summary").textContent = count
    ? `${count} image${count === 1 ? "" : "s"} in ${paths.length} folder${paths.length === 1 ? "" : "s"} — ${mb(size)} MB`
    : "Nothing selected";
  $("#upload-btn").disabled = uploading || count === 0;
}

function setStatus(path, text, cls) {
  const el = document.querySelector(`[data-status="${CSS.escape(path)}"]`);
  if (!el) return;
  el.textContent = text;
  el.className = `gstatus ${cls || ""}`;
}

/* ------------------------------------------------------------------ */
/* Upload                                                              */
/* ------------------------------------------------------------------ */

async function uploadPaths(paths) {
  if (!obrMode) {
    window.alert("Open this extension inside Owlbear Rodeo to upload");
    return;
  }
  if (uploading || paths.length === 0) return;
  uploading = true;
  $("#upload-btn").disabled = true;
  const type = $("#type-select").value;
  const prefix = $("#prefix-names").checked;
  let ok = 0;
  let failed = 0;
  const donePaths = [];

  $("#last-error").textContent = "";

  for (const path of paths) {
    const files = groups.get(path) ?? [];
    let done = 0;
    let lastErr = null;
    setStatus(path, "confirm in Owlbear…", "busy");
    let i = 0;
    while (i < files.length) {
      /* chunk by count and by bytes — files are held in memory during upload */
      const chunk = [];
      let bytes = 0;
      while (
        i < files.length &&
        chunk.length < BATCH_MAX &&
        (chunk.length === 0 || bytes + files[i].file.size <= BATCH_BYTES)
      ) {
        chunk.push(files[i]);
        bytes += files[i].file.size;
        i += 1;
      }
      try {
        const uploads = [];
        for (const { file, base } of chunk) {
          uploads.push(
            buildImageUpload(await materialize(file)).name(assetName(path, base, prefix)).build()
          );
        }
        await OBR.assets.uploadImages(uploads, type);
        done += chunk.length;
        setStatus(path, `${done}/${files.length}…`, "busy");
      } catch (err) {
        console.error("Upload failed for folder", path || "(top level)", err);
        lastErr = err;
        break;
      }
      /* breathe between batches so we don't hammer the importer */
      await new Promise((r) => setTimeout(r, 300));
    }
    ok += done;
    if (lastErr) {
      failed += files.length - done;
      setStatus(path, "failed ✕", "bad");
      $("#last-error").textContent = `Owlbear said: ${errDetail(lastErr)}`;
    } else {
      setStatus(path, "done ✓", "ok");
      donePaths.push(path);
    }
  }

  uploading = false;
  /* drop uploaded folders from the list so the next Upload (or the next
     dropped folder) doesn't re-send them; failed ones stay for retry */
  for (const p of donePaths) groups.delete(p);
  render();
  const msg = failed
    ? `Imported ${ok} images — ${failed} failed (see the error under the list)`
    : `Imported ${ok} images`;
  OBR.notification.show(msg, failed ? "WARNING" : "SUCCESS").catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Events + boot                                                       */
/* ------------------------------------------------------------------ */

function bind() {
  const dz = $("#dropzone");

  /* keep drops outside the zone from navigating the popover */
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => e.preventDefault());

  dz.addEventListener("dragover", (e) => {
    e.preventDefault();
    dz.classList.add("over");
  });
  dz.addEventListener("dragleave", () => dz.classList.remove("over"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("over");
    handleDrop(e.dataTransfer);
  });
  dz.addEventListener("click", () => $("#dir-input").click());
  dz.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") $("#dir-input").click();
  });

  $("#dir-input").addEventListener("change", (e) => {
    handlePicked(e.target.files);
    e.target.value = "";
  });

  $("#groups").addEventListener("change", updateSummary);
  $("#groups").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-up]");
    if (btn) uploadPaths([btn.dataset.up]);
  });
  $("#clear-btn").addEventListener("click", () => {
    groups.clear();
    render();
  });
  $("#upload-btn").addEventListener("click", () => uploadPaths(selectedPaths()));
}

/* exposed for testing in a plain browser tab */
window.__ingest = ingest;

if (OBR.isAvailable) {
  OBR.onReady(() => {
    obrMode = true;
  });
} else {
  $("#mode-banner").classList.remove("hidden");
}
bind();
