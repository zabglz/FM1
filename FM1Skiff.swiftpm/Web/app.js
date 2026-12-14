// SPDX-License-Identifier: GPL-3.0-only
// FM1 Skiff: an iPad-first front end for Skiff's browser build (GPL-3.0, illuminus5 /
// Hügelton Instruments; here its high-resolution build, skiff-hd.wasm, run by engine.js). The control map follows Skiff's web/panel.js; the input and light handling follows its
// web/emu/index.html. Runs the same in the iOS app (FM1Skiff.swiftpm, which serves these files from the app bundle)
// and in Safari as an installable web app.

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

const NATIVE = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.fm1);
const STORE = "skiff-emu-flash";            // the same key as Skiff's own Try page
const PREFS = "fm1-skiff-prefs";
const $ = (id) => document.getElementById(id);
const stage = $("stage");

let node = null, ac = null, btnMask = 0, keyMask = 0, masterValue = 700, lastLeds = [0, 0, 0, 0, 0];
const prefs = Object.assign({ speed: "normal", notes: false, master: 700, screen: "sharp" }, readJSON(localStorage.getItem(PREFS)));
masterValue = clamp(prefs.master | 0, 0, 1023);
const send = (m) => { if (node) node.port.postMessage(m); };

function readJSON(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function savePrefs() { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* private mode */ } }

// ------------------------------------------------------------------ fitting the stage to the window
// inside the safe area: the status bar, the home indicator and the rounded corners stay clear of the panel (iPadOS
// blurs whatever lies under its status bar)
const DESIGN = { landscape: [1133, 744], portrait: [744, 1133] };
let screenReady = false;                            // fitScreen (below) once the screen's canvas is set up
const probe = document.createElement("div");
probe.className = "safe-probe";
document.body.appendChild(probe);
function fit() {
  const cs = getComputedStyle(probe);
  const [t, r, b, l] = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"].map((k) => parseFloat(cs[k]) || 0);
  const w = window.innerWidth - l - r, h = window.innerHeight - t - b;
  const mode = h > w * 1.08 ? "portrait" : "landscape";
  if (!stage.classList.contains(mode)) { stage.classList.remove("landscape", "portrait"); stage.classList.add(mode); }
  const [dw, dh] = DESIGN[mode], s = Math.min(w / dw, h / dh);
  stage.style.left = `${l + w / 2}px`;
  stage.style.top = `${t + h / 2}px`;
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
  if (screenReady) fitScreen();
}
addEventListener("resize", fit);
addEventListener("orientationchange", () => setTimeout(fit, 60));
if (window.visualViewport) visualViewport.addEventListener("resize", fit);
fit();

// iOS: no magnifier (loupe), text selection, callout or double-tap zoom while playing; pointer events still come
for (const t of ["touchstart", "touchmove"])
  stage.addEventListener(t, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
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
  d.style.left = `${centre - PITCH / 2}%`;
  d.style.width = `${PITCH}%`;
  const cap = el("div", "cap", d);
  el("div", "slit", cap);
  el("span", "note", d, keyName(k));
  keys[k] = d;
}
WHITE.forEach((k, i) => makeKey(k, (i + 0.5) * PITCH, "white"));
BLACK_AFTER.forEach((a, j) => makeKey(BLACK[j], (a + 1) * PITCH, "black"));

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
  if (!keyPtrs.has(e.pointerId)) return;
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
addEventListener("keydown", (e) => {
  if (!node || e.metaKey || e.ctrlKey || e.altKey || !$("sheetBack").hidden) return;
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
  if (prefs.screen !== "sharp") return 0;
  const dev = canvas.getBoundingClientRect().width * (window.devicePixelRatio || 1);
  return clamp(Math.round(dev / 240), 2, 6);
}
function fitScreen() {
  const s = wantedScale();
  canvas.classList.toggle("pixel", !s);
  if (s === hiScale && canvas.width === 240 * (s || 1)) return;
  hiScale = s;
  canvas.width = canvas.height = 240 * (s || 1);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  send({ type: "hi", scale: s });                   // the engine draws it all again at this size
}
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
// the power-on sweep (hal/fm1_led_anim.h): a level per LED, mixed in linear light between dark and lit
const lin = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2);
const ANIM = { btn: [lin("#3a3934"), lin("#3a3934"), lin("#fff4d6")], slit: [lin("#3a3a3c"), lin("#77777b"), lin("#ececee")] };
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

