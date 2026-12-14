// SPDX-License-Identifier: GPL-3.0-only
// FM1 Skiff: an iPad-first front end for Skiff's browser build (GPL-3.0, illuminus5 /
// Hügelton Instruments; here its high-resolution build, skiff-hd.wasm, run by engine.js). The control map follows Skiff's web/panel.js; the input and light handling follows its
// web/emu/index.html. Runs the same in the iOS app (FM1Skiff.swiftpm, which serves these files from the app bundle)
// and in Safari as an installable web app.

import * as Hub from "./hub.js";
import { makeUpscaler } from "./upscale.js";

// ------------------------------------------------------------------ the FM-1's controls (Skiff's panel.c)
const B = { FX: 0, SEL: 1, ENV: 2, LFO: 3, EDIT: 4, GLO: 5, HOME: 6, SAVE: 7, ARP: 8, SEQ: 9, PLAY: 10, REC: 11, "OCT-": 12, "OCT+": 13 };
const PLAY_GREEN = 14;
const EN = { SELECT: 0, ALGORITHM: 1, PRESETS: 2, "KNOB 1": 3, "KNOB 2": 4, "KNOB 3": 5, "KNOB 4": 6 };
const ROW1 = ["FX", "SEL", "ENV", "LFO", "EDIT", "GLO"], ROW2 = ["HOME", "SAVE", "ARP", "SEQ", "PLAY", "REC"];
// the 27 keys F3..G5: key k = k semitones above F3; two rows as on the unit
const WHITE = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23, 24, 26];
const BLACK = [1, 3, 5, 8, 10, 13, 15, 17, 20, 22, 25];
const BLACK_AFTER = [0, 1, 2, 4, 5, 7, 8, 9, 11, 12, 14];
const NOTE = ["F", "F♯", "G", "G♯", "A", "A♯", "B", "C", "C♯", "D", "D♯", "E"];
const keyName = (k) => NOTE[k % 12] + (3 + Math.floor((k + 5) / 12));
const PAD_FIRST = 7;                                 // the first C
const GM_PADS = ["KICK", "RIM", "SNARE", "CLAP", "SNARE 2", "LO TOM", "CL HAT", "TOM", "PED HAT", "TOM", "OP HAT",
                 "MID TOM", "HI TOM", "CRASH", "HI TOM", "RIDE"];

const NATIVE = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.fm1);
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const STORE = "skiff-emu-flash";            // the same key as Skiff's own Try page
const PREFS = "fm1-skiff-prefs";
const $ = (id) => document.getElementById(id);
const stage = $("stage");

let node = null, ac = null, btnMask = 0, keyMask = 0, masterValue = 700, lastLeds = [0, 0, 0, 0, 0];
const prefs = Object.assign({ speed: "normal", notes: false, master: 700, screen: "sharp" }, readJSON(localStorage.getItem(PREFS)));
masterValue = clamp(prefs.master | 0, 0, 1023);
// Two engines behind one panel: "skiff" (Skiff's own build, engine.js) takes the panel's state as Skiff's web build
// does; "emu" (the FM-1 emulator, for every other firmware: hub.js) takes the matrix's keys one by one, its encoders
// by number, MASTER as the pot, MIDI as bytes (fm1-emu web/worklet.js). send() speaks Skiff's and translates.
let engine = "skiff";
const EMU_ENC = { 0: 0, 1: 1, 2: 6, 3: 2, 4: 3, 5: 4, 6: 5 };   // our roles (Skiff's) -> the emulator's matrix encoders
const emuBtn = (bit) => (bit < 12 ? bit + 2 : bit - 12);       // FX..REC are 2..13, OCT- OCT+ 0 1
let emuBtns = 0, emuKeys = 0;
const downAt = new Map();
function emuKey(id, down) {
  // a tap shorter than the firmware's debounce would be lost: hold it for 40 ms at least
  if (down) { downAt.set(id, performance.now()); node.port.postMessage({ type: "key", id, down: true }); return; }
  const held = performance.now() - (downAt.get(id) || 0), n = node;
  const up = () => { if (n === node) n.port.postMessage({ type: "key", id, down: false }); };
  if (held < 40) setTimeout(up, 40 - held); else up();
}
const send = (m) => {
  if (!node) return;
  if (engine === "skiff") { node.port.postMessage(m); return; }
  if (m.type === "buttons") {
    for (let b = 0, d = m.mask ^ emuBtns; b < 14; b++) if (d & (1 << b)) emuKey(emuBtn(b), !!(m.mask & (1 << b)));
    emuBtns = m.mask;
  } else if (m.type === "keys") {
    for (let k = 0, d = m.mask ^ emuKeys; k < 27; k++) if (d & (1 << k)) emuKey(14 + k, !!(m.mask & (1 << k)));
    emuKeys = m.mask;
  } else if (m.type === "enc") node.port.postMessage({ type: "enc", enc: EMU_ENC[m.role], clicks: m.n });
  else if (m.type === "master") node.port.postMessage({ type: "pot", value: m.value });
  else if (m.type === "midi") {
    const t = m.data[0] & 0xF0;
    node.port.postMessage({ type: "midi", bytes: t === 0xC0 || t === 0xD0 ? m.data.slice(0, 2) : m.data });
  }
};

function readJSON(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function savePrefs() { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* private mode */ } }

// ------------------------------------------------------------------ fitting the stage to the window
// inside the safe area: the status bar, the home indicator and the rounded corners stay clear of the panel (iPadOS
// blurs whatever lies under its status bar)
// The panel (the stage) is drawn at a fixed design size and scaled into the space above the keyboard; the keyboard
// (the dock) spans the width, as tall as the player drags it: a share of the height, at most half
// (the smallest layouts: the rows give up height first, the screen with them, before everything is drawn smaller)
const DESIGN = { landscape: [1133, 452], portrait: [744, 777] };
const KEYS = { landscape: { def: 0.25, min: 0.17 }, portrait: { def: 0.18, min: 0.12 }, max: 0.5 };
const dock = $("dock");
// the play surface: the FM-1's keys, or 16 drum pads (bigger by default); each keeps its own size, upright and across
const PADS_DEF = { landscape: 0.42, portrait: 0.38 };
const surface = () => (prefs.surface === "pads" ? "pads" : "keys");
const shareKey = (mode) => (surface() === "pads" ? `pads-${mode}` : mode);
const defShare = (mode) => (surface() === "pads" ? PADS_DEF[mode] : KEYS[mode].def);
const keysShare = (mode) => clamp(+(prefs.keys && prefs.keys[shareKey(mode)]) || defShare(mode), KEYS[mode].min, KEYS.max);
let bedW = 1100, bedH = 150;                       // the keys' (or pads') area, for the pads' grid
let fitMode = "landscape", fitH = 744;
const TOP_CLEAR = 34;   // points below the reported top inset that iPadOS still blurs (its status bar, window controls)
let screenReady = false;                            // fitScreen (below) once the screen's canvas is set up
const probe = document.createElement("div");
probe.className = "safe-probe";
document.body.appendChild(probe);
function fit(live = false) {
  const cs = getComputedStyle(probe);
  const [t, r, b, l] = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"].map((k) => parseFloat(cs[k]) || 0);
  // the body runs edge to edge, under the status bar and the home indicator; only its controls keep to the safe area
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = vw - l - r, h = vh - t - b;
  const mode = h > w * 1.08 ? "portrait" : "landscape";     // the window's: the keyboard's size is kept for each
  fitMode = mode;
  fitH = h;
  const keysH = Math.round(h * keysShare(mode)), gap = 6;
  // iPadOS blurs the strip under its status bar and window controls well below the inset it reports (or reports
  // none): the controls start below that strip, the orange runs up to the edge behind it
  const clear = IOS ? Math.max(t + TOP_CLEAR, TOP_CLEAR + 22) : t;
  const stageH = vh - b - keysH - gap, above = stageH - clear;
  // the panel's own layout follows the space left above the keys: side by side once it is wider than tall
  const layout = above > w * 0.85 ? "portrait" : "landscape";
  if (!stage.classList.contains(layout)) { stage.classList.remove("landscape", "portrait"); stage.classList.add(layout); }
  // the panel fills the whole width and all the height above the keys: scaled so its smallest layout fits, then as
  // wide and tall as the space is at that scale; the screen takes what height it can, the side columns (or rows) the rest
  const [dw, dh] = DESIGN[layout], s = Math.min(w / dw, above / dh);
  const W = vw / s, H = stageH / s, inner = above / s - 36;
  const S = layout === "landscape" ? Math.min(inner, w / s - 40 - 36 - 196 - 385)
                                 : Math.min(inner - (104 + 112 + 129 + 56 + 40), w / s - 100, 760);
  stage.style.setProperty("--lift", `${clear / s}px`);
  stage.style.setProperty("--sl", `${l / s}px`);
  stage.style.setProperty("--sr", `${r / s}px`);
  stage.style.setProperty("--sw", `${Math.floor(Math.max(S, 300))}px`);
  Object.assign(stage.style, { left: "0px", top: "0px", width: `${W}px`, height: `${H}px`, transform: `scale(${s})` });
  Object.assign(dock.style, { left: "0px", top: `${vh - b - keysH}px`, width: `${vw}px`, height: `${keysH + b}px`,
                              padding: `16px ${16 + r}px ${14 + b}px ${16 + l}px` });
  bedW = vw - l - r - 32; bedH = keysH - 30;
  if (screenReady) layoutSurface();
  if (screenReady && !live) fitScreen();
}
addEventListener("resize", fit);
addEventListener("orientationchange", () => setTimeout(fit, 60));
if (window.visualViewport) visualViewport.addEventListener("resize", fit);
fit();

