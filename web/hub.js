// SPDX-License-Identifier: GPL-3.0-only
// FM1 Skiff: the FM-1 Firmware Hub's firmwares. Everything but Skiff runs on Joakim Eriksson's FM-1 emulator
// (github.com/joakimeriksson/fm1-emu, MIT), the engine behind the Hub's own player: the whole chip emulated, so any
// update package (.fwsc) runs unchanged. Nothing of either is bundled but the catalog (hub/firmwares.json, from
// fm1-emu @ 59842ca): the engine comes from the emulator's own site the first time a Hub firmware starts, each package
// from its author's or the Hub's site, and both are kept on the device (Cache Storage) so they start offline after.
// In the iOS app the app fetches them itself (/__native/fetch), so no site's CORS settings stand in the way.

export const NATIVE = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.fm1);
export const EMU_SITE = "https://joakimeriksson.github.io/fm1-emu/";
export const HUB = "https://thefirmwarehub.com/";
// a mirror of the Hub's packages, the same file names (github.com/EJTH/fm-mate-thefirmwarehub-mirror)
const MIRROR = "https://raw.githubusercontent.com/EJTH/fm-mate-thefirmwarehub-mirror/main/mirror/fw/";
const CACHE = "fm1-hub-v1";
export const CLOCKS = [60, 80, 100, 120, 160, 200, 240];
export const DEFAULT_MHZ = 100;
// the Hub's kinds of firmware, as its catalog names them
export const KINDS = ["synth", "groove", "drums", "chords", "tracker", "other", "dev"];

// ------------------------------------------------------------------ fetching
// over the app's own fetcher in the iOS app (no CORS), else straight
async function get(url) {
  const r = NATIVE ? await fetch("/__native/fetch?url=" + encodeURIComponent(url), { cache: "no-store" })
                   : await fetch(url, { mode: "cors", cache: "no-cache" });
  if (!r.ok) throw new Error(`${new URL(url).host}: ${r.status}`);
  return r;
}
async function cache() { return caches.open(CACHE); }
// Cache Storage keys are URLs: ours live under __cache/ beside the page (never fetched; only matched)
const url = (key) => new URL("__cache/" + key, location.href).href;
// a file kept on the device under its URL (a key; the response is ours)
async function kept(key) {
  try { const r = await (await cache()).match(url(key)); return r ? new Uint8Array(await r.arrayBuffer()) : null; }
  catch { return null; }
}
async function keep(key, bytes, type = "application/octet-stream") {
  try { await (await cache()).put(url(key), new Response(bytes, { headers: { "content-type": type } })); } catch { /* full */ }
}
async function forget(key) { try { await (await cache()).delete(url(key)); } catch { /* none */ } }

