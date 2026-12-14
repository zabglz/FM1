#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""web/hub/meta.json: what the library sorts and groups by, from the FM-1 Firmware Hub's catalog.json.

Per firmware (by the Hub's id): k its kind (synth, groove, drums, chords, tracker, other, dev), g generative,
i installs, w installs in the last week, a the date it was added. The page uses the Hub's live catalog when it is
online and this copy when it is not.

usage: tools/make-meta.py CATALOG.json [web/hub/meta.json]
       (CATALOG.json: https://thefirmwarehub.com/catalog.json, saved, or a mirror's copy)
"""
import json
import sys

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else "web/hub/meta.json"
with open(src, encoding="utf-8") as fh:
    cat = json.load(fh)
fw = {}
for f in cat.get("firmwares", []):
    if not isinstance(f, dict) or not isinstance(f.get("id"), str):
        continue
    kind = f.get("kind")
    if isinstance(kind, list):
        kind = kind[0] if kind else None
    m = {"k": kind if isinstance(kind, str) else "other"}
    if f.get("generative"):
        m["g"] = 1
    for key, short in (("installs", "i"), ("installs7", "w")):
        n = f.get(key)
        if isinstance(n, int) and n > 0:
            m[short] = n
    if isinstance(f.get("added"), str):
        m["a"] = f["added"][:10]
    fw[f["id"]] = m
with open(out, "w", encoding="utf-8") as fh:
    json.dump({"updated": cat.get("updated", ""), "fw": fw}, fh, separators=(",", ":"), sort_keys=True)
    fh.write("\n")
print(f"{out}: {len(fw)} firmwares, catalog of {cat.get('updated', '?')}")
