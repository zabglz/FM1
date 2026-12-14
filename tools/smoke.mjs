// Smoke test: serve web/, boot Skiff at iPad mini sizes, press controls, take screenshots.
//   node tools/smoke.mjs [outdir]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const ROOT = fileURLToPath(new URL("../web/", import.meta.url));
const OUT = process.argv[2] || ".";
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

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
let fail = 0;
for (const [name, w, h] of [["landscape", 1133, 744], ["portrait", 744, 1133]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(m.text()); });
  await page.goto(url);
  await page.screenshot({ path: `${OUT}/${name}-start.png` });
  await page.click("#go");
  await page.waitForFunction(() => document.getElementById("start").hidden, null, { timeout: 15000 });
  await page.waitForTimeout(2500);                       // the boot picture, then HOME
  const lit = await page.evaluate(() => {
    const c = document.getElementById("screen").getContext("2d").getImageData(0, 0, 240, 240).data;
    let n = 0; for (let i = 0; i < c.length; i += 4) if (c[i] + c[i + 1] + c[i + 2] > 60) n++;
    return n;
  });
  // press PLAY, hold a key, turn KNOB 1
  const play = page.locator(".btn", { hasText: "PLAY" });
  await play.dispatchEvent("pointerdown", { pointerId: 5, bubbles: true });
  await page.waitForTimeout(120);
  await play.dispatchEvent("pointerup", { pointerId: 5, bubbles: true });
  await page.waitForTimeout(1500);
  const playing = await page.evaluate(() => [...document.querySelectorAll(".btn")].find((b) => b.textContent.startsWith("PLAY")).className);
  const load = await page.textContent("#load");
  await page.screenshot({ path: `${OUT}/${name}-on.png` });
  console.log(`${name}: lit pixels=${lit} PLAY class="${playing}" load="${load}" errors=${JSON.stringify(errors)}`);
  if (lit < 500) fail++;
  await page.close();
}
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
