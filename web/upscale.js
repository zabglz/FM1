// SPDX-License-Identifier: GPL-3.0-only
// FM1 Skiff: the sharp screen for firmwares other than Skiff. The FM-1 emulator gives only the panel's 240 x 240 picture,
// so it is enlarged on the GPU by Hyllian's xBR-lv2 (an edge-following pixel-art filter): straight and curved edges
// come out smooth instead of in steps, flat areas and text stay crisp. The shader is libretro's
// xbr/shaders/xbr-lv2.glsl (corner C, smooth tips, no small-detail mode), ported to WebGL 1; its notice below.
//
//   Hyllian's xBR-lv2 Shader
//   Copyright (C) 2011-2016 Hyllian - sergiogdb@gmail.com
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
//   documentation files (the "Software"), to deal in the Software without restriction, including without limitation
//   the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
//   permit persons to whom the Software is furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all copies or substantial portions of
//   the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
//   THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
//   TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
//   SOFTWARE.
//
//   Incorporates some of the ideas from SABR shader. Thanks to Joshua Street.

const VERT = `
attribute vec2 pos;
uniform vec2 tsize;
varying vec2 texCoord;
varying vec4 t1, t2, t3, t4, t5, t6, t7;
void main() {
  gl_Position = vec4(pos, 0.0, 1.0);
  vec2 tc = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);   // the picture's top row at the top
  float dx = 1.0 / tsize.x, dy = 1.0 / tsize.y;
  texCoord = tc;
  texCoord.x *= 1.00000001;
  t1 = tc.xxxy + vec4(-dx, 0.0, dx, -2.0 * dy);  // A1 B1 C1
  t2 = tc.xxxy + vec4(-dx, 0.0, dx, -dy);        //  A  B  C
  t3 = tc.xxxy + vec4(-dx, 0.0, dx, 0.0);        //  D  E  F
  t4 = tc.xxxy + vec4(-dx, 0.0, dx, dy);         //  G  H  I
  t5 = tc.xxxy + vec4(-dx, 0.0, dx, 2.0 * dy);   // G5 H5 I5
  t6 = tc.xyyy + vec4(-2.0 * dx, -dy, 0.0, dy);  // A0 D0 G0
  t7 = tc.xyyy + vec4(2.0 * dx, -dy, 0.0, dy);   // C4 F4 I4
}`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D decal;
uniform vec2 tsize;
uniform float scale;
varying vec2 texCoord;
varying vec4 t1, t2, t3, t4, t5, t6, t7;

#define XBR_EQ_THRESHOLD 15.0
#define lv2_cf 2.0
const vec3 rgbw = vec3(14.352, 28.176, 5.472);
const vec4 Ao = vec4(1.0, -1.0, -1.0, 1.0);
const vec4 Bo = vec4(1.0, 1.0, -1.0, -1.0);
const vec4 Co = vec4(1.5, 0.5, -0.5, 0.5);
const vec4 Ax = vec4(1.0, -1.0, -1.0, 1.0);
const vec4 Bx = vec4(0.5, 2.0, -0.5, -2.0);
const vec4 Cx = vec4(1.0, 1.0, -0.5, 0.0);
const vec4 Ay = vec4(1.0, -1.0, -1.0, 1.0);
const vec4 By = vec4(2.0, 0.5, -2.0, -0.5);
const vec4 Cy = vec4(2.0, 0.0, -1.0, 0.5);
const vec4 Ci = vec4(0.25);

vec4 df(vec4 A, vec4 B) { return abs(A - B); }
vec4 diff(vec4 A, vec4 B) { return vec4(notEqual(A, B)); }
vec4 eq(vec4 A, vec4 B) { return step(df(A, B), vec4(XBR_EQ_THRESHOLD)); }
vec4 neq(vec4 A, vec4 B) { return vec4(1.0) - eq(A, B); }
vec4 wd(vec4 a, vec4 b, vec4 c, vec4 d, vec4 e, vec4 f, vec4 g, vec4 h) {
  return df(a, b) + df(a, c) + df(d, e) + df(d, f) + 4.0 * df(g, h);
}
float c_df(vec3 c1, vec3 c2) { vec3 d = abs(c1 - c2); return d.r + d.g + d.b; }

