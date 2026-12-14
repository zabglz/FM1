// The firmware library, end to end with a stand-in emulator: serve web/, switch on (Skiff), open the library, start a
// Hub firmware, play it, save, restart offline, go back to Skiff. The emulator's site is replaced by a fake worklet that
// speaks fm1-emu's protocol (web/worklet.js) and reports what it is sent; the Hub's packages come from a local mirror.
//   node tools/hub-test.mjs <mirror fw dir> [outdir]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const ROOT = fileURLToPath(new URL("../web/", import.meta.url));
const MIRROR = process.argv[2];
const OUT = process.argv[3] || ".";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".woff": "font/woff" };
const server = createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (p.endsWith("/")) p += "index.html";
  try { const b = await readFile(join(ROOT, p)); res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.on("listening", r));
const url = `http://127.0.0.1:${server.address().port}/`;

const FAKE_WORKLET = `
class Fake extends AudioWorkletProcessor {
  constructor() {
    super();
    this.t = 0; this.seq = -1; this.flash = null;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === "boot") {
        const pkg = new Uint8Array(m.package);
        if (!(m.wasm instanceof ArrayBuffer) || pkg.length < 1024) { this.port.postMessage({ type: "error", seq: m.seq, message: "boot: bad" }); return; }
        const base = new Uint8Array(65536); base.set(pkg.subarray(0, 4096));
        this.flash = base.slice();
        const s = new Uint8Array(m.sectors);
        for (let i = 0; i + 4100 <= s.length; i += 4100) {
          const off = new DataView(s.buffer, i, 4).getUint32(0, true);
          this.flash.set(s.subarray(i + 4, i + 4100), off);
        }
        this.seq = m.seq; this.paused = false;
        this.port.postMessage({ type: "echo", m: { type: "boot", mhz: m.mhz, sectors: s.length, pkg: pkg.length, restored: this.flash[8192] } });
        this.port.postMessage({ type: "booted", seq: m.seq, board: 0, revision: 1, base, flash: this.flash.slice() });
        return;
      }
      if (m.type === "snapshot") {
        if (m.pause) this.paused = true;
        this.flash[8192] = 77;                        // the firmware saved something
        this.port.postMessage({ type: "snapshot", seq: this.seq, request: m.request, revision: 2, flash: this.flash.slice() });
        return;
      }
      this.port.postMessage({ type: "echo", m });
    };
  }
  process(_i, outs) {
    if (this.seq < 0 || this.paused) return true;
    if ((this.t += 128) >= 1470) {
      this.t = 0;
      const lcd = new Uint16Array(57600).fill(0xF800); // red, the top fifth blue
      lcd.fill(0x001F, 0, 240 * 48);
      const leds = new Float32Array(41); leds[12] = 1; leds[14] = 0.3;
      this.port.postMessage({ type: "frame", seq: this.seq, lcd, leds, busy: 1, quanta: 10, frames: 128, playing: true });
    }
    return true;
  }
}
registerProcessor("fm1", Fake);`;

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: 1133, height: 744 }, deviceScaleFactor: 1 });
let offline = false, fwFetches = [];
await ctx.route("https://joakimeriksson.github.io/fm1-emu/**", (r) => {
  const u = new URL(r.request().url());
  if (offline) return r.abort();
  if (u.pathname.endsWith("/fm1-emu/")) return r.fulfill({ body: '<script type="module" src="main.js?v=test"></script>', contentType: "text/html" });
  if (u.pathname.endsWith("fm1_web.wasm")) return r.fulfill({ body: Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]), contentType: "application/wasm", headers: { "access-control-allow-origin": "*" } });
  if (u.pathname.endsWith("worklet.js")) return r.fulfill({ body: FAKE_WORKLET, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" } });
  return r.fulfill({ status: 404 });
});
await ctx.route("https://thefirmwarehub.com/**", async (r) => {
  const u = new URL(r.request().url());
  if (offline) return r.abort();
  if (u.pathname.startsWith("/fw/")) {
    fwFetches.push(u.pathname);
    try { return r.fulfill({ body: await readFile(join(MIRROR, u.pathname.slice(4))), headers: { "access-control-allow-origin": "*" } }); }
    catch { return r.fulfill({ status: 404 }); }
  }
  return r.fulfill({ status: 404 });
});
await ctx.route("https://raw.githubusercontent.com/**", (r) => r.fulfill({ status: 404 }));

