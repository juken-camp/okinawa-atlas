// Sample the exact GLSL used by both reflected and direct windows. A
// highp RGBA8 readback encodes the horizontal address in 1/32 texels.
// No page, network or renderer fallback. Use ENGINE=chromium for ANGLE.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { bayAddress } from "../drive/window-address.ts";
import { windowBays } from "../drive/facade-shader.ts";

assert.ok(windowBays.includes(bayAddress));
const bytes = readFileSync(new URL("../public/facades.webp", import.meta.url));
const useChrome = process.env.ENGINE === "chromium";
const browser = await (useChrome ? chromium : webkit).launch(
  useChrome
    ? {
        executablePath: process.env.CHROME || "/usr/bin/chromium",
        args: ["--enable-unsafe-swiftshader"],
      }
    : { executablePath: webkit.executablePath() },
);
try {
  const p = await browser.newPage();
  const report = await p.evaluate(
    async ({ source, image }) => {
      const img = new Image();
      img.src = "data:image/webp;base64," + image;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const photo = canvas.getContext("2d");
      photo.drawImage(img, 0, 0);
      const alpha = photo.getImageData(0, 0, 1024, 512).data;
      const a = (x, y) => alpha[4 * (Math.floor(x) + 1024 * Math.floor(y)) + 3];
      const require = (c, msg) => {
        if (!c) throw Error(msg);
      };
      require(img.width === 1024 && img.height === 1024, "source dimensions");
      for (const [x, y] of [
        [180, 320],
        [454, 71],
        [612, 136],
        [263, 147],
      ])
        require(a(x, y) === 255, "transmission on opaque fitting " + [x, y]);
      // 127 seeds x 3 households x 3 edge/centre samples.
      // 2 materials x two projection types x 6 strips x 12 floors.
      const w = 127 * 9,
        h = 4 * 6 * 12;
      const surface = document.createElement("canvas");
      surface.width = w;
      surface.height = h;
      const gl = surface.getContext("webgl2", {
        antialias: false,
        premultipliedAlpha: false,
      });
      const prog = gl.createProgram();
      function shader(type, str) {
        const s = gl.createShader(type);
        gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + str);
        gl.compileShader(s);
        require(gl.getShaderParameter(
          s,
          gl.COMPILE_STATUS,
        ), gl.getShaderInfoLog(s));
        gl.attachShader(prog, s);
      }
      shader(
        gl.VERTEX_SHADER,
        `void main(){
      vec2 pos=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      gl_Position=vec4(2.*pos-1.,0.,1.);
    }`,
      );
      shader(
        gl.FRAGMENT_SHADER,
        `out vec4 pixel;
      void main(){
        vec2 xy=floor(gl_FragCoord.xy);
        float panel=2.+floor(xy.y/144.);
        float role=0.,layoutId=1.;
        bool gallery=mod(floor(xy.y/72.),2.)>.5;
        vec2 indexRC=vec2(mod(floor(xy.y/12.),6.),mod(xy.y,12.));
        float seed=fract(floor(xy.x/9.)*.618034);
        vec2 st=vec2((mod(floor(xy.x/3.),3.)+.5+(mod(xy.x,3.)-1.)*.49)/3.,.5);
        ${source}
        vec2 code=floor(vec2(coord.x,1.-coord.y)*32768.+.5);
        pixel=vec4(mod(code,256.),floor(code/256.))/255.;
      }`,
      );
      gl.linkProgram(prog);
      require(gl.getProgramParameter(
        prog,
        gl.LINK_STATUS,
      ), gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      gl.disable(gl.DITHER);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const raw = new Uint8Array(4 * w * h);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      require(!gl.getError(), "WebGL readback");
      const results = [],
        resultsBySeed = [];
      for (const tile of [false, true]) {
        const pitch = tile ? 161 : 153;
        const centre = tile ? 772 : 262.5;
        const seen = new Set(),
          used = new Set();
        let count = 0,
          twins = 0,
          paired = 0,
          flips = 0,
          floors = 0;
        for (let row = tile ? 144 : 0; row < (tile ? 288 : 144); row++) {
          for (let seed = 0; seed < 127; seed++) {
            const strip = [];
            for (let j = 0; j < 3; j++) {
              const ix = (w * row + seed * 9 + j * 3) * 4;
              const at = (k) => (raw[ix + k] + 256 * raw[ix + k + 2]) / 32;
              const left = at(0),
                mid = at(4),
                right = at(8),
                y = at(5);
              const col = Math.round((mid - centre) / pitch) + 1;
              const top = y < 256;
              const flip = left > right;
              require(col >= 0 &&
                col < 3 &&
                Math.abs(mid - centre - (col - 1) * pitch) <
                  0.05, "centre of bay");
              require(Math.abs(Math.abs(right - left) - pitch * 0.98) < 0.05 &&
                Math.abs(left + right - mid * 2) < 0.1, "window cropped");
              require(Math.abs(y - (top ? 132.096 : 379.904)) < 0.05 &&
                at(1) === y &&
                at(9) === y, "storey drift");
              require([19, 29, -19, -29].some(
                (i) => a(mid + i, y) < 200,
              ), "missed glazing " + [mid, y]);
              const id = col + (top ? 3 : 0);
              strip.push((flip ? -1 : 1) * (id + 1));
              if (flip) flips++;
              used.add(id);
              count++;
            }
            // A single outdoor unit spans the gap between the lower two
            // RC flats. The pair must move and flip together.
            if (!tile && strip.some((i) => Math.abs(i) < 3)) {
              require(strip.some(
                (v, i) =>
                  (v === 1 && strip[i + 1] === 2) ||
                  (v === -2 && strip[i + 1] === -1),
              ), "split condenser " + strip);
              paired++;
            }
            require(new Set(strip.map(Math.abs)).size ===
              3, "cloned neighbours");
            const id = String(strip);
            if (row % 12 && id === resultsBySeed[seed]) twins++;
            if (row % 12) floors++;
            resultsBySeed[seed] = id;
            seen.add(id);
          }
        }
        results.push({
          tile,
          count,
          flips,
          paired,
          floors,
          twins,
          combinations: seen.size,
          bays: used.size,
        });
      }
      return results;
    },
    { source: bayAddress, image: bytes.toString("base64") },
  );
  console.table(report);
  for (const row of report) {
    assert.equal(row.bays, 6);
    assert.ok(row.twins < row.floors * 0.1 && row.combinations >= 12);
    if (!row.tile) assert.ok(row.paired > 100);
    assert.ok(row.flips > row.count * 0.38 && row.flips < row.count * 0.62);
  }
} finally {
  await browser.close();
}