// iOS: no magnifier (loupe), text selection, callout or double-tap zoom while playing; pointer events still come
for (const t of ["touchstart", "touchmove"]) for (const part of [stage, dock])
  part.addEventListener(t, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });

// the keyboard's handle: drag up for bigger keys (the panel shrinks to fit), down for smaller; double-tap: as it was
const grip = $("grip");
function setKeys(share, live) {
  prefs.keys = Object.assign({}, prefs.keys, { [shareKey(fitMode)]: clamp(share, KEYS[fitMode].min, KEYS.max) });
  grip.setAttribute("aria-valuenow", Math.round(100 * keysShare(fitMode)));
  fit(live);
  if (!live) savePrefs();
}
let gripDrag = null, gripTap = 0;
grip.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  try { grip.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
  gripDrag = { id: e.pointerId, y: e.clientY, share: keysShare(fitMode), moved: false };
  grip.classList.add("drag");
});
grip.addEventListener("pointermove", (e) => {
  if (!gripDrag || e.pointerId !== gripDrag.id) return;
  const dy = gripDrag.y - e.clientY;
  if (Math.abs(dy) > 3) gripDrag.moved = true;
  if (gripDrag.moved) setKeys(gripDrag.share + dy / fitH, true);
});
const gripEnd = (e) => {
  if (!gripDrag || e.pointerId !== gripDrag.id) return;
  const moved = gripDrag.moved;
  gripDrag = null;
  grip.classList.remove("drag");
  if (moved) { setKeys(keysShare(fitMode), false); gripTap = 0; return; }
  const now = e.timeStamp;
  if (e.type === "pointerup" && now - gripTap < 350) { gripTap = 0; setKeys(defShare(fitMode), false); }
  else gripTap = now;
};
for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) grip.addEventListener(t, gripEnd);
grip.addEventListener("keydown", (e) => {
  const d = { ArrowUp: 0.02, ArrowDown: -0.02 }[e.key];
  if (d) { e.preventDefault(); setKeys(keysShare(fitMode) + d, false); }
});
grip.setAttribute("aria-valuenow", Math.round(100 * keysShare(fitMode)));
const inSheet = (e) => { const n = e.target && (e.target.nodeType === 3 ? e.target.parentNode : e.target); return !!(n && n.closest && n.closest(".sheet")); };
document.addEventListener("selectstart", (e) => { if (!inSheet(e)) e.preventDefault(); });
document.addEventListener("contextmenu", (e) => { if (!inSheet(e)) e.preventDefault(); });
for (const t of ["gesturestart", "gesturechange", "dblclick"]) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });

// ------------------------------------------------------------------ building the panel
const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
};
// the same with text (anything from the catalog or the network: never as markup)
const elt = (tag, cls, parent, text) => { const e = el(tag, cls, parent); if (text !== undefined) e.textContent = text; return e; };

// line icons, 24 x 24, drawn in the label's colour
const ICON = {
  FX: '<path d="M12 3l1.8 4.6 4.7 1.9-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.9z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  SEL: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="M3.5 9.5L6 12l-2.5 2.5"/>',
  ENV: '<path d="M2 20L7 5l4 7h6l5 8"/>',
  LFO: '<path d="M2 12c2.5-8.5 7.5-8.5 10 0s7.5 8.5 10 0"/>',
  EDIT: '<path d="M6 3v18M12 3v18M18 3v18"/><circle cx="6" cy="15" r="2.4" fill="currentColor"/><circle cx="12" cy="8" r="2.4" fill="currentColor"/><circle cx="18" cy="13" r="2.4" fill="currentColor"/>',
  GLO: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3.4 3.2 14.6 0 18M12 3c-3.2 3.4-3.2 14.6 0 18"/>',
  HOME: '<path d="M3 11l9-7.5 9 7.5"/><path d="M5.5 9.5V20.5h13V9.5"/><path d="M10 20.5v-5.5h4v5.5"/>',
  SAVE: '<path d="M5 3.5h11l3.5 3.5v13.5h-14.5z"/><path d="M8.5 3.5v5h7v-5M8 20.5v-6.5h8.5v6.5"/>',
  ARP: '<circle cx="4.5" cy="18.5" r="2" fill="currentColor"/><circle cx="9.5" cy="14" r="2" fill="currentColor"/><circle cx="14.5" cy="9.5" r="2" fill="currentColor"/><circle cx="19.5" cy="5" r="2" fill="currentColor"/>',
  SEQ: '<rect x="3" y="5" width="4" height="5" rx="1"/><rect x="10" y="5" width="4" height="5" rx="1" fill="currentColor"/><rect x="17" y="5" width="4" height="5" rx="1"/><rect x="3" y="14" width="4" height="5" rx="1" fill="currentColor"/><rect x="10" y="14" width="4" height="5" rx="1"/><rect x="17" y="14" width="4" height="5" rx="1" fill="currentColor"/>',
  PLAY: '<path d="M3.5 5.5l8 6.5-8 6.5z" fill="currentColor"/><rect x="14.5" y="6.5" width="6.5" height="11" rx="1.2" fill="currentColor"/>',
  REC: '<circle cx="12" cy="12" r="6.5" fill="currentColor"/>',
  "OCT-": '<path d="M15 5l-7 7 7 7"/>',
  "OCT+": '<path d="M9 5l7 7-7 7"/>',
  MASTER: '<path d="M3.5 9h4l5-4.5v15l-5-4.5h-4z" fill="currentColor"/><path d="M16 8.5a5 5 0 010 7M18.8 5.8a8.8 8.8 0 010 12.4"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

const knobs = {};                                   // name -> {el, cap, val, role, angle}
function makeKnob(parent, name) {
  const k = el("div", "knob" + (name === "MASTER" ? " master" : ""), parent);
  k.tabIndex = 0;
  k.setAttribute("role", "slider");
  k.setAttribute("aria-label", name);
  el("span", "name", k, (ICON[name] ? icon(name) : "") + name);
  const ring = el("div", "ring", k), cap = el("div", "cap", ring), val = el("span", "val", k);
  const role = name === "MASTER" ? "master" : EN[name];
  const K = knobs[name] = { el: k, cap, val, role, angle: 0, name };
  if (name === "MASTER") K.angle = -135 + 270 * masterValue / 1023;
  drawKnob(K);
  bindKnob(K);
}
["MASTER", "SELECT", "PRESETS", "ALGORITHM"].forEach((n) => makeKnob(document.querySelector(".knobs-a"), n));
["KNOB 1", "KNOB 2", "KNOB 3", "KNOB 4"].forEach((n) => makeKnob(document.querySelector(".knobs-b"), n));

const buttons = [];                                 // {el, bit}
function makeButton(parent, name, sub) {
  const b = el("button", "btn" + (name === "REC" ? " rec" : ""), parent);
  b.type = "button";
  b.insertAdjacentHTML("beforeend", icon(name));
  el("span", "lbl", b, name);
  if (sub) el("span", "sub", b, sub);
  b.setAttribute("aria-label", sub ? `${name} / ${sub}` : name);
  const btn = { el: b, bit: B[name] };
  buttons.push(btn);
  bindButton(btn);
}
const grid = document.querySelector(".grid");
ROW1.forEach((n) => makeButton(grid, n));
ROW2.forEach((n) => makeButton(grid, n, n === "PLAY" ? "STOP" : ""));
makeButton($("octBtns"), "OCT-");
makeButton($("octBtns"), "OCT+");

const keybed = $("keybed"), keys = [];
const PITCH = 100 / 16;
function makeKey(k, centre, row) {
  const d = el("div", `key ${row}` + (k % 12 === 7 ? " c" : ""), keybed);
  d.dataset.key = k;
  d.style.left = d.dataset.l = `${centre - PITCH / 2}%`;
  d.style.width = d.dataset.w = `${PITCH}%`;
  const cap = el("div", "cap", d);
  el("div", "slit", cap);
  if (k >= PAD_FIRST && k < PAD_FIRST + 16) el("span", "pad-name", cap, GM_PADS[k - PAD_FIRST]);
  el("span", "note", d, keyName(k));
  keys[k] = d;
}
WHITE.forEach((k, i) => makeKey(k, (i + 0.5) * PITCH, "white"));
BLACK_AFTER.forEach((a, j) => makeKey(BLACK[j], (a + 1) * PITCH, "black"));

// Drum pads: the same 16 keys from the first C, laid out as a pad grid, first pad at the bottom left. On a DRUM or
// DRUM-X track that C is the General MIDI kick, so the pads play the GM pad map (36-51) as pad controllers do;
// on any other track they play notes. The grid takes the shape that keeps the pads squarest: 8 x 2 or 4 x 4.
let padCols = -1;
function layoutSurface() {
  const pads = surface() === "pads";
  const squareness = (c) => Math.abs(Math.log((bedW / c) / (bedH / (16 / c))));
  const cols = !pads ? 0 : squareness(8) <= squareness(4) ? 8 : 4;
  if (cols === padCols) return;
  padCols = cols;
  keybed.classList.toggle("pads", pads);
  keybed.style.setProperty("--pad-cols", cols);
  keys.forEach((d, k) => {
    const i = k - PAD_FIRST;
    if (!pads) {
      d.classList.remove("off");
      Object.assign(d.style, { left: d.dataset.l, width: d.dataset.w, top: "", height: "" });
      return;
    }
    d.classList.toggle("off", i < 0 || i >= 16);
    if (i < 0 || i >= 16) return;
    const rows = 16 / cols, c = i % cols, r = Math.floor(i / cols);
    Object.assign(d.style, { left: `${(100 * c) / cols}%`, width: `${100 / cols}%`,
                             top: `${(100 * (rows - 1 - r)) / rows}%`, height: `${100 / rows}%` });
  });
}

// ------------------------------------------------------------------ input: buttons
const btnBy = new Map(), keyBy = new Map();         // pointer / key code -> button bit or key index
function syncButtons(redraw) {
  let m = 0;
  for (const b of btnBy.values()) m |= 1 << b;
  if (m !== btnMask) { btnMask = m; send({ type: "buttons", mask: m }); }
  else if (!redraw) return;
  for (const b of buttons) {
    const on = !!(m & (1 << b.bit));
    b.el.classList.toggle("held", on);
    b.el.setAttribute("aria-pressed", on);
  }
}
function bindButton(b) {
  b.el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try { b.el.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    btnBy.set("p" + e.pointerId, b.bit);
    syncButtons();
  });
  const up = (e) => { if (btnBy.delete("p" + e.pointerId)) syncButtons(); };
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) b.el.addEventListener(t, up);
  b.el.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && !e.repeat) { btnBy.set("f" + b.bit, b.bit); syncButtons(); e.preventDefault(); e.stopPropagation(); }
  });
  b.el.addEventListener("keyup", () => { if (btnBy.delete("f" + b.bit)) syncButtons(); });
  b.el.addEventListener("contextmenu", (e) => e.preventDefault());
}

