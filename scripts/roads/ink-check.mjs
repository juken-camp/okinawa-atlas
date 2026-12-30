// Measure the actual paint GLSL on an unobstructed street. Sweep the
// sampling lattice by one pixel without changing the physical widths.
// Complement with temporal.mjs in moving full-scene frames.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { crossingVertex, paintShader } from "../../drive/roads/paint.ts";

const browser = process.env.WEBKIT
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
    });
try {
  const page = await browser.newPage();
  const result = await page.evaluate(
    ([shader, local]) => {
      const canvas = document.createElement("canvas");
      const steps = 128,
        w = 8 * steps,
        h = 48;
      canvas.width = w;
      canvas.height = h;
      const gl = canvas.getContext("webgl2", {
        antialias: false,
        premultipliedAlpha: false,
      });
      const p = gl.createProgram();
      function attach(kind, text) {
        const o = gl.createShader(kind);
        gl.shaderSource(o, "#version 300 es\nprecision highp float;\n" + text);
        gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS))
          throw Error(gl.getShaderInfoLog(o));
        gl.attachShader(p, o);
      }
      attach(
        gl.VERTEX_SHADER,
        `
      uniform vec2 blockOrigin;
      flat out vec4 stripes;
      out vec2 worldPt;
      void main(){
        vec2 corners[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
        gl_Position=vec4(corners[gl_VertexID],0.,1.);
        vec4 crossPaint=vec4(blockOrigin,3.,4.);
        vec3 position=vec3(blockOrigin.x,0.,blockOrigin.y);
        position.xz+=gl_Position.xy*.0625;
        ${local}
        worldPt=paintXZ;
      }
    `,
      );
      attach(
        gl.FRAGMENT_SHADER,
        shader +
          `
      out vec4 colour;
      flat in vec4 stripes;
      in vec2 worldPt;
      uniform bool transverse, approaches, tactile, translated;
      void main(){
       if(translated){
         vec3 uv=crossingUV(stripes,worldPt);
         vec2 span=clamp(fwidth(uv.xy),vec2(.002),vec2(6.));
         colour=vec4(crossBars(uv,span),0.,0.,1.);
         return;
       }
       if(tactile){
         // One full cell at close range, unresolved, oblique and mid-distance.
         vec2 uv=gl_FragCoord.xy/${h}./15.;
         colour=vec4(
           tactileDots(uv,vec2(.004)),
           tactileDots(uv,vec2(.12)),
           tactileDots(uv,vec2(.004,.12)),
           tactileDots(uv,vec2(.022,.031)));
         return;
       }
       if(approaches){
         // Near, far and unpaired crossings, first on a two-way street,
         // then on each signed one-way carriageway. Last channel always
         // carries an explicit stop at the exit that must survive.
         float a=gl_FragCoord.x<1.?1.:gl_FragCoord.x<2.?-1.:0.;
         vec2 pitch=vec2(.012);
         colour=vec4(
          stopLine(17., 1.4,3.,2.,vec4(-50.,-50.,20.,0.),-3.18,3.,a,pitch),
          stopLine(23.,-1.4,3.,2.,vec4(-50.,-50.,20.,0.), 3.18,3.,a,pitch),
          stopLine(17.,-1.4,3.,2.,vec4(-50.,-50.,20.,8.),-3.18,3.,a,pitch),
          stopLine(23., 1.4,3.,2.,vec4(23.,-50.,20.,-8.),3.18,3.,a,pitch));
         return;
       }
       float p=(gl_FragCoord.y+2.5)*.01;
       float delta=gl_FragCoord.x/128.-4.;
       float across=p*delta;
       float q=gl_FragCoord.x/1024.-.5;
       vec2 px=vec2(p,.01);
       float divider=lines(across,0.,3.,2.,0.,0.,.34,px);
       float margin=lines(2.66+across,0.,3.,2.,0.,0.,.34,px);
       float stop=stopLine(4.*across,1.4,3.,2.,vec4(0.,0.,0.,8.),0.,0.,0.,vec2(.1,4.*p));
       float zebra=crossBars(vec3(q,0.,4.),px);
       if(transverse){
         divider=lines(0.,q*8.,3.,2.,0.,0.,.34,vec2(.01,10.*p));
         margin=lines(0.,q*8.,3.,2.,0.,1.,.34,vec2(.01,10.*p));
       }
       colour=vec4(divider,margin,stop,zebra);
      }`,
      );
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        throw Error(gl.getProgramInfoLog(p));
      gl.useProgram(p);
      const pixels = new Uint8Array(4 * w * h);
      gl.disable(gl.DITHER);
      const data = {
        divider: [],
        margin: [],
        stop: [],
        zebra: [],
        dash: [],
        absent: [],
      };
      for (const pass of [0, 1]) {
        gl.uniform1i(gl.getUniformLocation(p, "transverse"), pass);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        if (gl.getError() || gl.isContextLost()) throw Error("WebGL error");
        for (let j = 0; j < h; j++) {
          const pixel = (j + 3) / 100;
          const tap = (i, k) => pixels[4 * (w * j + i) + k] / 255;
          const duty = (k) => {
            let mean = 0;
            for (let i = 0; i < w; i++) mean += tap(i, k) / w;
            return mean;
          };
          if (pass) {
            data.dash.push(duty(0));
            data.absent.push(duty(1));
            continue;
          }
          data.zebra.push(duty(3));
          for (const [name, k, size, scale] of [
            ["divider", 0, 0.13, 1],
            ["margin", 1, 0.15, 1],
            ["stop", 2, 0.36, 4],
          ]) {
            const pitch = pixel * scale;
            const centre = [];
            const integral = [];
            for (let i = 0; i < steps; i++) {
              const d = (i + 0.5) / steps;
              centre.push(
                tap(3 * steps + i, k) * d + tap(4 * steps + i, k) * (1 - d),
              );
              let sum = 0;
              for (let offset = 0; offset < w; offset += steps)
                sum += tap(offset + i, k);
              integral.push((sum * pitch) / size);
            }
            data[name].push({
              pitch,
              width: size / pitch,
              apparent: integral.reduce((a, b) => a + b) / steps,
              peak: Math.max(...centre),
              trough: Math.min(...centre),
              variation: Math.max(...centre) - Math.min(...centre),
            });
          }
        }
      }
      gl.uniform1i(gl.getUniformLocation(p, "approaches"), 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 3, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.getError() || gl.isContextLost()) throw Error("WebGL error");
      data.approaches = Array.from(pixels.slice(0, 12));
      gl.uniform1i(gl.getUniformLocation(p, "tactile"), 1);
      gl.viewport(0, 0, h, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, h, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.getError() || gl.isContextLost()) throw Error("WebGL error");
      const duty = [0, 0, 0, 0];
      let nearError = 0,
        rowDrift = 0,
        contrast = 0;
      for (let i = 0; i < h * h; i++) {
        const x = i % h,
          y = Math.floor(i / h);
        const d = Math.hypot((x + 0.5) / h - 0.5, (y + 0.5) / h - 0.5);
        const t = Math.min(1, Math.max(0, (d - 0.08) / 0.19));
        const dot = 1 - t * t * (3 - 2 * t);
        nearError = Math.max(nearError, Math.abs(pixels[4 * i] / 255 - dot));
        for (let k = 0; k < 4; k++)
          duty[k] += pixels[4 * i + k] / (255 * h * h);
        for (const k of [1, 2]) {
          const reference = k === 1 ? 0 : x;
          const diff = pixels[4 * i + k] - pixels[4 * reference + k];
          rowDrift = Math.max(rowDrift, Math.abs(diff));
        }
        contrast = Math.max(contrast, pixels[4 * i + 2] - pixels[2]);
      }
      data.tactile = { duty, nearError, rowDrift, contrast };
      // Exact binary vertex offsets isolate interpolation from the
      // quantisation already present in the map and road vertices.
      gl.viewport(0, 0, w, h);
      gl.uniform1i(gl.getUniformLocation(p, "translated"), 1);
      const origin = gl.getUniformLocation(p, "blockOrigin");
      const paint = (x, y) => {
        gl.uniform2f(origin, x, y);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        if (gl.getError() || gl.isContextLost()) throw Error("WebGL error");
        return pixels.filter((_, i) => i % 4 === 0);
      };
      const localBars = paint(0, 0);
      const islandBars = paint(-5550, 3355);
      data.white = localBars.filter((v) => v > 240).length;
      data.drift = localBars.filter((v, i) => v !== islandBars[i]).length;
      return data;
    },
    [paintShader, crossingVertex],
  );
  assert.deepEqual(
    result.approaches,
    [255, 0, 255, 255, 0, 255, 0, 255, 255, 255, 255, 255],
  );
  const q = (x) => Math.round(x * 1e4) / 1e4;
  const report = {};
  for (const k of ["divider", "margin", "stop"]) {
    const xs = result[k];
    assert.ok(xs[0].trough > 0.95);
    const thin = xs.filter((x) => x.width <= 1);
    const drift = xs.map((x) => Math.abs(x.apparent - 1));
    report[k] = {
      near: q(xs[0].trough),
      peakError: q(Math.max(...drift)),
      maxSwing: q(Math.max(...xs.map((x) => x.variation))),
      thin: q(thin.reduce((a, b) => a + b.variation, 0) / thin.length),
    };
  }
  for (const [k, ref] of [
    ["zebra", 0.47],
    ["dash", 0.5],
    ["absent", 0],
  ]) {
    report[k] = q(Math.max(...result[k].map((x) => Math.abs(x - ref))));
  }
  console.log(
    JSON.stringify({ report, ...(process.env.DETAIL ? { result } : {}) }),
  );
  assert.equal(report.absent, 0);
  if (!process.env.MEASURE_ONLY) {
    assert.ok(result.white > 1000, "visible zebra stripes");
    assert.equal(result.drift, 0, "island crossing phase");
    const { duty, nearError, rowDrift, contrast } = result.tactile;
    assert.ok(
      duty.every((v) => Math.abs(v - 0.101882) < 0.002),
      "dot area",
    );
    assert.ok(nearError < 1 / 255, "near tactile shape");
    assert.ok(rowDrift <= 1 && contrast > 50, "unresolved rows, clear columns");
    for (const name of ["divider", "margin", "stop"]) {
      assert.ok(report[name].peakError < 0.01, name + " area");
      assert.ok(report[name].maxSwing < 0.25, name + " peak flicker");
      assert.ok(report[name].thin < 0.08, name + " subpixel flicker");
    }
    assert.ok(report.zebra < 0.005 && report.dash < 0.005, "repeat coverage");
  }
} finally {
  await browser.close();
}
