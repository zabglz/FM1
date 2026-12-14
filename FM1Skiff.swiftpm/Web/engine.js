// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Leo Kuroshita (@kurogedelic), Hügelton Instruments; FM1 Skiff changes GPL-3.0-only.
// The Skiff engine in an AudioWorklet. After Skiff's web/emu/worklet.js (itself after charlesvestal/fm1-x0x), with
// one addition: the high-resolution screen. skiff-hd.wasm is Skiff 2.8's build with -DFELUCCA_HIRES=1 (the editor's
// felucca_cast.wasm, web/emu/hires.c): beside the unit's 240 x 240 picture it keeps one at a whole multiple s of
// that size, drawn from the firmware's own outlines (text, icons, rings) rather than enlarged pixels. Its sound and
// its 240 x 240 picture are the same as felucca.wasm's, sample for sample. Each render quantum asks for 128 frames;
// about 30 times a second the screen (only what changed), the lights and any changed flash go out.

// The flash the page keeps (storage.c's areas): only the sectors that hold something. {offset: bytes}
export const STORE_AREAS = [[0x97000, 0xE0000], [0xE5000, 0xE9000], [0xEA000, 0x100000]];
export function storeSectors(nor) {
  const out = {};
  for (const [a, b] of STORE_AREAS)
    for (let off = a; off < b; off += 4096) {
      const s = nor.subarray(off, off + 4096);
      if (s.some((v) => v !== 0xFF)) out[off] = s.slice();
    }
  return out;
}
export function restoreSectors(nor, sectors) {
  for (const [k, v] of Object.entries(sectors || {})) {
    const off = +k, b = v instanceof Uint8Array ? v : new Uint8Array(v);
    if (STORE_AREAS.some(([a, e]) => off >= a && off + 4096 <= e && off % 4096 === 0) && b.length === 4096)
      nor.set(b, off);
  }
}

export const HOLD_MS = 24;
export const IMPORTS = { env: { emscripten_notify_memory_growth: () => {} } };