const page = await ctx.newPage();
const errors = [], echoes = [];
page.on("pageerror", (e) => errors.push(String(e)));
// (the cards' pictures: not served here)
page.on("console", (m) => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
await page.exposeFunction("echo", (m) => echoes.push(m));
await page.addInitScript(() => {
  const P = window.AudioWorkletNode;
  window.AudioWorkletNode = class extends P {
    constructor(...a) { super(...a); this.port.addEventListener("message", (e) => { if (e.data.type === "echo") window.echo(e.data.m); }); }
  };
});

let fail = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fail++; };
// the screen as shown: the GPU-enlarged one (other firmwares, sharp) or the plain canvas
const screenAt = (fx = 0.5, fy = 0.5) => page.evaluate(([fx, fy]) => {
  const gl = document.getElementById("screenGL"), c = gl.hidden ? document.getElementById("screen") : gl;
  const t = document.createElement("canvas");
  t.width = c.width; t.height = c.height;
  const x = t.getContext("2d");
  x.drawImage(c, 0, 0);
  const d = x.getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data;
  return { gl: !gl.hidden, w: c.width, rgb: [d[0], d[1], d[2]] };
}, [fx, fy]);
const tap = async (sel) => { await page.locator(sel).dispatchEvent("pointerup", { bubbles: true }); };
const press = async (loc, id = 7) => {
  await loc.dispatchEvent("pointerdown", { pointerId: id, bubbles: true });
  await page.waitForTimeout(60);
  await loc.dispatchEvent("pointerup", { pointerId: id, bubbles: true });
  await page.waitForTimeout(80);
};

await page.goto(url);
await page.click("#go");
await page.waitForFunction(() => document.getElementById("start").hidden, null, { timeout: 15000 });
await page.waitForTimeout(1500);
check((await screenAt()).w > 240, "Skiff starts with the sharp screen");

// the library
await tap("#libBtn");
await page.waitForSelector(".fw[data-id=felucca]", { timeout: 10000 });
const cards = await page.locator(".fw").count();
check(cards >= 40, `library lists cards (${cards} painted)`);
await page.screenshot({ path: `${OUT}/library.png` });
// typed key by key, as on a keyboard: the letters go into the field, not to the player's keys
await page.click("#libSearch");
await page.keyboard.type("felucca salt", { delay: 15 });
await page.waitForTimeout(300);
check((await page.inputValue("#libSearch")) === "felucca salt", "typing into search works (keys not taken by the player)");
const found = await page.locator(".fw .name").allTextContents();
check(found.length >= 1 && found.every((t) => /felucca|salt/i.test(t)), `search narrows the list (${found.join(", ")})`);
await page.fill("#libSearch", "");
await page.waitForTimeout(300);
await page.click(".fw[data-id=felucca]");
await page.waitForSelector("#fwDetailBack:not([hidden])");
check((await page.textContent("#fwdName")) === (await page.textContent(".fw[data-id=felucca] .name")) && await page.isVisible("#fwPlay"),
      "a card opens its details, with Play");
await page.click("#fwPlay");
await page.waitForFunction(() => document.getElementById("libBack").hidden, null, { timeout: 15000 });
await page.waitForTimeout(600);
check((await page.textContent("#sheetTitle")).startsWith("Felucca"), "the menu names the firmware");
const s1 = await screenAt();
check(s1.gl && s1.w > 240 && s1.rgb[0] > 200 && s1.rgb[1] < 20, `the emulator's LCD is drawn sharp, on the GPU (${JSON.stringify(s1)})`);
const edge = await screenAt(0.5, 0.1);
check(edge.rgb[2] > 200 && edge.rgb[0] < 40, `the picture's top half is its top (${JSON.stringify(edge)})`);
check(await page.locator(".btn", { hasText: "PLAY" }).evaluate((b) => b.classList.contains("lit")), "the PLAY LED (matrix 12) lights PLAY");
const bootEcho = echoes.find((m) => m.type === "boot");
check(bootEcho && bootEcho.mhz === 100 && bootEcho.pkg > 1024, `booted with the package at 100 MHz (${JSON.stringify(bootEcho)})`);
check(fwFetches.some((p) => /felucca-1\.8\.4/.test(p)), `downloaded from the Hub (${fwFetches})`);
await page.screenshot({ path: `${OUT}/hub-firmware.png` });
await tap("#menuBtn");
await page.click("[data-screen='pixel']");
const s1p = await screenAt();
check(!s1p.gl && s1p.w === 240 && s1p.rgb[0] > 200, `Original pixels: the plain 240 x 240 (${JSON.stringify(s1p)})`);
await page.click("[data-screen='sharp']");
check((await screenAt()).gl, "Sharp again: the GPU one");
await page.click("#sheetClose");

