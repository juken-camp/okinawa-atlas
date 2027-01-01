// Run the live ground-floor GLSL on 127 packed facade keys. No site, server
// or network. Use ENGINE=chromium for ANGLE instead of Playwright WebKit.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { groundEntry } from "../drive/room-light.ts";

const streets = readFileSync(new URL("../drive/streets.ts", import.meta.url), "utf8");
assert.ok(streets.includes("${groundEntry}"), "entry shader is disconnected");
const image = readFileSync(new URL("../public/entrances.webp", import.meta.url));
const chrome = process.env.ENGINE === "chromium";
const browser = await (chrome ? chromium : webkit).launch(
  chrome
    ? {
        executablePath: process.env.CHROME || "/usr/bin/chromium",
        args: ["--enable-unsafe-swiftshader"],
      }
    : { executablePath: webkit.executablePath() },
);
try {
  const page = await browser.newPage({ offline: true });
  const report = await page.evaluate(
    async ({ source, data }) => {
      function check(ok, what) {
        if (!ok) throw Error(what);
      }
      const img = new Image();
      img.src = "data:image/webp;base64," + data;
      await img.decode();
      check(img.width === 1254 && img.height === 1254, "entry atlas dimensions");

      // Aligned 2x2 derivative quads, including one-sided limits at x=0 and x=1.
      // The final tiles exercise other roles and a bay away from the door.
      const canvas = document.createElement("canvas");
      const w = (canvas.width = 8 * 66), h = (canvas.height = 17 * 34);
      const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: false });
      check(gl, "WebGL2 required");
      const program = gl.createProgram();
      function attach(type, code) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, "#version 300 es\nprecision highp float;\n" + code);
        gl.compileShader(shader);
        check(gl.getShaderParameter(shader, gl.COMPILE_STATUS), gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      attach(gl.VERTEX_SHADER, `void main(){
        vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
        gl_Position=vec4(2.*p-1.,0.,1.);
      }`);
      attach(gl.FRAGMENT_SHADER, `
        uniform sampler2D entries;
        uniform int passID;
        out vec4 result;
        void main(){
          vec2 xy=floor(gl_FragCoord.xy);
          float id=floor(xy.x/66.)+8.*floor(xy.y/34.);
          float role=id<127.?1.:id-127.;
          float packedFace=min(id,126.)*4.+mod(id,2.)+512.*(role+8.*mod(id,63.));
          float seed=fract(floor(mod(packedFace,512.)*.25)*.618034);
          vec2 st=mod(xy,vec2(66.,34.))/vec2(64.,32.);
          vec3 facade=vec3(st.x,.5*st.y,packedFace);
          float hasEntry=(id<127.||(role>1.5&&role<4.5))?1.-smoothstep(.48,.5,facade.y):0.;
          vec3 normalWall=vec3(0.,0.,1.),viewUp=vec3(0.,1.,0.);
          vec3 eyePos=vec3((st.x-.5)*.13+(passID==1?-.061:.061),.049*st.y-.023,-.12);
          float grazing=1.-abs(dot(normalWall,normalize(eyePos)));
          vec2 pixel=vec2(3./64.,1./32.);
          vec3 wall=vec3(.19),plaster=vec3(.56);
          ${source}
          vec2 code=floor(doorUV*65535.+.5);
          if(passID==0) result=vec4(mod(code,256.),floor(code/256.))/255.;
          else if(passID==1) result=vec4(.5+doorDx.x*16./.99,doorDy.y*32./.72,shopGlass,displayPower*.75);
          else result=vec4(entrySample.a,wall.r,shopGlass,displayPower*.75);
        }`);
      gl.linkProgram(program);
      check(gl.getProgramParameter(program, gl.LINK_STATUS), gl.getProgramInfoLog(program));
      gl.useProgram(program);
      gl.disable(gl.DITHER);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const [uv, left, right] = [0, 1, 2].map((pass) => {
        gl.uniform1i(gl.getUniformLocation(program, "passID"), pass);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const out = new Uint8Array(4 * w * h);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
        check(!gl.getError(), "entry readback");
        return out;
      });
      const kits = Array(8).fill(0);
      let moved = 0, maxError = 0;
      for (let k = 0; k < 135; k++) {
        const base = 4 * ((k % 8) * 66 + Math.floor(k / 8) * 34 * w);
        const at = (x, y) => base + 4 * (x + w * y);
        const get = (i) => (uv[i] + 256 * uv[i + 2]) / 65535;
        const u = (x) => get(at(x, 16));
        const row = (y) => get(at(0, y) + 1) % 0.75;
        const verify = (ok, what) => check(ok, what + " at entry " + k);
        // Inactive role 1, the other seven roles and the first upper floor.
        for (const y of k < 127 ? [32] : [0, 16, 32]) {
          const role = k < 127 ? 1 : k - 127;
          const v = 0.755 - 0.25 * Math.min(3, Math.max(0, role - 1)) + 0.24 * y / 32;
          for (const x of [0, 32, 64]) {
            const i = at(x, y);
            verify(Math.abs(get(i) - (0.005 + 0.99 * x / 64)) < 0.00002 &&
              Math.abs(get(i + 1) - v) < 0.00002 && left[i + 3] === 191, "changed non-shop");
          }
        }
        if (k >= 127) continue;
        const flip = u(0) > u(64);
        const outer = get(at(0, 16) + 1) > 0.5;
        const centre = get(at(32, 16) + 1) > 0.5;
        kits[4 * outer + 2 * centre + Number(flip)]++;
        verify(Math.abs(u(32) - 0.5) < 0.00002 && Math.abs(Math.abs(u(64) - u(0)) - 0.99) < 0.00003, "door anchors");
        verify(Math.abs(row(0) - 0.005) < 0.00002, "threshold");
        for (let x = 1; x < 64; x++) {
          const dx = (u(x + 1) - u(x - 1)) * 32 / 0.99;
          verify((flip ? -dx : dx) > 0.57, "folded column");
          maxError = Math.max(maxError, Math.abs(dx - (left[at(x, 16)] / 255 - 0.5) * 4));
        }
        for (let y = 1; y < 31; y++) {
          const lo = row(y - 1), v = row(y), hi = row(y + 1);
          verify(lo <= v && v <= hi && hi < 0.24502, "folded valance");
          // Exclude the start of easing and the clamped portion above the lip.
          if ((y < 19 || y > 20) && hi < 0.2449) {
            const dy = (hi - lo) * 16 / 0.24;
            maxError = Math.max(maxError, Math.abs(dy - left[at(0, y) + 1] * 3 / 255));
          }
        }
        let glass = 0;
        for (let y = 0; y < 32; y++) for (let x = 0; x <= 64; x++) {
          const i = at(x, y);
          // No split glass leaves or curved jambs. Source changes are allowed
          // only at the solid posts and valance shared by both atlas strips.
          const v = get(i + 1), sx = get(i) * 1254, sy = (0.25 - v % 0.75) * 1254;
          verify(Math.abs(get(i) - u(x)) < 0.00002 &&
            Math.abs(v % 0.75 - row(y)) < 0.00003, "skewed frame");
          if (sx > 442 && sx < 808 && sy > 72) verify((v > 0.5) === centre, "split door");
          if (sx < 421 || sx > 830 || sy < 59) verify((v > 0.5) === outer, "split surround");
          const a = right[i] / 255, mask = right[i + 2] / 255;
          const t = Math.max(0, Math.min(1, (a - 0.245) / 0.203));
          const expected = Math.min(1, (1 - a) * 2 * t * t * (3 - 2 * t));
          verify(Math.abs(expected - mask) < 0.035 && left[i + 2] === right[i + 2], "glass mask");
          if (mask > 0.5) glass++;
          if (Math.abs(left[i + 3] - right[i + 3]) > 1) {
            verify(mask > 0.015 && y < 16, "display over fixture");
            moved++;
          }
        }
        verify(glass > 200 && glass < 1400, "glazing lost");
      }
      check(kits.every((n) => n >= 10 && n <= 22), "missing or imbalanced door kits");
      check(maxError < 0.015 && moved > 1000, "mip gradient or parallax failure " + [maxError, moved]);
      return { keys: 127, sampled: 127 * 32 * 65, kits, moved, maxError };
    },
    { source: groundEntry, data: image.toString("base64") },
  );
  console.log(chrome ? "Chromium" : "WebKit", report);
} finally {
  await browser.close();
}