// ------------------------------------------------------------------ the engine
// AudioWorklet where there is one; otherwise the same processor on the main thread behind a ScriptProcessor
async function workletNode() {
  await ac.audioWorklet.addModule("engine.js");
  const n = new AudioWorkletNode(ac, "skiff", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
  n.connect(ac.destination);
  return n;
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
  return { port: ch.port2, inline: true };
}

const status = $("status");
const say = (t) => { status.textContent = t; status.hidden = !t; };
let starting = false;
async function switchOn() {
  const go = $("go");
  if (node) {                                                    // loaded, waiting for a tap to let the sound out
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
    ac = ac || new AC({ sampleRate: 44100, latencyHint: "interactive" });
    ac.resume().catch(() => {});                                  // inside the tap: iOS wants it here
    const [wasm, sectors] = await Promise.all([
      fetch("skiff-hd.wasm").then((r) => { if (!r.ok) throw new Error(`skiff-hd.wasm: ${r.status}`); return r.arrayBuffer(); }),
      loadFlash()]);
    let n;
    try { n = ac.audioWorklet ? await workletNode() : await inlineNode(); }
    catch (err) { console.warn("AudioWorklet unavailable, running inline:", err); n = await inlineNode(); }
    await new Promise((res, rej) => {
      n.port.onmessage = (e) => {
        const m = e.data;
        if (m.type === "ready") res();
        else if (m.type === "error") rej(new Error(m.message));
        else if (m.type === "frame") onFrame(m);
      };
      n.port.postMessage({ type: "load", wasm, sectors, master: masterValue, hi: hiScale }, [wasm]);
    });
    node = n;
    await Promise.race([ac.resume(), new Promise((r) => setTimeout(r, 800))]).catch(() => {});
    if (ac.state === "running") $("start").hidden = true;
    else { go.textContent = "Tap to play"; go.disabled = false; }  // no sound without a tap here
    if (ac.sampleRate !== 44100) console.warn(`Playing at ${ac.sampleRate} Hz: the pitch is off by ${(1200 * Math.log2(ac.sampleRate / 44100)).toFixed(0)} cents.`);
    syncButtons(true);
    syncKeys(true);
    send({ type: "visible", on: !document.hidden });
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
const loadEl = $("load");
function onFrame(m) {
  if (m.hi) drawHi(m.hi);
  if (m.fb) drawScreen(m.fb);
  if (m.leds) drawLights(lastLeds = m.leds, m.anim);
  if (m.sectors) saveFlash(m.sectors);
  if (m.load !== undefined) {
    const pct = Math.round(m.load * 100);
    loadEl.textContent = `DSP ${Math.max(pct, 1)}%`;
    loadEl.hidden = false;
    loadEl.classList.toggle("hot", pct >= 85);
  }
}
$("go").addEventListener("click", switchOn);
document.addEventListener("visibilitychange", () => {
  send({ type: "visible", on: !document.hidden });
  if (document.hidden) releaseAll();
  else if (ac && ac.state !== "running") ac.resume().catch(() => {});
});
// iOS can suspend the audio (a call, another app): a tap anywhere brings it back
stage.addEventListener("pointerdown", () => { if (ac && ac.state !== "running") ac.resume().catch(() => {}); }, true);

// ------------------------------------------------------------------ the menu
const sheetBack = $("sheetBack");
function openSheet() { if (!sheetBack.hidden) return; releaseAll(); sheetBack.hidden = false; }
function closeSheet() { sheetBack.hidden = true; disarm(); }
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
screenReady = true;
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
if (!NATIVE && "serviceWorker" in navigator && location.protocol === "https:")
  navigator.serviceWorker.register("sw.js").catch(() => {});

// in the app the audio may start without a tap; elsewhere the button waits for one
if (NATIVE) switchOn();
