// SPDX-License-Identifier: GPL-3.0-only
// FM1 Skiff, the web version: keep every file so it opens and plays with no network. Bump VERSION when files change.
const VERSION = "fm1-skiff-12";
const FILES = ["./", "index.html", "app.css", "app.js", "engine.js", "hub.js", "upscale.js", "hub/firmwares.json", "hub/shots.json", "hub/meta.json",
               "skiff-hd.wasm", "manifest.webmanifest",
               "fonts/DotGothic16-subset.woff", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION)
    // straight from the server, past the browser's HTTP cache, so a new version never keeps an old file
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("fm1-skiff-") && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  // this site's own files only: the Hub's firmwares and the emulator are kept by hub.js, in its own cache
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
