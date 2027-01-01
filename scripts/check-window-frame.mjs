// Offline WebGL2. Use the same atlas addressing as the reflected walls,
// then sample the production office mask at oblique subpixel phases.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { windowBays } from "../drive/facade-shader.ts";
import { bayAddress } from "../drive/window-address.ts";

const last = windowBays.indexOf("vec3 wall=baySample.rgb;");
assert.ok(windowBays.includes(bayAddress) && last > 0);
const image = readFileSync(new URL("../public/facades.webp", import.meta.url));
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
    async ({ address, sample, baysSource, photo }) => {
      const check = (value, label) => {
        if (!value) throw Error(label);
      };
      const canvas = document.createElement("canvas");
      const w = (canvas.width = 128),
        h = (canvas.height = 48);
      const gl = canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
      });
      check(gl, "WebGL2");
      gl.disable(gl.DITHER);
      const pixels = new Uint8Array(4 * w * h);
      function program(body) {
        const p = gl.createProgram();
        const attach = (type, src) => {
          const s = gl.createShader(type);
          gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + src);
          gl.compileShader(s);
          check(
            gl.getShaderParameter(s, gl.COMPILE_STATUS),
            gl.getShaderInfoLog(s),
          );
          gl.attachShader(p, s);
        };
        attach(
          gl.VERTEX_SHADER,
          `void main(){
        vec2 xy=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
        gl_Position=vec4(2.*xy-1.,0.,1.);
      }`,
        );
        attach(gl.FRAGMENT_SHADER, body);
        gl.linkProgram(p);
        check(
          gl.getProgramParameter(p, gl.LINK_STATUS),
          gl.getProgramInfoLog(p),
        );
        gl.useProgram(p);
        return gl.getUniformLocation(p, "test");
      }
      function render(loc, x, y = 0, z = 0) {
        gl.uniform3f(loc, x, y, z);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        check(!gl.getError(), "readback");
      }
      const id = program(`
      uniform vec3 test;
      out vec4 color;
      void main(){
        vec2 p=floor(gl_FragCoord.xy);
        float panel=0.,layoutId=0.,role=0.,seed=fract(p.x*.618034);
        bool gallery=false;
        vec2 indexRC=vec2(test.x,mod(p.y,12.));
        vec2 st=vec2((floor(p.y/12.)+.5)/3.,.5);
        ${address}
        vec2 px=vec2(coord.x,1.-coord.y)*1024.;
        float column=round((px.x-99.)/161.);
        color=vec4(1.+column+(px.y<776.?3.:0.),float(slopeX<0.),0.,255.)/255.;
      }`);
      const previous = [],
        arrangements = new Set();
      let bays = 0;
      for (let strip = 0; strip < 6; strip++) {
        render(id, strip);
        for (let seed = 0; seed < 127; seed++) {
          let above;
          for (let k = 0; k < 12; k++) {
            const cells = [0, 1, 2].map(
              (i) => pixels[4 * (seed + w * (k + 12 * i))],
            );
            check(
              cells.every((n) => n >= 1 && n <= 6),
              "unknown source",
            );
            check(new Set(cells).size === 3, "copied panes across a bay");
            if (k)
              check(
                cells.every((n, i) => n !== above[i]),
                "copied floor",
              );
            const j = 12 * seed + k;
            if (strip) check(previous[j] !== cells[0], "copied across joint");
            previous[j] = cells[2];
            above = cells;
            arrangements.add(String(cells));
            bays += 3;
          }
        }
      }

      const img = new Image();
      img.src = "data:image/webp;base64," + photo;
      await img.decode();
      check(img.width === 1024 && img.height === 1024, "atlas size");
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.SRGB8_ALPHA8,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        img,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
      if (aniso)
        gl.texParameterf(
          gl.TEXTURE_2D,
          aniso.TEXTURE_MAX_ANISOTROPY_EXT,
          Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
        );
      const edge = program(`
      uniform vec3 test;
      uniform highp sampler2D atlas;
      out vec4 color;
      void main(){
        vec2 p=gl_FragCoord.xy-vec2(64.,24.);
        vec2 px=vec2(261.-.767*p.x,599.+test.x+test.y*p.x-test.z*p.y);
        vec3 facade=vec3(2.-(px.x-8.192)/495.616,.5*(1015.808-px.y)/247.808,12720.);
        ${sample}
        color=vec4(2.*(1.-baySample.a),0.,0.,1.);
      }`);
      // The top of a white plaster window. It should lose transmission
      // continuously upwards through the lintel, even at a sheet change.
      let transitions = 0,
        reversals = 0;
      for (const [phase, slope, scale] of [
        [0.21, 0.472, 1.441],
        [-0.16, 0.31, 0.94],
        [0.36, -0.38, 1.26],
        [-0.18, 0.098, 1.56],
        [0.21, 0.202, 1.84],
        [0.24, -0.31, 1.98],
        [0.31, 0.45, 2.74],
        [0.11, 0.18, 0.62],
      ]) {
        render(edge, phase, slope, scale);
        for (let x = 8; x < 120; x++) {
          const y = Math.round(24 + ((x + 0.5 - 64) * slope) / scale);
          const mask = (j) => pixels[4 * (x + (y + j) * w)];
          if (Math.abs(x - 64) > 5 && mask(-4) > 145 && mask(4) < 10)
            transitions++;
          for (let i = -4; i < 4; i++)
            if (mask(i + 1) > mask(i) + 5) reversals++;
        }
      }
      // A 2.4 m sliding bay, with the same front cut observed from both
      // ends. The gate leaves a recorded finish and the doorway untouched.
      const jamb = program(`
      uniform vec3 test;
      uniform highp sampler2D atlas;
      out vec4 color;
      void main(){
        vec2 q=gl_FragCoord.xy/vec2(128.,48.);
        vec3 eyePos=vec3((q-.5)*vec2(2.4,3.35)+vec2(test.x*8.,0.),-8.)/69.;
        vec3 eyeDx=dFdx(eyePos),eyeDy=dFdy(eyePos);
        vec3 wallArea=cross(eyeDx,eyeDy);
        vec3 normalWall=normalize(wallArea),viewUp=vec3(0.,1.,0.);
        vec3 facade=vec3((test.y<0.?1.-q.x:q.x)/3.,.5*q.y,
                         1048578.+(test.z>1.5?1024.:0.));
        vec3 wallCoord=vec3(facade.xy,min(test.z,1.));
        ${baysSource}
        color=vec4(.5+sash.x-modUV.x,glazingArea,1.-renderMask,1.);
      }`);
      let projected = 0;
      for (const sign of [1, -1]) for (const slope of [-1.4, 1.4]) {
        for (const kind of [0, 1, 2]) {
          render(jamb, slope, sign, kind);
          let centres = 0, area = 0;
          for (let x = 0; x < w; x++) {
            const i = 4 * (x + 23 * w);
            const u = (x + .5) / w;
            if (pixels[i+2] === 255) {
              const move = kind === 1 ? .156 * sign * (slope / 2.4 + (u - .5) / 8) : 0;
              check(Math.abs(pixels[i] - 255 * (.5 + move)) < 1.1, "sash projection");
              projected++;
            }
            check(pixels[i+1] <= pixels[i+2]+1, "glazing beyond wall cut");
            centres += u * pixels[i+1];
            area += pixels[i+1];
          }
          const shift = centres / area - .5;
          check(kind === 1 ? shift * Math.sign(slope) < -.025 : Math.abs(shift) < .003,
            "visible return or protected front");
        }
      }
      check(projected > 1050, "expected bay coverage");
      return {
        bays,
        projected,
        arrangements: arrangements.size,
        anisotropy: !!aniso,
        transitions,
        reversals,
      };
    },
    {
      address: bayAddress,
      sample: windowBays.slice(0, last),
      baysSource: windowBays,
      photo: image.toString("base64"),
    },
  );
  console.log(report);
  assert.equal(report.bays, 127 * 6 * 12 * 3);
  assert.ok(report.arrangements >= 36 && report.transitions >= 790);
  assert.equal(report.reversals, 0);
} finally {
  await browser.close();
}