// ------------------------------------------------------------------ input: keys (slide between them, many fingers)
function syncKeys(redraw) {
  let m = 0;
  for (const k of keyBy.values()) m |= 1 << k;
  if (m !== keyMask) { keyMask = m; send({ type: "keys", mask: m }); }
  else if (!redraw) return;
  keys.forEach((d, i) => d.classList.toggle("held", !!(m & (1 << i))));
}
function keyAt(x, y) {
  const t = document.elementFromPoint(x, y), d = t && t.closest && t.closest(".key");
  return d && keybed.contains(d) ? +d.dataset.key : -1;
}
const keyPtrs = new Set();                          // pointers that went down on the keys
keybed.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  try { keybed.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
  keyPtrs.add(e.pointerId);
  const k = keyAt(e.clientX, e.clientY);
  if (k >= 0) { keyBy.set("p" + e.pointerId, k); syncKeys(); }
});
keybed.addEventListener("pointermove", (e) => {                // a finger sliding along the keys plays each one
  if (!keyPtrs.has(e.pointerId) || padCols > 0) return;     // pads: each strike its own, no sliding along
  const id = "p" + e.pointerId, k = keyAt(e.clientX, e.clientY);
  if (k < 0) { if (keyBy.delete(id)) syncKeys(); }
  else if (keyBy.get(id) !== k) { keyBy.set(id, k); syncKeys(); }
});
const keyUp = (e) => { keyPtrs.delete(e.pointerId); if (keyBy.delete("p" + e.pointerId)) syncKeys(); };
for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) keybed.addEventListener(t, keyUp);
keybed.addEventListener("contextmenu", (e) => e.preventDefault());

// ------------------------------------------------------------------ input: knobs (endless encoders, MASTER a pot)
const SPEED = { slow: 14, normal: 9, fast: 5 };      // points of drag per detent
function drawKnob(K) {
  K.cap.style.setProperty("--a", `${K.angle}deg`);
  if (K.role === "master") {
    K.val.textContent = Math.round(masterValue / 10.23) + "%";
    K.el.setAttribute("aria-valuenow", masterValue);
    K.el.style.setProperty("--lvl", `${270 * masterValue / 1023}deg`);
  }
}
function turn(K, n) {
  if (!n) return;
  if (K.role === "master") {
    masterValue = clamp(masterValue + n * 16, 0, 1023);
    K.angle = -135 + 270 * masterValue / 1023;
    send({ type: "master", value: masterValue });
    prefs.master = masterValue;
    clearTimeout(turn.t);
    turn.t = setTimeout(savePrefs, 400);
  } else {
    K.angle = (K.angle + n * 18) % 360;                // 20 detents a turn
    send({ type: "enc", role: K.role, n });
  }
  drawKnob(K);
}
function bindKnob(K) {
  let drag = null, wheel = 0, fade = 0;
  const active = (on) => {
    clearTimeout(fade);
    if (on) K.el.classList.add("active");
    else fade = setTimeout(() => K.el.classList.remove("active"), 500);
  };
  K.el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try { K.el.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, acc: 0 };
    active(true);
  });
  K.el.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const scale = stageScale();
    drag.acc += ((drag.y - e.clientY) + (e.clientX - drag.x)) / scale;   // up or right turns clockwise
    drag.x = e.clientX;
    drag.y = e.clientY;
    const step = K.role === "master" ? Math.max(2, SPEED[prefs.speed] / 3) : SPEED[prefs.speed];
    const n = Math.trunc(drag.acc / step);
    if (n) { drag.acc -= n * step; turn(K, n); }
  });
  const end = (e) => { if (drag && e.pointerId === drag.id) { drag = null; active(false); } };
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) K.el.addEventListener(t, end);
  K.el.addEventListener("wheel", (e) => {
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    active(true); active(false);
    if (Math.abs(dy) >= 50) { turn(K, dy < 0 ? 1 : -1); wheel = 0; return; }
    wheel -= dy;
    const n = Math.trunc(wheel / 25);
    if (n) { wheel -= n * 25; turn(K, n); }
  }, { passive: false });
  K.el.addEventListener("keydown", (e) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (d) { turn(K, d); e.preventDefault(); e.stopPropagation(); }
  });
}
function stageScale() {
  const m = /scale\(([\d.]+)\)/.exec(stage.style.transform);
  return m ? +m[1] : 1;
}

// ------------------------------------------------------------------ input: a hardware keyboard
// Skiff's own map: F3..A#4 on the Z (white) and S (black) rows, B4..G5 on Q..O, the twelve buttons on the number
// row in the panel's order, [ ] OCT, the arrows turn SELECT and ALGORITHM
const KEYMAP = {};
["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash"].forEach((c, i) => KEYMAP[c] = { key: WHITE[i] });
[["KeyS", 1], ["KeyD", 3], ["KeyF", 5], ["KeyH", 8], ["KeyJ", 10], ["KeyL", 13], ["Semicolon", 15], ["Quote", 17]].forEach(([c, k]) => KEYMAP[c] = { key: k });
["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO"].forEach((c, i) => KEYMAP[c] = { key: 18 + i });
["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal"]
  .forEach((c, i) => KEYMAP[c] = { btn: B[[...ROW1, ...ROW2][i]] });
Object.assign(KEYMAP, { BracketLeft: { btn: B["OCT-"] }, BracketRight: { btn: B["OCT+"] } });
const ARROWS = { ArrowUp: ["SELECT", 1], ArrowDown: ["SELECT", -1], ArrowRight: ["ALGORITHM", 1], ArrowLeft: ["ALGORITHM", -1] };
const typing = (e) => !!(e.target && e.target.closest && e.target.closest("input, textarea, select, [contenteditable]"));
addEventListener("keydown", (e) => {
  // never while typing (the library's search) or while a sheet (the menu, the library) is open
  if (!node || e.metaKey || e.ctrlKey || e.altKey || typing(e) || !$("sheetBack").hidden || !$("libBack").hidden) return;
  if (e.target.closest && e.target.closest(".knob")) return;
  if (ARROWS[e.code]) { const [n, d] = ARROWS[e.code]; turn(knobs[n], d); e.preventDefault(); return; }
  const m = KEYMAP[e.code];
  if (!m) return;
  e.preventDefault();
  if (e.repeat) return;
  if (m.key !== undefined) { keyBy.set("k" + e.code, m.key); syncKeys(); }
  else { btnBy.set("k" + e.code, m.btn); syncButtons(); }
});
addEventListener("keyup", (e) => {
  const id = "k" + e.code;
  if (keyBy.delete(id)) syncKeys();
  if (btnBy.delete(id)) syncButtons();
});
function releaseAll() {
  keyPtrs.clear();
  btnBy.clear();
  keyBy.clear();
  syncButtons(true);
  syncKeys(true);
}
addEventListener("blur", releaseAll);

