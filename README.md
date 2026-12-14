# FM1 Skiff: an iPad app

**Skiff**, the six-track groovebox firmware for the **M‑VAVE FM‑1**, as an app for the iPad mini (and any iPad or iPhone).
It runs the real Skiff 2.8 firmware, entirely on the device, with no network needed. The panel is redrawn for touch:

- **Landscape**: the FM‑1's own layout. MASTER, SELECT, PRESETS and ALGORITHM sit on the left, the screen in the middle, KNOB 1–4 and the twelve buttons on the right, and the 27 keys along the bottom.
- **Portrait**: the screen at the top, the knobs and buttons below it, and the keys at the bottom.

<p>
<img src="docs/landscape.png" alt="FM1 Skiff in landscape on an iPad mini" width="560">
<img src="docs/portrait.png" alt="FM1 Skiff upright" width="250">
</p>

**What works:**

- **Multi-touch.** Hold HOME with one finger and press a key with another, just as on the unit. Slide a finger along the keys to play each note in turn.
- **Knobs.** Drag a knob up or down (or sideways) to turn it. Three speeds are in the ⋯ menu.
- **Sharp HD screen.** Skiff's own high-resolution renderer redraws the screen's text, icons and rings at 4× from their outlines, so it's crisp instead of blocky. The ⋯ menu switches back to the original pixels.
- **Lights and icons.** The button and key lights work as on the unit, including breathing, dim and the green PLAY, and every button has an icon.
- **No accidental zoom.** iOS's magnifier, text selection and double-tap zoom are off while you play, and the panel stays clear of the status bar.
- **Saves.** Patterns, songs, sounds and settings saved with the FM‑1's own SAVE are kept on the iPad. In the ⋯ menu you can save a backup file, load one, or erase everything.
- **MIDI in (in the app).** A USB or Bluetooth MIDI keyboard plays into the emulated FM‑1's MIDI IN jack.
- **Hardware keyboard.** It uses the same key map as Skiff's own "Try" page (listed in the ⋯ menu).
- **Screen stays awake.** The iPad doesn't go to sleep while the app is open.

**Not here:** USB (the editor, MIDI out, USB audio) and the TRS MIDI jack, the same as Skiff's own browser build.

## Put it on your iPad

### A. Swift Playgrounds, on the iPad itself (no Mac)

1. Install **Swift Playgrounds** (free) from the App Store.
2. On the iPad, open this repository on GitHub in Safari: **Code → Download ZIP**. Then open the ZIP in Files to unzip it.
3. In Files, tap **`FM1Skiff.swiftpm`**. It opens in Swift Playgrounds.
4. Press **▶ Run**. Use the full-screen button to play.

Your saves stay in the app's Documents folder between runs.

Swift Playgrounds runs the app inside Playgrounds. To get a separate Home Screen icon you need one of two things: **App Settings → Upload to App Store Connect** (TestFlight, which needs a paid Apple Developer account), or option B.

### B. Xcode on a Mac: a real Home Screen app

1. Open `FM1Skiff.swiftpm` in Xcode 15 or later.
2. Choose your iPad as the run destination. Under **Signing & Capabilities**, choose your team (a free Apple ID works).
3. Press Run. With a free Apple ID, the app has to be re-run from Xcode every 7 days.

### C. The web version: quickest, Home Screen icon, offline

This repository publishes `web/` to GitHub Pages. To set that up once: **Settings → Pages → Source: GitHub Actions**. After that, every push to the default branch (or `main`) deploys it, to https://zabglz.github.io/FM1/.

Open the Pages address on the iPad in Safari, then **Share → Add to Home Screen**. It then opens full screen from its own icon, and keeps working offline after the first visit. Safari has no Web MIDI, so MIDI input only works in the app (options A and B).

## How it works

```
web/                      the app's front end (also the web version)
  index.html app.css app.js   iPad-first panel: layout, multi-touch, knobs, lights, saves, menu
  skiff-hd.wasm engine.js     Skiff 2.8's own browser build with its HD screen: the firmware against a simulated FM-1 (GPL-3.0)
  sw.js manifest.webmanifest  offline web app
FM1Skiff.swiftpm/         the iOS app (Swift Playgrounds / Xcode)
  App/FM1SkiffApp.swift       full-screen SwiftUI app, audio session, keeps the screen awake
  App/PlayerWebView.swift     WKWebView + bridge: saves to Documents, backup share sheet, reloads
  App/LocalServer.swift       serves Web/ on 127.0.0.1 (a secure context for AudioWorklet), offline
  App/MIDIBridge.swift        CoreMIDI in → the FM-1's MIDI IN
  Web/                        a copy of web/ (tools/sync-web.sh)
tools/smoke.mjs           headless test: boots Skiff at iPad mini sizes, presses keys, takes screenshots
tools/sync-web.sh         copies web/ into the app package
```

The engine is not an instruction-level emulator. It is Skiff's own source, compiled to WebAssembly against a simulated FM‑1, so it is light enough for an iPad mini. It runs in an AudioWorklet. Where that is missing, it falls back to the same processor on the main thread. Saves are the FM‑1 flash sectors that hold data, stored in the same format as Skiff's own Try page.

**Developing:** edit `web/`, then serve it with `python3 -m http.server -d web 8000` and open http://localhost:8000. Run `node tools/smoke.mjs` to check it boots, and `tools/sync-web.sh` to update the app's copy. After changing files in `web/`, raise `VERSION` in `web/sw.js` so installed web apps pick up the change.

**Updating Skiff:** copy `webapp/editor/felucca_cast.wasm` from the `gh-pages` branch of [illuminus5/skiff](https://github.com/illuminus5/skiff) to `web/skiff-hd.wasm`. It's the build with `-DFELUCCA_HIRES=1`, and its sources are `web/emu/` on `main`. Then update the version shown in `web/index.html`. `engine.js` follows Skiff's `web/emu/worklet.js`.

## Credits and license

- **Skiff** by illuminus5: https://github.com/illuminus5/skiff (GPL‑3.0‑only). Bundled here is Skiff 2.8's high-resolution browser build, `skiff-hd.wasm` (the editor's `felucca_cast.wasm`, sha256 `9f19ac26…dda4825`), taken from `gh-pages` @ `1395473`. It plays sample for sample the same as Skiff's Try build. Its source is `web/emu/` @ `8df2d05`.
- **Felucca** by Leo Kuroshita / Hügelton Instruments. The browser build follows charlesvestal's **fm1-x0x**.
- The DotGothic16 font is under the SIL OFL 1.1 (`web/fonts/OFL.txt`).
- **FM-1 emulator** by Joakim Eriksson is the engine behind the Firmware Hub's player. It is not used here, but it is the place to go for other firmwares: https://github.com/joakimeriksson/fm1-emu (MIT).

Because it bundles GPL‑3.0 code, this project is **GPL‑3.0‑only** (see `LICENSE`).

M‑VAVE and FM‑1 are trademarks of their owners. This app is not affiliated with or endorsed by M‑VAVE, the Firmware Hub, or the Skiff authors.
