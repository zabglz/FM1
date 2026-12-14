// SPDX-License-Identifier: GPL-3.0-only
// The drum pads: the menu switch, 16 pads from the first C (the GM kick bottom left), one strike one key, the grid
// reshaping with the dock, and back to the keys. Playwright, Chromium, an iPad user agent; Skiff from web/.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ROOT = new URL("../web/", import.meta.url).pathname;   // usage: node tools/pads-test.mjs [shots dir]
const OUT = process.argv[2] || "/tmp";
const T = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json" };
const server = createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)); if (p.endsWith("/")) p += "index.html";
  try { const b = await readFile(join(ROOT, p)); res.writeHead(200, { "content-type": T[extname(p)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.on("listening", r));
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const UA = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
let fails = 0; const ok = (c, m) => { console.log(c ? "ok  " : "FAIL", m); if (!c) fails++; };
for (const [name, w, h] of [["land", 1133, 744], ["port", 744, 1133]]) {
  const page = await b.newPage({ viewport: { width: w, height: h }, userAgent: UA, hasTouch: true });
  const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
  await page.route("https://**", (r) => r.abort());
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.click("#go");
  await page.waitForFunction(() => document.getElementById("start").hidden);
  // switch through the menu
  await page.click("#menuBtn");
  await page.click("[data-surface=pads]");
  await page.click("#sheetClose");
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => {
    const vis = [...document.querySelectorAll("#keybed .key")].filter((d) => getComputedStyle(d).display !== "none");
    const rs = vis.map((d) => d.getBoundingClientRect());
    const kick = document.querySelector('#keybed .key[data-key="7"]').getBoundingClientRect();
    const bed = document.getElementById("keybed").getBoundingClientRect();
    let overlap = 0;
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i], c = rs[j]; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) overlap++; }
    return { n: vis.length, keys: vis.map((d) => +d.dataset.key).sort((a, b) => a - b).join(","), overlap,
             cols: getComputedStyle(document.getElementById("keybed")).getPropertyValue("--pad-cols"),
             kickBL: Math.abs(kick.left - bed.left) < 2 && Math.abs(kick.bottom - bed.bottom) < 2,
             padW: Math.round(rs[0].width), padH: Math.round(rs[0].height), dockH: Math.round(document.getElementById("dock").getBoundingClientRect().height),
             saved: JSON.parse(localStorage.getItem("fm1-skiff-prefs")).surface };
  });
  ok(st.n === 16 && st.keys === "7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22" && st.overlap === 0 && st.kickBL && st.saved === "pads", `${name}: 16 pads from the first C, kick bottom left, ${JSON.stringify(st)}`);
  await page.screenshot({ path: `${OUT}/pads-${name}.png` });
  // strike the snare pad, then slide onto the next: still the snare only
  const sn = await page.locator('#keybed .key[data-key="9"]').boundingBox();
  await page.mouse.move(sn.x + sn.width / 2, sn.y + sn.height / 2); await page.mouse.down();
  const held1 = await page.evaluate(() => [...document.querySelectorAll("#keybed .key.held")].map((d) => d.dataset.key).join(","));
  await page.mouse.move(sn.x + sn.width * 1.5, sn.y + sn.height / 2, { steps: 5 });
  const held2 = await page.evaluate(() => [...document.querySelectorAll("#keybed .key.held")].map((d) => d.dataset.key).join(","));
  await page.mouse.up();
  const held3 = await page.evaluate(() => document.querySelectorAll("#keybed .key.held").length);
  ok(held1 === "9" && held2 === "9" && held3 === 0, `${name}: a pad strike holds its key only, released on lift (${held1} / ${held2} / ${held3})`);
  // the grip: bigger pads, the grid may reshape, still 16 without overlap
  await page.evaluate(() => { const p = JSON.parse(localStorage.getItem("fm1-skiff-prefs")); p.keys = Object.assign({}, p.keys, { "pads-landscape": 0.5, "pads-portrait": 0.5 }); localStorage.setItem("fm1-skiff-prefs", JSON.stringify(p)); });
  await page.reload(); await page.click("#go"); await page.waitForFunction(() => document.getElementById("start").hidden); await page.waitForTimeout(400);
  const big = await page.evaluate(() => ({ cols: getComputedStyle(document.getElementById("keybed")).getPropertyValue("--pad-cols"), n: [...document.querySelectorAll("#keybed .key")].filter((d) => getComputedStyle(d).display !== "none").length }));
  ok(big.n === 16, `${name}: after a reload at half the screen, still pads (${JSON.stringify(big)})`);
  await page.screenshot({ path: `${OUT}/pads-${name}-big.png` });
  // and back to the keys: all 27, at their old size
  await page.click("#menuBtn"); await page.click("[data-surface=keys]"); await page.click("#sheetClose"); await page.waitForTimeout(300);
  const back = await page.evaluate(() => ({ n: [...document.querySelectorAll("#keybed .key")].filter((d) => getComputedStyle(d).display !== "none").length, pads: document.getElementById("keybed").classList.contains("pads"), top: document.querySelector('#keybed .key[data-key="0"]').style.top }));
  ok(back.n === 27 && !back.pads && back.top === "", `${name}: back to 27 keys (${JSON.stringify(back)})`);
  await page.screenshot({ path: `${OUT}/pads-${name}-keys.png` });
  ok(errs.length === 0, `${name}: no errors ${errs}`);
  await page.close();
}
await b.close(); server.close(); console.log(fails ? `${fails} FAIL` : "all ok"); process.exitCode = fails ? 1 : 0;