// ------------------------------------------------------------------ the screen and the lights
// Sharp (HD): the engine's high-resolution picture at a whole multiple of 240 near the screen's size in device pixels,
// only the rectangles that change; Original pixels: the unit's 240 x 240, each pixel a sharp square
const canvas = $("screen"), ctx = canvas.getContext("2d", { alpha: false });
const img = new ImageData(240, 240), px = new Uint32Array(img.data.buffer);
let hiScale = 0;                                    // what the canvas holds: 0 the 240 x 240 picture, else its multiple
function wantedScale() {
  if (engine === "emu" || prefs.screen !== "sharp") return 0;   // the emulator draws the 240 x 240 only
  const dev = canvas.getBoundingClientRect().width * (window.devicePixelRatio || 1);
  return clamp(Math.round(dev / 240), 2, 6);
}
// the other firmwares' sharp screen: the emulator's 240 x 240 enlarged on the GPU (upscale.js) to the screen's size in
// device pixels, over the plain canvas; that one is used when the screen is set to its original pixels, or without WebGL
const glCanvas = $("screenGL");
let upscaler, lastLcd = null;
function glWanted() {
  if (engine !== "emu" || prefs.screen !== "sharp") return false;
  if (upscaler === undefined) upscaler = makeUpscaler(glCanvas);
  return !!upscaler;
}
function fitGL() {
  const on = glWanted();
  glCanvas.hidden = !on;
  canvas.classList.toggle("under", on);
  if (!on) return;
  const dev = canvas.getBoundingClientRect().width * (window.devicePixelRatio || 1);
  upscaler.size(clamp(Math.round(dev), 240, 1680));
  if (lastLcd) upscaler.draw(lastLcd);
}
function fitScreen() {
  fitGL();
  const s = wantedScale();
  canvas.classList.toggle("pixel", !s);
  if (s !== hiScale || canvas.width !== 240 * (s || 1)) {
    hiScale = s;
    canvas.width = canvas.height = 240 * (s || 1);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    send({ type: "hi", scale: s });                 // Skiff draws it all again at this size
  }
  if (engine === "emu" && lastLcd && glCanvas.hidden) drawLcd565(lastLcd);   // the emulator sends only changes
}
glCanvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
glCanvas.addEventListener("webglcontextrestored", () => { upscaler = undefined; fitScreen(); });
function drawHi(h) {
  if (h.s !== hiScale) return;                      // drawn for a size the canvas no longer has
  ctx.putImageData(new ImageData(h.px, h.w, h.h), h.x, h.y);
}
const R5 = new Uint8Array(32), G6 = new Uint8Array(64);
for (let i = 0; i < 32; i++) R5[i] = Math.round(i * 255 / 31);
for (let i = 0; i < 64; i++) G6[i] = Math.round(i * 255 / 63);
function drawScreen(fb) {
  if (hiScale) return;
  for (let i = 0; i < 57600; i++) {
    const v = fb[i], p = ((v >> 8) | (v << 8)) & 0xFFFF;          // the panel's byte order -> RGB565
    px[i] = 0xFF000000 | (R5[p & 31] << 16) | (G6[(p >> 5) & 63] << 8) | R5[(p >> 11) & 31];   // ABGR, little-endian
  }
  ctx.putImageData(img, 0, 0);
}
function drawLcd565(lcd) {                           // the emulator's LCD: RGB565 as it is
  lastLcd = lcd;
  if (!glCanvas.hidden) { upscaler.draw(lcd); return; }
  if (hiScale) return;
  for (let i = 0; i < 57600; i++) {
    const p = lcd[i];
    px[i] = 0xFF000000 | (R5[p & 31] << 16) | (G6[(p >> 5) & 63] << 8) | R5[(p >> 11) & 31];
  }
  ctx.putImageData(img, 0, 0);
}
// the emulator's LEDs: a level 0..1 each, by matrix id (the buttons' ids, then the keys' from 14): lit above half,
// in between shaded as the power-on sweep is
const ledWas = new Int8Array(41).fill(-1);
function drawLevels(leds) {
  const one = (id, d, kind, shade) => {
    const q = Math.round(Math.min(1, Math.max(0, leds[id])) * 64);
    if (q === ledWas[id]) return;
    ledWas[id] = q;
    d.classList.toggle("lit", q >= 32);
    shade.style.backgroundColor = q > 1 && q < 32 ? animFill(kind, q * 2) : "";
  };
  for (const b of buttons) one(emuBtn(b.bit), b.el, "btn", b.el);
  keys.forEach((d, i) => one(14 + i, d, "slit", d.querySelector(".slit")));
}
function clearLights() {
  ledWas.fill(-1);
  drawLights([0, 0, 0, 0]);
}
// the power-on sweep (hal/fm1_led_anim.h): a level per LED, mixed in linear light between dark and lit
const lin = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2);
const ANIM = { btn: [lin("#3a3934"), lin("#3a3934"), lin("#fff4d6")], slit: [lin("#3a3a3c"), lin("#77777b"), lin("#ececee")] };
// the buttons' lit colour follows the body's (--lit): the sweep and the emulator's half-lit LEDs fade to it
function setAnimLit() {
  const lit = getComputedStyle(document.documentElement).getPropertyValue("--lit").trim();
  if (/^#[0-9a-f]{6}$/i.test(lit)) ANIM.btn[2] = lin(lit);
}
function animFill(kind, q) {
  const [dark, glow, lit] = ANIM[kind], s = Math.min(q & 127, 64) / 64, base = q & 128 ? glow : dark;
  return `rgb(${base.map((v, i) => Math.round(255 * (v + (lit[i] - v) * s) ** (1 / 2.2))).join(",")})`;
}
function drawAnim(anim) {
  for (const b of buttons) b.el.style.backgroundColor = anim ? animFill("btn", anim[b.bit]) : "";
  keys.forEach((d, i) => { d.querySelector(".slit").style.backgroundColor = anim ? animFill("slit", anim[14 + i]) : ""; });
}
function drawLights([litB, litK, dimB, dimK, dimLo = 0, brB = 0, brK = 0, midK = 0], anim = null) {
  drawAnim(anim);
  document.documentElement.classList.toggle("dimlo", !!dimLo);
  for (const b of buttons) {
    const bit = 1 << b.bit, green = b.bit === B.PLAY && (litB & (1 << PLAY_GREEN));
    b.el.classList.toggle("lit", !!(litB & bit) && !green);
    b.el.classList.toggle("green", !!green);
    b.el.classList.toggle("dim", !!(dimB & bit));
    b.el.classList.toggle("breath", !!(brB & bit));
  }
  keys.forEach((d, i) => {
    const bit = 1 << i;
    d.classList.toggle("lit", !!(litK & bit));
    d.classList.toggle("dim", !!(dimK & bit));
    d.classList.toggle("breath", !!(brK & bit));
    d.classList.toggle("mid", !!(midK & bit));
  });
}

// ------------------------------------------------------------------ the flash: saves kept on this device
function encodeSectors(sectors) {
  const raw = {};
  for (const [off, u8] of Object.entries(sectors)) {
    let s = "";
    for (let i = 0; i < u8.length; i += 4096) s += String.fromCharCode.apply(null, u8.subarray(i, i + 4096));
    raw[off] = btoa(s);
  }
  return raw;
}
function decodeSectors(raw) {
  const out = {};
  for (const [off, b64] of Object.entries(raw || {})) {
    if (!/^\d+$/.test(off) || typeof b64 !== "string") continue;
    out[off] = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  }
  return out;
}
let lastRaw = {};
async function loadFlash() {
  if (NATIVE) {
    try {
      const r = await fetch("/__native/flash", { cache: "no-store" });
      if (r.ok) {
        const raw = await r.json();
        if (raw && Object.keys(raw).length) return decodeSectors(lastRaw = raw);
      }
    } catch { /* fall back to the web store */ }
  }
  try { return decodeSectors(lastRaw = readJSON(localStorage.getItem(STORE))); } catch { return {}; }
}
let warned = false;
function saveFlash(sectors) {
  const raw = lastRaw = encodeSectors(sectors);
  const json = JSON.stringify(raw);
  if (NATIVE) window.webkit.messageHandlers.fm1.postMessage({ type: "save", data: json });
  try { localStorage.setItem(STORE, json); }
  catch { if (!NATIVE && !warned) { warned = true; toast("This browser can't keep the saves; they last until the page closes."); } }
}

// ------------------------------------------------------------------ MIDI in: native CoreMIDI (the app), Web MIDI
const midiChip = $("midiChip");
let midiFade = 0;
window.fm1Midi = (s, d1, d2) => {
  if (s < 0x80 || s >= 0xF0) return;
  send({ type: "midi", data: [s & 255, d1 & 127, d2 & 127] });
  midiChip.hidden = false;
  midiChip.classList.add("on");
  clearTimeout(midiFade);
  midiFade = setTimeout(() => midiChip.classList.remove("on"), 150);
};
async function webMidiOn() {
  if (NATIVE || !navigator.requestMIDIAccess) return;
  try {
    const access = await navigator.requestMIDIAccess();
    const bind = () => {
      for (const input of access.inputs.values()) input.onmidimessage = (e) => { const d = e.data; if (d.length >= 2) window.fm1Midi(d[0], d[1], d[2] || 0); };
    };
    access.onstatechange = bind;
    bind();
  } catch { /* no permission: the panel only */ }
}

// ------------------------------------------------------------------ the engines
// Skiff: AudioWorklet where there is one; otherwise the same processor on the main thread behind a ScriptProcessor
async function skiffNode() {
  try {
    if (!ac.audioWorklet) throw new Error("no AudioWorklet");
    if (!skiffNode.added) { await ac.audioWorklet.addModule("engine.js"); skiffNode.added = true; }
    const n = new AudioWorkletNode(ac, "skiff", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    n.connect(ac.destination);
    return n;
  } catch (err) {
    console.warn("AudioWorklet unavailable, running inline:", err);
    return inlineNode();
  }
}
async function inlineNode() {
  const ch = new MessageChannel();
  let Proc = null;
  globalThis.AudioWorkletProcessor = class { constructor() { this.port = ch.port1; } };
  globalThis.registerProcessor = (_, cls) => { Proc = cls; };
  Object.defineProperty(globalThis, "currentTime", { get: () => ac.currentTime, configurable: true });
  await import("./engine.js?inline");
  const proc = new Proc(), L = new Float32Array(128), R = new Float32Array(128), outs = [[L, R]];
  const sp = ac.createScriptProcessor(1024, 1, 2);
  sp.onaudioprocess = (e) => {
    const oL = e.outputBuffer.getChannelData(0), oR = e.outputBuffer.getChannelData(1);
    for (let o = 0; o < oL.length; o += 128) { proc.process([], outs); oL.set(L, o); oR.set(R, o); }
  };
  sp.connect(ac.destination);
  return { port: ch.port2, inline: true, disconnect: () => { sp.onaudioprocess = null; sp.disconnect(); } };
}
async function bootSkiff() {
  const [wasm, sectors] = await Promise.all([
    fetch("skiff-hd.wasm").then((r) => { if (!r.ok) throw new Error(`skiff-hd.wasm: ${r.status}`); return r.arrayBuffer(); }),
    loadFlash()]);
  const n = await skiffNode();
  await new Promise((res, rej) => {
    n.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === "ready") res();
      else if (m.type === "error") rej(new Error(m.message));
      else if (m.type === "frame" && node === n) onFrame(m);
    };
    n.port.postMessage({ type: "load", wasm, sectors, master: masterValue, hi: wantedScale() }, [wasm]);
  });
  return n;
}