// ------------------------------------------------------------------ the catalog
let catalog = null, hubList = null;
// the Hub's own list, once a session (null offline)
async function hubCatalog() {
  if (hubList === null) {
    try { hubList = (await (await get(HUB + "catalog.json")).json()).firmwares || []; } catch { hubList = false; }
  }
  return hubList || [];
}
const httpsUrl = (u, base) => { try { const x = new URL(u, base); return x.protocol === "https:" ? x.href : null; } catch { return null; } };
export async function loadCatalog() {
  if (catalog) return catalog;
  const own = await (await fetch("hub/firmwares.json")).json();
  let shots = {}, meta = {};
  try { shots = await (await fetch("hub/shots.json")).json(); } catch { /* cards without pictures */ }
  try { meta = (await (await fetch("hub/meta.json")).json()).fw || {}; } catch { /* no kinds or counts */ }
  const list = own.firmwares.filter((f) => f.package || f.installer);
  // the Hub's newer firmwares, not yet in the bundled list (online only; quietly skipped offline)
  const known = new Set(list.flatMap((f) => [f.id, f.hub]).filter(Boolean));
  for (const h of await hubCatalog()) {
    if (!h || typeof h.id !== "string" || known.has(h.id) || own.skipped?.[h.id]) continue;
    const at = h.pkg && httpsUrl(h.pkg, HUB);
    if (!at) continue;
    list.push({ id: h.id, hub: h.id, name: String(h.name || h.id), version: h.version == null ? "" : String(h.version),
                author: String(h.author || ""), about: String(h.what || h.description || h.desc || ""), package: at, untested: true });
  }
  // what the library groups and sorts by: the Hub's live catalog when online, else the copy that came with the app
  const live = new Map((await hubCatalog()).filter((h) => h && typeof h.id === "string").map((h) => [h.id, h]));
  for (const f of list) {
    const h = live.get(f.hub || f.id), m = meta[f.hub || f.id] || {};
    const kind = h ? (Array.isArray(h.kind) ? h.kind[0] : h.kind) : m.k;
    f.kind = KINDS.includes(kind) ? kind : "other";
    f.gen = h ? !!h.generative : !!m.g;
    f.installs = Math.max(0, +(h ? h.installs : m.i) || 0);
    f.week = Math.max(0, +(h ? h.installs7 : m.w) || 0);
    f.added = String((h ? h.added : m.a) || "").slice(0, 10);
    // its project page: the list's own link, or the Hub's owner/name on GitHub (https only, never a script URL)
    f.page = typeof f.repo === "string" && /^https:\/\/github\.com\//.test(f.repo) ? f.repo
           : h && typeof h.repo === "string" && /^[\w.-]+\/[\w.-]+$/.test(h.repo) ? `https://github.com/${h.repo}` : null;
  }
  for (const f of list) {
    f.shot = shots[f.id]?.v ? `${EMU_SITE}shots/${encodeURIComponent(f.id)}.webp?v=${shots[f.id].v}` : null;
    f.search = `${f.name} ${f.author} ${f.about} ${f.id}`.toLowerCase();
  }
  catalog = { list, byId: new Map(list.map((f) => [f.id, f])) };
  return catalog;
}