// controls -> the emulator's ids
echoes.length = 0;
await press(page.locator(".btn", { hasText: "FX" }).first());
await press(page.locator(".btn", { hasText: "OCT" }).first(), 8);
for (const k of [0, 26]) {                           // the keybed finds the key under the finger: a real pointer
  const b = await page.locator(`.key[data-key='${k}']`).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { delay: 60 });
  await page.waitForTimeout(80);
}
const keys = echoes.filter((m) => m.type === "key").map((m) => `${m.id}${m.down ? "v" : "^"}`);
check(JSON.stringify(keys) === JSON.stringify(["2v", "2^", "0v", "0^", "14v", "14^", "40v", "40^"]), `buttons and keys -> matrix ids (${keys})`);
const drag = async (sel) => {
  const kb = await page.locator(sel).boundingBox();
  await page.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2);
  await page.mouse.down();
  await page.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2 - 60, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(100);
};
await drag(".knob[aria-label='KNOB 1']");
await drag(".knob[aria-label='PRESETS']");
await drag(".knob.master");
const enc = [...new Set(echoes.filter((m) => m.type === "enc").map((m) => m.enc))];
check(JSON.stringify(enc) === "[2,6]", `KNOB 1 -> enc 2, PRESETS -> enc 6 (${enc})`);
check(echoes.some((m) => m.type === "pot" && m.value >= 0 && m.value <= 1023), "MASTER -> pot");

// the clock: restart, saving first
await tap("#menuBtn");
check(!(await page.locator("[data-for=emu]").isHidden()) && await page.locator("[data-for=skiff]").isHidden(), "the menu shows this firmware's section");
echoes.length = 0;
await page.click("[data-mhz='160']");
await page.waitForTimeout(800);
const re = echoes.find((m) => m.type === "boot");
check(re && re.mhz === 160 && re.sectors === 4100 && re.restored === 77, `restarted at 160 MHz with its save (${JSON.stringify(re)})`);
await page.click("#sheetClose");

// a reload, offline: the firmware, the emulator and the save come from the device
offline = true;
fwFetches = [];
await page.reload();
await page.click("#go");
await page.waitForFunction(() => document.getElementById("start").hidden, null, { timeout: 15000 });
await page.waitForTimeout(800);
check((await page.textContent("#sheetTitle")).startsWith("Felucca") && fwFetches.length === 0, "after a reload, offline, the same firmware starts");
const re2 = echoes.filter((m) => m.type === "boot").pop();
check(re2 && re2.restored === 77 && re2.mhz === 160, `with its save and clock (${JSON.stringify(re2)})`);

// back to Skiff
await tap("#libBtn");
await page.waitForSelector(".fw[data-id=skiff]");
const onDev = await page.locator("h3", { hasText: "On this device" }).count();
check(onDev === 1 && await page.locator(".fw[data-id=felucca] .tag.now").count() === 1, "felucca is on this device, playing");
await page.click(".fw[data-id=skiff]");
await page.click("#fwPlay");
await page.waitForFunction(() => document.getElementById("libBack").hidden, null, { timeout: 15000 });
await page.waitForTimeout(1500);
const s2 = await screenAt();
check((await page.textContent("#sheetTitle")) === "Skiff 2.8" && s2.w > 240, `Skiff again, sharp (${JSON.stringify(s2)})`);
const lit = await page.evaluate(() => {
  const c = document.getElementById("screen"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i] + d[i + 1] + d[i + 2] > 60) n++;
  return n;
});
check(lit > 500, `Skiff draws (${lit})`);
await page.screenshot({ path: `${OUT}/skiff-again.png` });

