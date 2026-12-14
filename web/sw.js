// SPDX-License-Identifier: GPL-3.0-only
// FM1 Skiff, the web version: keep every file so it opens and plays with no network. Bump VERSION when files change.
const VERSION = "fm1-skiff-2";
const FILES = ["./", "index.html", "app.css", "app.js", "engine.js", "skiff-hd.wasm", "manifest.webmanifest",
               "fonts/DotGothic16-subset.woff", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
