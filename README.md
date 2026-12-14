# FM1 Skiff: an iPad app

**Skiff**, the six-track groovebox firmware for the **M‑VAVE FM‑1**, as an app for the iPad mini (and any iPad or iPhone).
It runs the real Skiff 2.8 firmware, entirely on the device, with no network needed. It can also run the other 400-odd firmwares listed on [The FM‑1 Firmware Hub](https://thefirmwarehub.com), from its **Firmware** button. The panel is redrawn for touch:

- **Landscape**: the FM‑1's own layout. MASTER, SELECT, PRESETS and ALGORITHM sit on the left, the screen in the middle, KNOB 1–4 and the twelve buttons on the right, and the 27 keys along the bottom.
- **Portrait**: the screen at the top, the knobs and buttons below it, and the keys at the bottom.

<p>
<img src="docs/landscape.png" alt="FM1 Skiff in landscape on an iPad mini" width="560">
<img src="docs/portrait.png" alt="FM1 Skiff upright" width="250">
</p>

**What works:**

- **Multi-touch.** Hold HOME with one finger and press a key with another, just as on the unit. Slide a finger along the keys to play each note in turn.
- **Knobs.** Drag a knob up or down (or sideways) to turn it. Three speeds are in the ⋯ menu.
- **Sharp HD screen.** Skiff's own high-resolution renderer redraws the screen's text, icons and rings at 4× from their outlines, so it's crisp instead of blocky. Other firmwares only give the emulator a 240 × 240 picture. For those, the picture is enlarged on the GPU with Hyllian's xBR filter, which smooths stair-stepped edges and curves while keeping text crisp. The ⋯ menu switches back to the original pixels.
- **Orange body.** The panel is dressed like the orange FM‑1: printed in black, with dark knobs, buttons and keys set in black wells, and amber LEDs. The ⋯ menu switches to graphite.
- **Sound in Silent mode.** The web version asks iOS to play like a music app, so Silent mode doesn't mute it. The ⋯ menu has a test beep to check the sound path.
- **Adjustable keyboard.** Drag the handle above the keys up to make them bigger, up to half the screen; the panel above always fills the rest of the screen. Its rows give up height first, so the knobs and buttons stay full size as long as they can. When the space above the keys gets wider than it is tall, the panel switches to the side-by-side layout. Drag down to make the keys smaller, or double-tap the handle to put it back. The size is remembered separately for landscape and portrait.
- **Lights and icons.** The button and key lights work as on the unit, including breathing, dim and the green PLAY, and every button has an icon.
- **Drum pads.** In ⋯ › Play with, choose Drum pads to swap the keyboard for 16 pads. They are the 16 keys from the first C, with pad 1 at the bottom left. On a DRUM or DRUM‑X track that C is the kick, so the pads follow the General MIDI pad map that most pad controllers use: kick, rim, snare, clap, hats, toms, crash, ride. On other tracks they play notes. The grid is 8 × 2 or 4 × 4, whichever keeps the pads squarest at the current size. Each strike is its own hit; sliding a finger doesn't play the next pad. The pads have their own size setting, separate from the keys.
- **Edge to edge.** The orange body fills the whole screen, under the status bar and the home indicator. The knobs and buttons stay below the strip iPadOS blurs at the top.
- **No accidental zoom.** iOS's magnifier, text selection and double-tap zoom are off while you play.
- **Updates on the next open.** A new version downloads in the background. If you haven't switched the player on yet, the app reloads into it straight away.
- **Firmware library.** The **Firmware** button at the top lists every firmware on the FM‑1 Firmware Hub as screen tiles. Filter by the Hub's kinds (Synth, Groovebox, Drums, Generative, Chords, Tracker, Other) or what's on the iPad, sort by Popular, This week, Newest or A–Z, or search. Tap a tile for its details: what it is, its installs, and Play or Remove from this device. Kinds and counts come from the Hub when online, otherwise from a copy shipped with the app (`tools/make-meta.py` refreshes it). You can also open a `.fwsc` file from the Files app, for example M‑VAVE's own firmware or a build of your own.
  - The first time, it also downloads the FM‑1 emulator (by Joakim Eriksson) that runs them, the same engine as the Hub's own player.
  - Everything is kept on the iPad afterwards, so a firmware you have played before starts offline.
  - The app remembers the last firmware and opens with it.
  - Each firmware keeps its own saves.
  - The ⋯ menu sets the emulated clock for the running firmware (80–160 MHz) and can erase its saves or remove it.
  - Skiff stays built in, with its sharp screen. The others show the FM‑1's 240 × 240 screen as it is.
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
  upscale.js                  the sharp screen for the other firmwares: xBR-lv2 in WebGL (MIT, Hyllian)
  hub.js hub/                 the Firmware Hub's firmwares: catalog (from fm1-emu), downloads, the emulator, saves per firmware
  sw.js manifest.webmanifest  offline web app
FM1Skiff.swiftpm/         the iOS app (Swift Playgrounds / Xcode)
  App/FM1SkiffApp.swift       full-screen SwiftUI app, audio session, keeps the screen awake
  App/PlayerWebView.swift     WKWebView + bridge: saves to Documents, backup share sheet, reloads
  App/LocalServer.swift       serves Web/ on 127.0.0.1 (a secure context for AudioWorklet), offline; fetches firmwares for the page
  App/MIDIBridge.swift        CoreMIDI in → the FM-1's MIDI IN
  Web/                        a copy of web/ (tools/sync-web.sh)
tools/smoke.mjs           headless test: boots Skiff at iPad mini sizes, presses keys, takes screenshots
tools/hub-test.mjs, tools/pads-test.mjs        headless test of the firmware library, with a stand-in emulator and a local copy of the Hub's packages
tools/sync-web.sh         copies web/ into the app package
```

The engine is not an instruction-level emulator. It is Skiff's own source, compiled to WebAssembly against a simulated FM‑1, so it is light enough for an iPad mini. It runs in an AudioWorklet. Where that is missing, it falls back to the same processor on the main thread. Saves are the FM‑1 flash sectors that hold data, stored in the same format as Skiff's own Try page.

Every other firmware runs on [fm1-emu](https://github.com/joakimeriksson/fm1-emu), which emulates the whole chip, so any update package (`.fwsc`) runs unchanged. It is heavier than Skiff's own build, and the CPU chip at the top shows how much of the iPad it uses.
- **Not bundled.** The emulator's WebAssembly and worklet come from its site (`joakimeriksson.github.io/fm1-emu`) the first time a Hub firmware starts.
- **Where packages come from.** Each package comes from the Hub. If the Hub doesn't have it, the app tries the Hub's GitHub mirror, then the author's own site.
- **Kept on the device.** Everything is kept in the page's Cache Storage, and each firmware's saves go in IndexedDB.
- **In the iOS app,** these downloads go through the app's own fetcher (`/__native/fetch`, limited to the Hub, GitHub and `*.github.io`).
- **The catalog** in `web/hub/` is fm1-emu's (`web/firmwares.json` and `shots/shots.json` @ `59842ca`). Firmwares the Hub adds later show up too, marked untested.

**Developing:** edit `web/`, then serve it with `python3 -m http.server -d web 8000` and open http://localhost:8000. Run `node tools/smoke.mjs` to check it boots, and `tools/sync-web.sh` to update the app's copy. After changing files in `web/`, raise `VERSION` in `web/sw.js` so installed web apps pick up the change.

**Updating Skiff:** copy `webapp/editor/felucca_cast.wasm` from the `gh-pages` branch of [illuminus5/skiff](https://github.com/illuminus5/skiff) to `web/skiff-hd.wasm`. It's the build with `-DFELUCCA_HIRES=1`, and its sources are `web/emu/` on `main`. Then update the version shown in `web/index.html`. `engine.js` follows Skiff's `web/emu/worklet.js`.

## Credits and license

- **Skiff** by illuminus5: https://github.com/illuminus5/skiff (GPL‑3.0‑only). Bundled here is Skiff 2.8's high-resolution browser build, `skiff-hd.wasm` (the editor's `felucca_cast.wasm`, sha256 `9f19ac26…dda4825`), taken from `gh-pages` @ `1395473`. It plays sample for sample the same as Skiff's Try build. Its source is `web/emu/` @ `8df2d05`.
- **Felucca** by Leo Kuroshita / Hügelton Instruments. The browser build follows charlesvestal's **fm1-x0x**.
- The DotGothic16 font is under the SIL OFL 1.1 (`web/fonts/OFL.txt`).
- **xBR-lv2** shader by Hyllian (MIT; the notice is in `web/upscale.js`), ported from libretro's `glsl-shaders`.
- **FM-1 emulator** by Joakim Eriksson: https://github.com/joakimeriksson/fm1-emu (MIT, `web/hub/FM1-EMU-LICENSE.txt`). It runs the Hub's firmwares and is downloaded from its site at run time. The firmware catalog in `web/hub/` is from it.
- **The firmwares** in the library belong to their authors, under their own licenses (listed on the Hub). They are downloaded from [The FM‑1 Firmware Hub](https://thefirmwarehub.com) or the author's site when you pick them, and are not part of this repository.

Because it bundles GPL‑3.0 code, this project is **GPL‑3.0‑only** (see `LICENSE`).

M‑VAVE and FM‑1 are trademarks of their owners. This app is not affiliated with or endorsed by M‑VAVE, the Firmware Hub, or the Skiff authors.