// The FM-1 emulator, for the Hub's firmwares: its worklet (from its site, kept on the device) as a module from a blob,
// once; one node for every firmware, each boot replacing the machine inside it (the old one kept, paused, until the
// new one is up: the worklet's own rule)
let emuNode = null, emuSeq = 0, emuBase = null, emuFw = null, erasing = false, lastWrite = Promise.resolve();
const emuWaiters = new Map();
async function ensureEmuNode(progress) {
  if (emuNode) return emuNode;
  const { wasm, worklet } = await Hub.loadEngine(progress);
  if (!ac.audioWorklet) throw new Error("this browser has no AudioWorklet, which the FM-1 emulator needs");
  const url = URL.createObjectURL(new Blob([worklet], { type: "text/javascript" }));
  try { await ac.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  const n = new AudioWorkletNode(ac, "fm1", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
  n.wasm = wasm;
  n.port.onmessage = (e) => onEmuMessage(n, e.data);
  emuNode = n;
  return n;
}
function onEmuMessage(n, m) {
  if (m.type === "booted" || (m.type === "error" && emuWaiters.has("booted:" + m.seq))) {
    const w = emuWaiters.get("booted:" + m.seq);
    if (!w) return;
    emuWaiters.delete("booted:" + m.seq);
    if (m.type === "error") { w.rej(new Error(m.message.replace(/^boot: (Error: )?/, ""))); return; }
    emuSeq = m.seq;                                 // from here on, this machine's frames and saves
    emuBase = m.base;
    emuFw = w.f;
    w.res(m);
    return;
  }
  if (m.seq !== emuSeq) return;                     // the machine before
  if (m.type === "error") { if (node === n) toast(`${emuFw ? emuFw.name : "The firmware"} stopped: ${m.message}`); return; }
  if (m.type === "snapshot") {
    if (m.flash && emuBase && emuFw && !erasing) lastWrite = Hub.writeSave(emuFw.id, Hub.packChanged(emuBase, m.flash));
    const w = m.request && emuWaiters.get("snapshot:" + m.request);
    if (w) { emuWaiters.delete("snapshot:" + m.request); w.res(m); }
    return;
  }
  if (m.type === "frame" && node === n) onEmuFrame(m);
}
// the running firmware's flash, saved before the machine goes (pause: it stays quiet after): waited for at most 3 s
async function saveEmu(pause) {
  if (!emuNode || !emuFw) return;
  const request = "r" + Math.random().toString(36).slice(2);
  await Promise.race([
    new Promise((res) => { emuWaiters.set("snapshot:" + request, { res }); emuNode.port.postMessage({ type: "snapshot", seq: emuSeq, request, pause }); }),
    new Promise((r) => setTimeout(r, 3000))]);
  emuWaiters.delete("snapshot:" + request);
  await lastWrite;
}
const clockFor = (f) => Math.max(prefs.mhz || Hub.DEFAULT_MHZ, f.minMhz || 0);
async function bootEmu(f, pkg) {
  const n = emuNode, save = await Hub.readSave(f.id), seq = ++bootSeq;
  const booted = new Promise((res, rej) => {
    emuWaiters.set("booted:" + seq, { res, rej, f });
    setTimeout(() => { if (emuWaiters.delete("booted:" + seq)) rej(new Error("it didn't start within 30 seconds")); }, 30000);
  });
  n.port.postMessage({ type: "boot", seq, wasm: n.wasm.slice().buffer, package: pkg.slice().buffer,
                       sectors: save ? save.slice().buffer : new ArrayBuffer(0), mhz: clockFor(f), jit: true });
  const m = await booted;
  if (m.board === 1) toast("This package is for the SMK-37 keyboard: not every control of it is on this panel.");
}
let bootSeq = 0;

// switching: the next firmware is fetched first, then the running one saves and goes quiet, then the next starts.
// Anything failing before the switch leaves the running one playing.
let current = { id: "skiff" }, switching = false;
async function startFirmware(f, progress = () => {}, { nosave = false } = {}) {
  if (!ac) throw new Error("switch on first");
  if (switching) throw new Error("a firmware is still starting");
  switching = true;
  try {
    releaseAll();
    const was = node, wasEngine = engine;
    let next;
    if (f.id === "skiff") {
      if (wasEngine === "emu" && !nosave) { progress("Saving…"); await saveEmu(true); }
      next = await bootSkiff();
    } else {
      await ensureEmuNode(progress);
      const pkg = await Hub.loadPackage(f, progress);
      if (wasEngine === "emu" && !nosave) { progress("Saving…"); await saveEmu(true); }
      progress(`Starting ${f.name}…`);
      await bootEmu(f, pkg);
      next = emuNode;
    }
    if (was && was !== next) {
      try { was.disconnect(); } catch { /* not connected */ }
      if (wasEngine === "skiff") { was.port.postMessage({ type: "stop" }); was.port.onmessage = null; }
    }
    if (next === emuNode && was !== emuNode) next.connect(ac.destination);
    node = next;
    engine = f.id === "skiff" ? "skiff" : "emu";
    emuBtns = emuKeys = 0;
    current = f;
    prefs.firmware = f.id;
    savePrefs();
    showFirmware(f);
    clearLights();
    lastLcd = null;
    fitScreen();
    if (engine === "emu") send({ type: "master", value: masterValue });
    else send({ type: "visible", on: !document.hidden });
  } finally {
    switching = false;
  }
}
function showFirmware(f) {
  const skiff = f.id === "skiff";
  $("sheetTitle").textContent = skiff ? "Skiff 2.8" : `${f.name}${f.version ? " " + f.version : ""}`;
  document.documentElement.dataset.engine = skiff ? "skiff" : "emu";
  for (const d of document.querySelectorAll("[data-for]")) d.hidden = d.dataset.for !== (skiff ? "skiff" : "emu");
  paintClock();
  if (libOpen()) paintLibrary();
}
async function firmwareById(id) {
  const locals = Hub.readLocals();
  if (locals[id]) return locals[id];
  try { return (await Hub.loadCatalog()).byId.get(id) || null; } catch { return null; }
}

const status = $("status");
const say = (t) => { status.textContent = t; status.hidden = !t; };
let starting = false;
async function switchOn() {
  const go = $("go");
  if (node) {                                                    // loaded, waiting for a tap to let the sound out
    soundAsPlayback();
    await ac.resume().catch(() => {});
    if (ac.state === "running") $("start").hidden = true;
    return;
  }
  if (starting) return;
  starting = true;
  go.disabled = true;
  go.textContent = "Starting…";
  say("");
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    soundAsPlayback();                                            // before the context: iOS picks its category then
    ac = ac || new AC({ sampleRate: 44100, latencyHint: "interactive" });
    ac.resume().catch(() => {});                                  // inside the tap: iOS wants it here
    // the firmware played last, when it is on the device; Skiff otherwise (and when that fails)
    let f = { id: "skiff" };
    if (prefs.firmware && prefs.firmware !== "skiff") {
      const want = (await firmwareById(prefs.firmware));
      if (want && await Hub.engineCached() && await Hub.packageCached(want)) f = want;
      else if (want) toast(`${want.name} isn't on this device any more; here is Skiff.`);
    }
    try { await startFirmware(f, say); }
    catch (err) {
      if (f.id === "skiff") throw err;
      toast(`${f.name} didn't start (${err.message}); here is Skiff.`);
      await startFirmware({ id: "skiff" });
    }
    say("");
    await Promise.race([ac.resume(), new Promise((r) => setTimeout(r, 800))]).catch(() => {});
    if (ac.state === "running") $("start").hidden = true;
    else { go.textContent = "Tap to play"; go.disabled = false; }  // no sound without a tap here
    if (ac.sampleRate !== 44100) console.warn(`Playing at ${ac.sampleRate} Hz: the pitch is off by ${(1200 * Math.log2(ac.sampleRate / 44100)).toFixed(0)} cents.`);
    webMidiOn();
    if (NATIVE) window.webkit.messageHandlers.fm1.postMessage({ type: "started" });
  } catch (err) {
    node = null;
    go.disabled = false;
    go.textContent = "Switch on";
    say("Could not start: " + (err && err.message || err));
  } finally {
    starting = false;
  }
}
// iOS plays a web page's audio as "ambient" sound: Silent mode (Control Center) or the ring switch mutes it, with
// everything else looking as it should. Ask for "playback" instead, as a music app does: the Audio Session API where
// Safari has it, and a quiet looping <audio> element, started in the same tap, which takes the page into the media
// category on older iOS. (The iOS app sets its own audio session: neither is needed there.)
let quietEl = null;
function quietWav() {
  const n = 4000, b = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, t) => { for (let i = 0; i < t.length; i++) b.setUint8(o + i, t.charCodeAt(i)); };
  str(0, "RIFF"); b.setUint32(4, 36 + n * 2, true); str(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true);
  b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 16000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
  str(36, "data"); b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, i & 1 ? 1 : -1, true);   // a dither far below hearing
  return URL.createObjectURL(new Blob([b.buffer], { type: "audio/wav" }));
}
function soundAsPlayback() {
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* not settable */ }
  if (NATIVE || !IOS) return;
  if (!quietEl) {
    quietEl = document.createElement("audio");
    quietEl.setAttribute("x-webkit-airplay", "deny");
    quietEl.setAttribute("playsinline", "");
    quietEl.loop = true;
    quietEl.volume = 0.01;
    quietEl.src = quietWav();
  }
  if (quietEl.paused) quietEl.play().catch(() => {});
}
// a short tone straight to the speakers (the menu's sound check): heard, the path is fine; not heard, it is the iPad
function testTone() {
  if (!ac) { toast("Switch on first."); return; }
  soundAsPlayback();
  ac.resume().catch(() => {});
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + 0.02;
  o.frequency.value = 660;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.25, t + 0.02);
  g.gain.setValueAtTime(0.25, t + 0.35);
  g.gain.linearRampToValueAtTime(0, t + 0.45);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + 0.5);
  toast(ac.state === "running"
    ? "Playing a beep. Heard nothing? Turn the volume up, check Silent mode, Bluetooth headphones and Focus."
    : `The audio is ${ac.state}: tap the panel once, then try again.`);
}