// the keyboard's handle: up for bigger keys, never more than half; double-tap: back
const geo = () => page.evaluate(() => {
  const d = document.getElementById("dock").getBoundingClientRect(), s = document.getElementById("stage").getBoundingClientRect();
  return { dock: Math.round(d.height), top: Math.round(d.top), stageW: Math.round(s.width), stageBottom: Math.round(s.bottom), h: innerHeight };
});
const g0 = await geo();
const dragGrip = async (dy) => {
  const gb = await page.locator("#grip").boundingBox();
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
  await page.mouse.down();
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2 + dy, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
};
await dragGrip(-150);
const g1 = await geo();
check(g1.dock > g0.dock + 120 && Math.abs(g1.stageW - g0.stageW) <= 1 && g1.stageBottom <= g1.top && g1.top - g1.stageBottom < 12,
      `dragging up makes the keys bigger; the panel still fills the width and the space above them (${JSON.stringify([g0, g1])})`);
await page.screenshot({ path: `${OUT}/big-keys.png` });
await dragGrip(-600);
const g2 = await geo();
check(g2.dock <= g2.h / 2 + 1 && g2.dock >= g2.h / 2 - 2, `at most half the screen (${JSON.stringify(g2)})`);
await page.reload();
const g3 = await geo();
check(g3.dock === g2.dock, `kept after a reload (${g3.dock})`);
await page.click("#go");
await page.waitForFunction(() => document.getElementById("start").hidden, null, { timeout: 15000 });
const gb2 = await page.locator("#grip").boundingBox();
await page.mouse.click(gb2.x + gb2.width / 2, gb2.y + gb2.height / 2);
await page.waitForTimeout(100);
await page.mouse.click(gb2.x + gb2.width / 2, gb2.y + gb2.height / 2);
await page.waitForTimeout(150);
check((await geo()).dock === g0.dock, "double-tap: the usual size again");
const b0 = await page.locator(".key[data-key='0']").boundingBox();
await page.mouse.click(b0.x + b0.width / 2, b0.y + b0.height / 2, { delay: 60 });

// a bad package from the device: refused, Skiff keeps playing
await tap("#libBtn");
await page.setInputFiles("#libFile", { name: "nothing.fwsc", mimeType: "application/octet-stream", buffer: Buffer.from("tiny") });
await page.waitForTimeout(300);
check(/Could not open/.test(await page.textContent("#libStatus")), "a file that isn't a package is refused");

// the kinds and the sort: Drums lists only drums, A-Z is in order
await page.click("[data-chip=drums]");
await page.click("[data-sort=az]");
await page.waitForTimeout(300);
const drumNames = await page.locator(".fw-grid .fw .name").allTextContents();
const kbs = await page.locator(".fw-grid .fw .kb").allTextContents();
check(drumNames.length > 5 && kbs.every((k) => k === "D")
      && drumNames.every((n, i) => !i || drumNames[i - 1].localeCompare(n, undefined, { sensitivity: "base", numeric: true }) <= 0),
      `Drums, A-Z (${drumNames.length}: ${drumNames.slice(0, 4).join(", ")}…)`);
await page.click("[data-chip=all]");
await page.click("[data-sort=popular]");

// removing a firmware from its details: two taps, then it is off the device (and its saves with it)
await page.click(".fw[data-id=felucca]");
await page.waitForSelector("#fwRemove:visible");
await page.click("#fwRemove");
await page.click("#fwRemove");
await page.waitForFunction(() => document.getElementById("fwDetailBack").hidden);
await page.waitForTimeout(300);
const gone = await page.evaluate(async () => {
  const keys = await (await caches.open("fm1-hub-v1")).keys();
  return !keys.some((r) => r.url.includes("/__cache/pkg/felucca"));
});
check(gone && await page.locator(".fw[data-id=felucca] .tag").count() === 0, "Remove from its details takes it off the device");
await page.click("#libClose");

check(errors.length === 0, `no errors ${JSON.stringify(errors)}`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