void main() {
  vec4 delta = vec4(1.0 / scale);
  vec4 delta_l = vec4(0.5 / scale, 1.0 / scale, 0.5 / scale, 1.0 / scale);
  vec4 delta_u = delta_l.yxwz;
  vec2 fp = fract(texCoord * tsize);

  vec3 A1 = texture2D(decal, t1.xw).xyz;
  vec3 B1 = texture2D(decal, t1.yw).xyz;
  vec3 C1 = texture2D(decal, t1.zw).xyz;
  vec3 A  = texture2D(decal, t2.xw).xyz;
  vec3 B  = texture2D(decal, t2.yw).xyz;
  vec3 C  = texture2D(decal, t2.zw).xyz;
  vec3 D  = texture2D(decal, t3.xw).xyz;
  vec3 E  = texture2D(decal, t3.yw).xyz;
  vec3 F  = texture2D(decal, t3.zw).xyz;
  vec3 G  = texture2D(decal, t4.xw).xyz;
  vec3 H  = texture2D(decal, t4.yw).xyz;
  vec3 I  = texture2D(decal, t4.zw).xyz;
  vec3 G5 = texture2D(decal, t5.xw).xyz;
  vec3 H5 = texture2D(decal, t5.yw).xyz;
  vec3 I5 = texture2D(decal, t5.zw).xyz;
  vec3 A0 = texture2D(decal, t6.xy).xyz;
  vec3 D0 = texture2D(decal, t6.xz).xyz;
  vec3 G0 = texture2D(decal, t6.xw).xyz;
  vec3 C4 = texture2D(decal, t7.xy).xyz;
  vec3 F4 = texture2D(decal, t7.xz).xyz;
  vec3 I4 = texture2D(decal, t7.xw).xyz;

  vec4 b = vec4(dot(B, rgbw), dot(D, rgbw), dot(H, rgbw), dot(F, rgbw));
  vec4 c = vec4(dot(C, rgbw), dot(A, rgbw), dot(G, rgbw), dot(I, rgbw));
  vec4 d = b.yzwx;
  vec4 e = vec4(dot(E, rgbw));
  vec4 f = b.wxyz;
  vec4 g = c.zwxy;
  vec4 h = b.zwxy;
  vec4 i = c.wxyz;
  vec4 i4 = vec4(dot(I4, rgbw), dot(C1, rgbw), dot(A0, rgbw), dot(G5, rgbw));
  vec4 i5 = vec4(dot(I5, rgbw), dot(C4, rgbw), dot(A1, rgbw), dot(G0, rgbw));
  vec4 h5 = vec4(dot(H5, rgbw), dot(F4, rgbw), dot(B1, rgbw), dot(D0, rgbw));
  vec4 f4 = h5.yzwx;

  vec4 fx   = Ao * fp.y + Bo * fp.x;
  vec4 fx_l = Ax * fp.y + Bx * fp.x;
  vec4 fx_u = Ay * fp.y + By * fp.x;

  vec4 irlv0 = diff(e, f) * diff(e, h);
  vec4 irlv1 = irlv0 * (neq(f, b) * neq(f, c) + neq(h, d) * neq(h, g) +
               eq(e, i) * (neq(f, f4) * neq(f, i4) + neq(h, h5) * neq(h, i5)) + eq(e, g) + eq(e, c));
  vec4 irlv2l = diff(e, g) * diff(d, g);
  vec4 irlv2u = diff(e, c) * diff(b, c);

  vec4 fx45i = clamp((fx + delta - Co - Ci) / (2.0 * delta), 0.0, 1.0);
  vec4 fx45  = clamp((fx + delta - Co) / (2.0 * delta), 0.0, 1.0);
  vec4 fx30  = clamp((fx_l + delta_l - Cx) / (2.0 * delta_l), 0.0, 1.0);
  vec4 fx60  = clamp((fx_u + delta_u - Cy) / (2.0 * delta_u), 0.0, 1.0);

  vec4 wd1 = wd(e, c, g, i, h5, f4, h, f);
  vec4 wd2 = wd(h, d, i5, f, i4, b, e, i);

  vec4 edri  = step(wd1, wd2) * irlv0;
  vec4 edr   = step(wd1 + vec4(0.1), wd2) * step(vec4(0.5), irlv1);
  vec4 edr_l = step(lv2_cf * df(f, g), df(h, c)) * irlv2l * edr;
  vec4 edr_u = step(lv2_cf * df(h, c), df(f, g)) * irlv2u * edr;

  fx45  = edr * fx45;
  fx30  = edr_l * fx30;
  fx60  = edr_u * fx60;
  fx45i = edri * fx45i;

  vec4 px = step(df(e, f), df(e, h));
  vec4 maximos = max(max(fx30, fx60), max(fx45, fx45i));

  vec3 res1 = E;
  res1 = mix(res1, mix(H, F, px.x), maximos.x);
  res1 = mix(res1, mix(B, D, px.z), maximos.z);
  vec3 res2 = E;
  res2 = mix(res2, mix(F, B, px.y), maximos.y);
  res2 = mix(res2, mix(D, H, px.w), maximos.w);
  vec3 res = mix(res1, res2, step(c_df(E, res1), c_df(E, res2)));
  gl_FragColor = vec4(res, 1.0);
}`;

// An upscaler drawing into `canvas` (WebGL), or null where there is no WebGL. draw(lcd): the emulator's 240 x 240
// RGB565 picture (a Uint16Array, the panel's own order), drawn at the canvas's size; size(px): the canvas's side.
export function makeUpscaler(canvas, W = 240, H = 240) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false,
                                          preserveDrawingBuffer: true, powerPreference: "low-power" });
  if (!gl) return null;
  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
    return s;
  };
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "link");
  } catch (err) {
    console.warn("sharp screen unavailable:", err);
    return null;
  }
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(prog, "pos");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
                        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, W, H, 0, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, new Uint16Array(W * H));
  gl.uniform2f(gl.getUniformLocation(prog, "tsize"), W, H);
  gl.uniform1i(gl.getUniformLocation(prog, "decal"), 0);
  const uScale = gl.getUniformLocation(prog, "scale");
  let last = null;
  const render = () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(uScale, canvas.width / W);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  return {
    draw(lcd) {
      last = lcd;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, lcd);
      render();
    },
    size(px) {
      if (canvas.width === px && canvas.height === px) return;
      canvas.width = canvas.height = px;
      if (last) render();
    },
    lost: () => gl.isContextLost(),
  };
}