const loadEl = $("load");
function showLoad(pct) {
  loadEl.textContent = `${engine === "emu" ? "CPU" : "DSP"} ${Math.max(pct, 1)}%`;
  loadEl.hidden = false;
  loadEl.classList.toggle("hot", pct >= 85);
}
function onFrame(m) {
  if (m.hi) drawHi(m.hi);
  if (m.fb) drawScreen(m.fb);
  if (m.leds) drawLights(lastLeds = m.leds, m.anim);
  if (m.sectors) saveFlash(m.sectors);
  if (m.load !== undefined) showLoad(Math.round(m.load * 100));
}
// the emulator's frame: the LCD (RGB565, when it changed), the 41 LEDs as levels 0..1 (by matrix id), the time taken
function onEmuFrame(m) {
  if (m.lcd) drawLcd565(m.lcd);
  if (m.leds) drawLevels(m.leds);
  if (m.quanta && m.frames) showLoad(Math.round(100 * m.busy / (m.quanta * m.frames / 44.1)));
}
$("go").addEventListener("click", switchOn);
document.addEventListener("visibilitychange", () => {
  send({ type: "visible", on: !document.hidden });
  if (document.hidden) { releaseAll(); if (quietEl) quietEl.pause(); }
  else { if (ac && quietEl) quietEl.play().catch(() => {}); if (ac && ac.state !== "running") ac.resume().catch(() => {}); }
});
// iOS can suspend the audio (a call, another app): a tap anywhere brings it back
for (const part of [stage, dock]) part.addEventListener("pointerdown", () => {
  if (!ac) return;
  if (quietEl && quietEl.paused) quietEl.play().catch(() => {});
  if (ac.state !== "running") ac.resume().catch(() => {});
}, true);

// ------------------------------------------------------------------ the menu
const sheetBack = $("sheetBack");
function openSheet() { if (!sheetBack.hidden) return; releaseAll(); sheetBack.hidden = false; }
function closeSheet() { sheetBack.hidden = true; disarm(); disarmEmuErase?.(); disarmEmuRemove?.(); }
$("menuBtn").addEventListener("pointerup", openSheet);
$("menuBtn").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openSheet(); } });
$("sheetClose").addEventListener("click", closeSheet);
sheetBack.addEventListener("click", (e) => { if (e.target === sheetBack) closeSheet(); });

function paintSpeed() {
  for (const b of document.querySelectorAll("[data-speed]")) b.setAttribute("aria-checked", b.dataset.speed === prefs.speed);
}
for (const b of document.querySelectorAll("[data-speed]"))
  b.addEventListener("click", () => { prefs.speed = b.dataset.speed; savePrefs(); paintSpeed(); });
paintSpeed();
function paintScreenMode() {
  for (const b of document.querySelectorAll("[data-screen]")) b.setAttribute("aria-checked", b.dataset.screen === prefs.screen);
}
for (const b of document.querySelectorAll("[data-screen]"))
  b.addEventListener("click", () => { prefs.screen = b.dataset.screen; savePrefs(); paintScreenMode(); fitScreen(); });
paintScreenMode();
$("toneBtn").addEventListener("click", testTone);
// the body: orange, as the unit comes, or graphite
function paintSkin() {
  const skin = prefs.skin === "graphite" ? "graphite" : "orange";
  document.documentElement.classList.toggle("skin-orange", skin === "orange");
  for (const b of document.querySelectorAll("[data-skin]")) b.setAttribute("aria-checked", b.dataset.skin === skin);
  setAnimLit();
}
for (const b of document.querySelectorAll("[data-skin]"))
  b.addEventListener("click", () => { prefs.skin = b.dataset.skin; savePrefs(); paintSkin(); });
paintSkin();
screenReady = true;
layoutSurface();
function paintSurface() {
  for (const b of document.querySelectorAll("[data-surface]")) b.setAttribute("aria-checked", b.dataset.surface === surface());
}
for (const b of document.querySelectorAll("[data-surface]"))
  b.addEventListener("click", () => {
    if (b.dataset.surface === surface()) return;
    releaseAll();
    prefs.surface = b.dataset.surface;
    savePrefs();
    paintSurface();
    fit();
    grip.setAttribute("aria-valuenow", Math.round(100 * keysShare(fitMode)));
  });
paintSurface();
fitScreen();
const notesBox = $("noteNames");
notesBox.checked = !!prefs.notes;
keybed.classList.toggle("notes", !!prefs.notes);
notesBox.addEventListener("change", () => { prefs.notes = notesBox.checked; savePrefs(); keybed.classList.toggle("notes", prefs.notes); });