// ------------------------------------------------------------------ the emulator (engine)
// Its site loads every file under one build's name (?v=<build>, its web/stamp.mjs); the same build's worklet and
// wasm module go together, so they are fetched as a pair and kept as one.
export async function engineCached() {
  return !!(await kept("engine/wasm")) && !!(await kept("engine/worklet"));
}
export async function loadEngine(progress = () => {}) {
  let wasm = await kept("engine/wasm"), worklet = await kept("engine/worklet");
  if (wasm && worklet) return { wasm, worklet: new TextDecoder().decode(worklet) };
  progress("Downloading the FM-1 emulator…");
  const page = await (await get(EMU_SITE)).text();
  const build = (page.match(/\?v=([\w.-]+)/) || [])[1];
  const q = build ? `?v=${build}` : "";
  const [w, js] = await Promise.all([get(`${EMU_SITE}fm1_web.wasm${q}`), get(`${EMU_SITE}worklet.js${q}`)]);
  wasm = new Uint8Array(await w.arrayBuffer());
  const text = await js.text();
  if (!/registerProcessor\(\s*["']fm1["']/.test(text)) throw new Error("the emulator's site changed: no fm1 processor");
  await keep("engine/wasm", wasm, "application/wasm");
  await keep("engine/worklet", new TextEncoder().encode(text), "text/javascript");
  await keep("engine/build", new TextEncoder().encode(build || ""), "text/plain");
  return { wasm, worklet: text };
}
export async function dropEngine() { await forget("engine/wasm"); await forget("engine/worklet"); await forget("engine/build"); }

// ------------------------------------------------------------------ packages
const pkgKey = (f) => `pkg/${encodeURIComponent(f.id)}`;
export async function packageCached(f) { return !!(await kept(pkgKey(f))); }
export async function cachedIds() {
  try {
    const keys = await (await cache()).keys();
    return new Set(keys.map((r) => new URL(r.url).pathname).filter((p) => p.includes("/__cache/pkg/"))
      .map((p) => decodeURIComponent(p.split("/").pop())));
  } catch { return new Set(); }
}
export async function removePackage(f) { await forget(pkgKey(f)); await deleteSave(f.id); }

const MAX_PACKAGE = 16 << 20;
const looksLikePackage = (b) => b.length > 1024 && b.length <= MAX_PACKAGE;
export async function loadPackage(f, progress = () => {}) {
  const have = await kept(pkgKey(f));
  if (have) return have;
  if (f.local || f.byo) throw new Error("that file is no longer on this device; open it again with Open .fwsc…");
  progress(`Downloading ${f.name}…`);
  let bytes = null, err = null;
  const tryUrl = async (u) => {
    if (bytes || !u) return;
    try { const b = new Uint8Array(await (await get(u)).arrayBuffer()); if (looksLikePackage(b)) bytes = b; else err = new Error("not a firmware package"); }
    catch (e) { err = e; }
  };
  const mirror = (u) => (u && u.startsWith(HUB + "fw/") ? MIRROR + u.slice((HUB + "fw/").length) : null);
  if (f.embedded && f.installer) {                  // a package kept inside its installer page, base64
    try {
      const page = await (await get(f.installer)).text();
      const m = page.match(new RegExp(`${f.embedded}\\s*=\\s*["']([A-Za-z0-9+/=]+)["']`));
      if (m) bytes = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
    } catch (e) { err = e; }
  }
  await tryUrl(f.package);
  // the Hub's package of it now (a newer version replaces the old file there), then the mirror's copies of both
  const now = f.hub ? (await hubCatalog()).find((h) => h && h.id === f.hub) : null;
  const nowUrl = now && now.pkg ? httpsUrl(now.pkg, HUB) : null;
  if (nowUrl !== f.package) await tryUrl(nowUrl);
  await tryUrl(mirror(f.package));
  await tryUrl(mirror(nowUrl));
  // the installer page's own package
  if (!bytes && f.installer && !f.embedded) {
    try {
      const page = await (await get(f.installer)).text();
      for (const n of [...page.matchAll(/[\w./-]+\.fwsc/g)].map((m) => m[0]).filter((n) => !/(^|\/)FM-1\.fwsc$/i.test(n)).slice(0, 4))
        await tryUrl(new URL(n, f.installer).href);
    } catch (e) { err = err || e; }
  }
  if (!bytes) throw err || new Error("no package to download");
  if (!looksLikePackage(bytes)) throw new Error("not a firmware package");
  await keep(pkgKey(f), bytes);
  return bytes;
}
// a package from the device's files (M-VAVE's own FM-1.fwsc, an older version, a firmware in progress)
export async function addLocalPackage(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikePackage(bytes)) throw new Error("that isn't an FM-1 update package");
  const id = "local-" + file.name.replace(/\.fwsc$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
  const f = { id, name: file.name.replace(/\.fwsc$/i, ""), version: "", author: "Your file", about: "Opened from this device.", local: true };
  await keep(pkgKey(f), bytes);
  const locals = readLocals();
  locals[id] = f;
  try { localStorage.setItem("fm1-local-packages", JSON.stringify(locals)); } catch { /* the package is kept all the same */ }
  return f;
}
export function readLocals() {
  try { return JSON.parse(localStorage.getItem("fm1-local-packages") || "{}") || {}; } catch { return {}; }
}

// ------------------------------------------------------------------ saves: each firmware's flash, its changed sectors
const DB = "fm1-hub-saves";
function db() {
  return new Promise((res, rej) => {
    const o = indexedDB.open(DB, 1);
    o.onupgradeneeded = () => o.result.createObjectStore("saves");
    o.onsuccess = () => res(o.result);
    o.onerror = () => rej(o.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction("saves", mode), r = fn(t.objectStore("saves"));
    t.oncomplete = () => res(r && r.result);
    t.onerror = () => rej(t.error);
  });
}
export async function readSave(id) { try { return (await tx("readonly", (s) => s.get(id))) || null; } catch { return null; } }
export async function writeSave(id, packed) { try { await tx("readwrite", (s) => s.put(packed, id)); } catch { /* full */ } }
export async function deleteSave(id) { try { await tx("readwrite", (s) => s.delete(id)); } catch { /* none */ } }

// The sectors of `flash` that differ from the package's fresh flash `base`, packed as the emulator restores them
// (fm1_flash_restore: records of a little-endian offset and the 4096-byte sector; fm1-emu web/persistence.js)
export function packChanged(base, flash) {
  const at = [];
  for (let o = 0; o < flash.length; o += 4096) {
    for (let i = o; i < o + 4096; i++) if (base[i] !== flash[i]) { at.push(o); break; }
  }
  const out = new Uint8Array(at.length * 4100), v = new DataView(out.buffer);
  at.forEach((o, i) => { v.setUint32(i * 4100, o, true); out.set(flash.subarray(o, o + 4096), i * 4100 + 4); });
  return out;
}
