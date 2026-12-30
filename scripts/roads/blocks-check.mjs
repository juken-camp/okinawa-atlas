// One millimetre per pixel in rows 0..2. Compare the actual generated
// material at reversed stations, across a phase wrap and at a distance.
// This exercises the compiled GLSL, including the device's precision.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { pavingStones } from "../../drive/roads/blocks.ts";

const browser = process.env.WEBKIT
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
    });
try {
  const page = await browser.newPage();
  const report = await page.evaluate((shader) => {
    const w = 800,
      h = 809;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      premultipliedAlpha: false,
    });
    if (!gl) throw Error("Expected WebGL 2");
    const program = gl.createProgram();
    function compile(type, src) {
      const unit = gl.createShader(type);
      gl.shaderSource(unit, "#version 300 es\nprecision highp float;\n" + src);
      gl.compileShader(unit);
      if (!gl.getShaderParameter(unit, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(unit));
      gl.attachShader(program, unit);
    }
    compile(
      gl.VERTEX_SHADER,
      "void main(){vec2 c[3]=vec2[3](vec2(-1.),vec2(3.,-1.),vec2(-1.,3.));gl_Position=vec4(c[gl_VertexID],0.,1.);}",
    );
    compile(
      gl.FRAGMENT_SHADER,
      shader +
        `
 out vec4 result;
 void main(){
  int row=int(gl_FragCoord.y);
  float d=gl_FragCoord.x*.001-.05;
  vec2 p=row==2?vec2(d,.05):vec2(row==1?.15:.05,d);
  vec2 span=vec2(.001);
  if(row==3)p.y=-p.y;
  if(row==4)p.y+=8.;
  if(row>4){
    p=vec2(d*1.13+.12,d+float(row)*.013);
    span=vec2(row==5?.003:row==6?.018:row==7?.088:.29);
  }
  if(row>8){
    // Strides prime to the block dimensions. Visit 640,000 positions
    // over many bricks to separate material bias from the local strip.
    p=(floor(gl_FragCoord.xy)*vec2(17.,19.)+.5)*.001;
    span=vec2(.003);
  }
  vec4 q=paverFinish(p,span);
  result=vec4(q.x*.76,q.y,q.zw+.5);
 }`,
    );
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.disable(gl.DITHER);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const a = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
    const at = (y, x, c) => a[4 * (w * y + x) + c];
    function seams(y) {
      const result = [];
      let j;
      for (let x = 0; x < w; x++) {
        if (at(y, x, 0) < 140) {
          if (j === undefined) j = x;
        } else if (j !== undefined) {
          result.push([(x + j) / 2, x - j]);
          j = undefined;
        }
      }
      return result;
    }
    function compare(y) {
      let peak = 0;
      for (let x = 0; x < w; x++)
        for (let k = 0; k < 4; k++) {
          let other = at(y, x, k);
          if (y === 3 && k === 3) other = 255 - other;
          peak = Math.max(peak, Math.abs(at(0, x, k) - other));
        }
      return peak;
    }
    function span(y) {
      const a = Array.from({ length: w }, (_, x) => at(y, x, 0));
      const mean = a.reduce((s, t) => s + t) / w;
      let bevel = 0;
      for (let x = 0; x < w; x++)
        for (let k = 2; k < 4; k++)
          bevel = Math.max(bevel, Math.abs(at(y, x, k) - 127.5) - 0.5);
      return { mean, range: Math.max(...a) - Math.min(...a), bevel };
    }
    let area = 0;
    for (let y = 9; y < h; y++) for (let x = 0; x < w; x++) area += at(y, x, 0);
    return {
      areaMean: area / (w * (h - 9)),
      seams: [0, 1, 2].map(seams),
      reverse: compare(3),
      wrap: compare(4),
      filter: [5, 6, 7, 8].map(span),
      glError: gl.getError(),
    };
  }, pavingStones);
  console.log(JSON.stringify(report));
  assert.equal(report.glError, 0);
  for (const [axis, rows] of report.seams.entries()) {
    assert.equal(rows.length, axis === 2 ? 8 : 4);
    for (const [n, [centre, width]] of rows.entries()) {
      assert.equal(
        centre,
        (axis === 1 ? 150 : 50) + n * (axis === 2 ? 100 : 200),
      );
      assert.equal(width, 4);
    }
  }
  assert.ok(report.reverse <= 1 && report.wrap <= 1);
  const [near, mid, far, horizon] = report.filter;
  assert.ok(near.bevel > 60 && near.bevel > mid.bevel && mid.bevel > far.bevel);
  assert.equal(horizon.bevel, 0);
  assert.equal(horizon.range, 0);
  assert.ok(near.range > mid.range && mid.range > far.range && far.range > 0);
  assert.ok(Math.abs(report.areaMean - horizon.mean) < 1);
  assert.ok(Math.abs(near.mean - horizon.mean) < 6);
} finally {
  await browser.close();
}