const backupName = () => `Skiff backup ${new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "-")}.json`;
$("exportBtn").addEventListener("click", async () => {
  if (!Object.keys(lastRaw).length) await loadFlash();
  const json = JSON.stringify({ format: "fm1-skiff-flash", version: 1, firmware: "Skiff 2.8", saved: new Date().toISOString(), sectors: lastRaw });
  if (NATIVE) { window.webkit.messageHandlers.fm1.postMessage({ type: "export", name: backupName(), data: json }); return; }
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = el("a", "", document.body);
  a.href = url;
  a.download = backupName();
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
});
$("importBtn").addEventListener("click", () => $("importFile").click());
$("importFile").addEventListener("change", async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    const raw = j && j.sectors ? j.sectors : j;
    const sectors = decodeSectors(raw);
    if (!Object.keys(sectors).length || Object.values(sectors).some((u) => u.length !== 4096)) throw new Error("not a Skiff backup");
    replaceAll(JSON.stringify(raw));
  } catch (err) {
    toast("Could not load that file: " + (err && err.message || err));
  }
});
let armTimer = 0;
const eraseBtn = $("eraseBtn");
function disarm() { clearTimeout(armTimer); eraseBtn.classList.remove("armed"); eraseBtn.textContent = "Erase everything…"; }
eraseBtn.addEventListener("click", () => {
  if (!eraseBtn.classList.contains("armed")) {
    eraseBtn.classList.add("armed");
    eraseBtn.textContent = "Tap again to erase all patterns, songs and settings";
    armTimer = setTimeout(disarm, 4000);
    return;
  }
  disarm();
  replaceAll("{}");
});
// a backup loaded or everything erased: store it, then start again from it
function replaceAll(json) {
  try { localStorage.setItem(STORE, json); } catch { /* the native store still has it */ }
  if (NATIVE) window.webkit.messageHandlers.fm1.postMessage({ type: "replace", data: json });   // the app reloads
  else location.reload();
}

// ------------------------------------------------------------------ the firmware library
const libBack = $("libBack"), libList = $("libList"), libSearch = $("libSearch"), libStatus = $("libStatus");
const libOpen = () => !libBack.hidden;
let onDevice = new Set(), libBusy = false;
const SKIFF_CARD = { id: "skiff", name: "Skiff", version: "2.8", author: "illuminus5 · after Felucca by Hügelton Instruments",
                     about: "Six-track groovebox: FM, drums, sequencer, songs. Built into this app, with the sharp screen." };
async function openLibrary() {
  if (libOpen()) return;
  releaseAll();
  closeSheet();
  keepSkiffShot();
  libBack.hidden = false;
  libStatus.hidden = true;
  libList.textContent = "";
  elt("p", "hint", libList, "Loading the list…");
  try { await Hub.loadCatalog(); } catch (err) { libList.textContent = ""; elt("p", "hint", libList, "The list didn't load: " + err.message); return; }
  onDevice = await Hub.cachedIds();
  paintLibrary();
}
function closeLibrary() { if (!libBusy) { closeDetail(); libBack.hidden = true; } }
function libSay(t) { libStatus.textContent = t; libStatus.hidden = !t; }
// the Hub's kinds, as chips: a colour and a letter each, as on the cards
const KIND = {
  synth: { name: "Synth", letter: "S", color: "#4aa8ff" }, groove: { name: "Groovebox", letter: "G", color: "#ffad33" },
  drums: { name: "Drums", letter: "D", color: "#ff5a4e" }, chords: { name: "Chords", letter: "C", color: "#5fd07a" },
  tracker: { name: "Tracker", letter: "T", color: "#f2d24b" }, other: { name: "Other", letter: "O", color: "#b49cff" },
  dev: { name: "Other", letter: "O", color: "#b49cff" },
};
const CHIPS = [["all", "All"], ["here", "On this device"], ["synth", "Synth"], ["groove", "Groovebox"], ["drums", "Drums"],
               ["gen", "Generative"], ["chords", "Chords"], ["tracker", "Tracker"], ["other", "Other"]];
const inChip = (f, chip) => chip === "all" || (chip === "here" ? isHere(f) : chip === "gen" ? !!f.gen
  : chip === "other" ? f.kind === "other" || f.kind === "dev" || !f.kind : f.kind === chip);
const isHere = (f) => f.id === "skiff" || onDevice.has(f.id);
const SORTS = {
  popular: (a, b) => b.installs - a.installs || a.name.localeCompare(b.name),
  week: (a, b) => b.week - a.week || b.installs - a.installs || a.name.localeCompare(b.name),
  new: (a, b) => (b.added || "").localeCompare(a.added || "") || a.name.localeCompare(b.name),
  az: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }),
};
const libChip = () => (CHIPS.some(([c]) => c === prefs.libChip) ? prefs.libChip : "all");
const libSort = () => (SORTS[prefs.libSort] ? prefs.libSort : "popular");
const fmtN = (n) => (n || 0).toLocaleString("en-US");
// Skiff has no picture on the Hub: its tile shows its own screen, as it last was while the library opened
const SKIFF_SHOT = "fm1-skiff-shot";
function keepSkiffShot() {
  if (engine !== "skiff" || current.id !== "skiff" || !canvas.width) return;
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 240;
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(canvas, 0, 0, 240, 240);
    localStorage.setItem(SKIFF_SHOT, c.toDataURL("image/png"));
  } catch { /* storage full: the bars */ }
}
function shotInto(pic, f) {
  let src = f.shot;
  if (f.id === "skiff") {
    try { src = localStorage.getItem(SKIFF_SHOT); } catch { src = null; }
    if (!src || !src.startsWith("data:image/png;base64,")) { pic.classList.add("skiff"); return; }
  }
  if (src) {
    const im = el("img", "", pic);
    im.loading = "lazy";
    im.decoding = "async";
    im.alt = "";
    im.src = src;
    im.onerror = () => im.remove();
  }
}
function card(f, parent) {
  const c = el("button", "fw", parent);
  c.type = "button";
  c.dataset.id = f.id;
  const pic = elt("span", "shot", c);
  shotInto(pic, f);
  const k = KIND[f.kind] || KIND.other;
  const kb = elt("i", "kb", pic, k.letter);
  kb.style.background = k.color;
  kb.title = k.name;
  if (f.id === current.id) elt("i", "tag now", pic, "Playing");
  else if (isHere(f)) elt("i", "tag have", pic, "✓");
  elt("span", "name", c, f.name);
  if (f.author) elt("span", "by", c, f.author);
  c.setAttribute("aria-label", `${f.name}${f.author ? ", by " + f.author : ""}, ${k.name}`);
  return c;
}
function paintChips(items) {
  const box = $("libKinds"), chip = libChip();
  box.textContent = "";
  for (const [id, name] of CHIPS) {
    const n = items.filter((f) => inChip(f, id)).length;
    if (!n && id !== "all" && id !== chip) continue;
    const b = elt("button", "chip-k", box);
    b.type = "button";
    b.dataset.chip = id;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", id === chip);
    const dot = KIND[id] || (id === "gen" ? { color: "#3fd6c8" } : id === "here" ? { color: "#8ff0b0" } : null);
    if (dot) elt("i", "dot", b).style.background = dot.color;
    elt("span", "", b, name);
    elt("small", "", b, String(n));
  }
  for (const b of document.querySelectorAll("[data-sort]")) b.setAttribute("aria-checked", b.dataset.sort === libSort());
}
let libCatalog = null;
async function paintLibrary() {
  libCatalog = libCatalog || await Hub.loadCatalog();
  const q = libSearch.value.trim().toLowerCase();
  const match = (f) => !q || q.split(/\s+/).every((w) => (f.search || `${f.name} ${f.author} ${f.about}`.toLowerCase()).includes(w));
  // Skiff is built in (and newer than the Hub's copy): its card, with the Hub's kind and counts
  const hubSkiff = libCatalog.byId.get("skiff") || {};
  const skiff = Object.assign({}, SKIFF_CARD, { kind: hubSkiff.kind || "groove", installs: hubSkiff.installs || 0,
    week: hubSkiff.week || 0, added: hubSkiff.added || "", page: hubSkiff.page || null });
  const locals = Object.values(Hub.readLocals()).filter((f) => onDevice.has(f.id))
    .map((f) => Object.assign({ kind: "other", installs: 0, week: 0, added: "" }, f));
  const all = [skiff, ...locals, ...libCatalog.list.filter((f) => f.id !== "skiff")];
  const found = all.filter(match);
  const chip = libChip(), order = SORTS[libSort()];
  paintChips(found);
  libList.textContent = "";
  const grid = (title, list) => {
    if (title) elt("h3", "", libList, title);
    const g = el("div", "fw-grid", libList);
    // a few hundred cards: the first ones now, the rest as the list scrolls near them
    let at = 0;
    const more = () => { for (const end = Math.min(list.length, at + 48); at < end; at++) card(list[at], g); };
    more();
    if (at < list.length) {
      const sentinel = el("div", "more", libList);
      const io = new IntersectionObserver((es) => {
        if (es.some((e) => e.isIntersecting)) { more(); if (at >= list.length) { io.disconnect(); sentinel.remove(); } }
      }, { root: libBack.querySelector(".sheet"), rootMargin: "600px" });
      io.observe(sentinel);
    }
  };
  if (chip === "all" && !q) {
    // what is on the iPad first, then everything else
    const here = found.filter(isHere).sort(order), rest = found.filter((f) => !isHere(f)).sort(order);
    $("libCount").textContent = `${fmtN(found.length)} firmwares`;
    if (here.length) grid("On this device", here);
    if (rest.length) grid(`More from the Hub · ${rest.length}`, rest);
  } else {
    const list = found.filter((f) => inChip(f, chip)).sort(order);
    $("libCount").textContent = `${CHIPS.find(([c]) => c === chip)[1]} · ${fmtN(list.length)}${q ? " found" : ""}`;
    if (list.length) grid("", list);
    else elt("p", "hint", libList, "Nothing matches that.");
  }
}
$("libKinds").addEventListener("click", (e) => {
  const b = e.target.closest("[data-chip]");
  if (!b) return;
  prefs.libChip = b.dataset.chip;
  savePrefs();
  paintLibrary();
  libBack.querySelector(".sheet").scrollTop = 0;
});
for (const b of document.querySelectorAll("[data-sort]"))
  b.addEventListener("click", () => { prefs.libSort = b.dataset.sort; savePrefs(); paintLibrary(); libBack.querySelector(".sheet").scrollTop = 0; });