if (typeof registerProcessor === "function") {
  const clock = globalThis.performance ? () => globalThis.performance.now() : () => Date.now();
  class Skiff extends AudioWorkletProcessor {
    constructor() {
      super();
      this.ex = null;
      this.hi = 0;                                    // the high-resolution picture's multiple, 0: the 240 x 240 one
      this.sentDraws = -1;
      this.sentWrites = -1;
      this.sentLeds = "";
      this.lastFrame = 0;
      this.period = 1 / 30;
      this.busy = 0;
      this.frames = 0;
      this.queue = [];                                // button / key changes, each held >= HOLD_MS of device time
      this.nextOk = 0;
      this.port.onmessage = (e) => this.onMessage(e.data);
    }

    async onMessage(m) {
      if (m.type === "stop") { this.stopped = true; this.ex = null; return; }   // another firmware took over
      if (m.type === "load") {
        try {
          const { instance } = await WebAssembly.instantiate(m.wasm, IMPORTS);
          const ex = instance.exports;
          ex._initialize();
          ex.web_nor_erase();
          restoreSectors(new Uint8Array(ex.memory.buffer, ex.web_nor(), ex.web_nor_size()), m.sectors);
          ex.web_master(m.master ?? 700);
          ex.web_boot();
          this.ex = ex;
          this.setHi(m.hi | 0);
          this.sentWrites = ex.web_flash_writes_count();
          this.port.postMessage({ type: "ready", rate: ex.web_sample_rate(), hi: this.hi });
        } catch (err) {
          this.port.postMessage({ type: "error", message: String(err && err.message || err) });
        }
        return;
      }
      const ex = this.ex;
      if (!ex) return;
      if (m.type === "buttons" || m.type === "keys") this.queue.push(m);
      else if (m.type === "enc") ex.web_enc(m.role, m.n | 0);
      else if (m.type === "master") ex.web_master(m.value | 0);
      else if (m.type === "midi") ex.web_midi(m.data[0] | 0, m.data[1] | 0, m.data[2] | 0);
      else if (m.type === "visible") this.period = m.on ? 1 / 30 : 1 / 4;
      else if (m.type === "hi") { this.setHi(m.scale | 0); this.sentDraws = -1; }
    }

    setHi(s) {
      const ex = this.ex;
      if (!ex.web_hi_scale) { this.hi = 0; return; }   // a build without it: the 240 x 240 picture
      this.hi = s > 0 ? ex.web_hi_scale(Math.min(s, 8)) : (ex.web_hi_scale(0), 0);
    }

    publish() {
      const ex = this.ex;
      const msg = { type: "frame" };
      const leds = [ex.web_lit_buttons(), ex.web_lit_keys(), ex.web_dim_buttons(), ex.web_dim_keys(), ex.web_dim_level(),
                    ex.web_breath_buttons(), ex.web_breath_keys(), ex.web_mid_keys ? ex.web_mid_keys() : 0];
      const an = ex.web_anim_levels ? ex.web_anim_levels() : 0;   // the power-on sweep: each LED's level
      const anim = an ? Array.from(new Uint8Array(ex.memory.buffer, an, 41)) : null;
      const key = leds.join(",") + (anim ? ";" + anim.join(",") : "");
      if (key !== this.sentLeds) {
        this.sentLeds = key;
        msg.leds = leds;
        msg.anim = anim;
      }
      if (this.frames >= 44100) {                     // the share of real time spent running the device
        msg.load = this.busy / (this.frames / 44.1);
        this.busy = this.frames = 0;
      }
      const transfer = [];
      const draws = ex.web_screen_draws();
      if (draws !== this.sentDraws) {
        this.sentDraws = draws;
        if (this.hi) {
          // only the rectangle that changed, row by row out of the 240 s x 240 s RGBA picture
          const p = ex.web_hi_screen();
          const [x, y, w, h] = new Int32Array(ex.memory.buffer, ex.web_hi_dirty(), 4);
          if (w > 0 && h > 0) {
            const S = 240 * this.hi, src = new Uint8Array(ex.memory.buffer, p, S * S * 4);
            const px = new Uint8ClampedArray(w * h * 4);
            for (let r = 0; r < h; r++) {
              const at = ((y + r) * S + x) * 4;
              px.set(src.subarray(at, at + w * 4), r * w * 4);
            }
            msg.hi = { s: this.hi, x, y, w, h, px };
            transfer.push(px.buffer);
          }
        } else {
          msg.fb = new Uint16Array(ex.memory.buffer, ex.web_screen(), 240 * 240).slice();
          transfer.push(msg.fb.buffer);
        }
      }
      const writes = ex.web_flash_writes_count();
      if (writes !== this.sentWrites) {               // a save is done within one main-loop pass: whole here
        this.sentWrites = writes;
        msg.sectors = storeSectors(new Uint8Array(ex.memory.buffer, ex.web_nor(), ex.web_nor_size()));
      }
      if (msg.leds || msg.fb || msg.hi || msg.sectors || msg.load !== undefined) this.port.postMessage(msg, transfer);
    }

    // a tap's down and up can come within one quantum, but the FM-1's contacts never close for less than its
    // debounce: each change of the buttons or keys stays HOLD_MS of the device's time before the next goes in
    input() {
      const ex = this.ex, now = ex.web_now_ms();
      while (this.queue.length && now - this.nextOk >= 0) {
        const m = this.queue.shift();
        if (m.type === "buttons") ex.web_buttons(m.mask >>> 0);
        else ex.web_keys(m.mask >>> 0);
        this.nextOk = now + HOLD_MS;
      }
    }

    process(inputs, outputs) {
      const ex = this.ex;
      if (!ex) return !this.stopped;
      if (this.queue.length) this.input();
      const out = outputs[0], n = out[0].length;
      const t0 = clock();
      ex.web_render(n);
      out[0].set(new Float32Array(ex.memory.buffer, ex.web_out_l(), n));
      if (out[1]) out[1].set(new Float32Array(ex.memory.buffer, ex.web_out_r(), n));
      if (currentTime - this.lastFrame >= this.period) {
        this.lastFrame = currentTime;
        this.publish();
      }
      this.busy += clock() - t0;
      this.frames += n;
      return true;
    }
  }
  registerProcessor("skiff", Skiff);
}