// ------------------------------------------------------------------ one firmware's details
const fwDetailBack = $("fwDetailBack");
let detailFw = null;
function openDetail(f) {
  detailFw = f;
  disarmDetailRemove();
  const pic = $("fwdShot");
  pic.textContent = "";
  pic.className = "shot";
  shotInto(pic, f);
  $("fwdName").textContent = f.name;
  $("fwdBy").textContent = [f.author, f.version && `v${f.version}`].filter(Boolean).join(" · ");
  const tags = $("fwdTags");
  tags.textContent = "";
  const k = KIND[f.kind] || KIND.other;
  const kt = elt("i", "tag kind", tags, k.name);
  kt.style.color = k.color;
  if (f.gen) elt("i", "tag", tags, "Generative");
  if (f.id === current.id) elt("i", "tag now", tags, "Playing");
  if (f.id === "skiff") elt("i", "tag", tags, "Built in");
  else if (onDevice.has(f.id)) elt("i", "tag have", tags, "On this device");
  if (f.untested) elt("i", "tag warn", tags, "New on the Hub · untested here");
  if (f.minMhz > Hub.DEFAULT_MHZ) elt("i", "tag", tags, `Needs ${f.minMhz} MHz`);
  if (f.board === "smk37" || /smk-?37/i.test(f.id)) elt("i", "tag warn", tags, "For the SMK-37");
  $("fwdAbout").textContent = f.about || "";
  const added = f.added && !isNaN(Date.parse(f.added))
    ? new Date(f.added + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
  $("fwdStats").textContent = [f.installs && `${fmtN(f.installs)} installs`, f.week && `${fmtN(f.week)} this week`,
                                added && `added ${added}`].filter(Boolean).join("  ·  ");
  const play = $("fwPlay");
  play.textContent = f.id === current.id ? "Back to playing" : isHere(f) ? "Play" : "Download and play";
  $("fwRemove").hidden = !(f.id !== "skiff" && onDevice.has(f.id));
  const page = $("fwdPage");
  page.hidden = !f.page;
  if (f.page) page.href = f.page; else page.removeAttribute("href");
  fwDetailBack.hidden = false;
  play.focus({ preventScroll: true });
}
function closeDetail() { fwDetailBack.hidden = true; disarmDetailRemove(); }
$("fwdClose").addEventListener("click", closeDetail);
fwDetailBack.addEventListener("click", (e) => { if (e.target === fwDetailBack) closeDetail(); });
$("fwPlay").addEventListener("click", () => { const f = detailFw; if (f) { closeDetail(); pick(f); } });
const disarmDetailRemove = twoTaps($("fwRemove"), () => `Tap again: remove ${detailFw.name} and what it saved`, async () => {
  const f = detailFw;
  if (f.id === current.id) await startFirmware({ id: "skiff" });
  await Hub.removePackage(f);
  onDevice.delete(f.id);
  closeDetail();
  paintLibrary();
  toast(`${f.name} removed from this device.`);
});
async function pick(f) {
  if (libBusy) return;
  if (f.id === current.id) { closeLibrary(); return; }
  libBusy = true;
  libBack.classList.add("busy");
  try {
    if (!ac) throw new Error("switch on first");
    soundAsPlayback();
    await ac.resume().catch(() => {});                // a tap: iOS lets the sound out here
    await startFirmware(f, libSay);
    onDevice.add(f.id);
    libSay("");
    libBusy = false;
    closeLibrary();
    toast(`${f.id === "skiff" ? "Skiff" : f.name} is playing.`);
  } catch (err) {
    libSay(`${f.name} didn't start: ${err && err.message || err}`);
  } finally {
    libBusy = false;
    libBack.classList.remove("busy");
  }
}
libList.addEventListener("click", async (e) => {
  const c = e.target.closest(".fw");
  if (!c || libBusy) return;
  const id = c.dataset.id;
  const f = id === "skiff" ? SKIFF_CARD : await firmwareById(id);
  if (!f) return;
  if (id === "skiff") { const h = libCatalog && libCatalog.byId.get("skiff"); if (h) Object.assign(f, { kind: h.kind, installs: h.installs, week: h.week, added: h.added, page: h.page }); }
  for (const [k, v] of Object.entries({ kind: "other", installs: 0, week: 0, added: "" })) if (f[k] === undefined) f[k] = v;
  openDetail(f);
});
let searchTimer = 0;
libSearch.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(paintLibrary, 120); });
libSearch.addEventListener("keydown", (e) => { if (e.key === "Enter") libSearch.blur(); });   // Search: put the keyboard away
$("libBtn").addEventListener("pointerup", openLibrary);
$("libBtn").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openLibrary(); } });
$("libFromMenu").addEventListener("click", openLibrary);
$("libClose").addEventListener("click", closeLibrary);
libBack.addEventListener("click", (e) => { if (e.target === libBack) closeLibrary(); });
$("libOpenFile").addEventListener("click", () => $("libFile").click());
$("libFile").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const f = await Hub.addLocalPackage(file);
    onDevice.add(f.id);
    paintLibrary();
    pick(f);
  } catch (err) { libSay("Could not open that file: " + (err && err.message || err)); }
});

// the running Hub firmware, in the menu: its clock, its saves, its download
function paintClock() {
  const mhz = current.id === "skiff" ? 0 : clockFor(current);
  for (const b of document.querySelectorAll("[data-mhz]")) {
    b.setAttribute("aria-checked", +b.dataset.mhz === mhz);
    b.disabled = +b.dataset.mhz < (current.minMhz || 0);
  }
}
for (const b of document.querySelectorAll("[data-mhz]")) b.addEventListener("click", async () => {
  if (current.id === "skiff" || +b.dataset.mhz === clockFor(current)) return;
  prefs.mhz = +b.dataset.mhz;
  savePrefs();
  paintClock();
  try { await startFirmware(current, () => {}); toast(`Restarted at ${clockFor(current)} MHz.`); }
  catch (err) { toast("Could not restart: " + err.message); }
});
// a button that asks for a second tap within 4 s
function twoTaps(btn, ask, act) {
  const label = btn.textContent;
  let t = 0;
  const reset = () => { clearTimeout(t); btn.classList.remove("armed"); btn.textContent = label; };
  btn.addEventListener("click", async () => {
    if (!btn.classList.contains("armed")) { btn.classList.add("armed"); btn.textContent = ask(); t = setTimeout(reset, 4000); return; }
    reset();
    try { await act(); } catch (err) { toast(err && err.message || String(err)); }
  });
  return reset;
}
const disarmEmuErase = twoTaps($("emuEraseBtn"), () => `Tap again to erase what ${current.name} saved`, async () => {
  const f = current;
  erasing = true;
  try { await Hub.deleteSave(f.id); await startFirmware(f, () => {}, { nosave: true }); await Hub.deleteSave(f.id); }
  finally { erasing = false; }
  closeSheet();
  toast(`${f.name} starts fresh.`);
});
const disarmEmuRemove = twoTaps($("emuRemoveBtn"), () => `Tap again to remove ${current.name} and its saves`, async () => {
  const f = current;
  await startFirmware({ id: "skiff" });
  await Hub.removePackage(f);
  onDevice.delete(f.id);
  closeSheet();
  toast(`${f.name} removed; here is Skiff.`);
});

let toastTimer = 0;
function toast(t) {
  const d = $("toast");
  d.textContent = t;
  d.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { d.hidden = true; }, 3500);
}
window.fm1Toast = toast;

// ------------------------------------------------------------------ offline: the service worker (web version)
// A new version installs in the background and takes over at once (sw.js); if that happens before the player is
// switched on, the page reloads into it, so an update shows on the first open rather than the second
if (!NATIVE && "serviceWorker" in navigator && location.protocol === "https:") {
  const hadWorker = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadWorker || reloading) return;
    if (!node && !$("start").hidden) { reloading = true; location.reload(); }
    else toast("An update is ready: close and reopen the app to use it.");
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
    .then((reg) => { reg.update().catch(() => {}); })
    .catch(() => {});
}

// in the app the audio may start without a tap; elsewhere the button waits for one
if (NATIVE) switchOn();
