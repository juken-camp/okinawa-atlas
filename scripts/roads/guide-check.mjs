// Integrate the navigation markings at 64 subpixel phases per
// footprint. Each pair of rows has identical coordinates: WebGL's
// finite derivatives must not see a different phase across the pair.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { paintShader } from "../../drive/roads/paint.ts";

const browser = process.env.WEBKIT
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
    });
try {
  const page = await browser.newPage();
  const result = await page.evaluate((shader) => {
    const canvas = document.createElement("canvas");

    const periods = [
      280, 140, 80, 40, 28, 24, 21, 18, 16, 14, 11, 9, 7, 5, 4, 3, 2, 1,
    ];
    const shifts = 64,
      w = periods[0] + 8,
      h = shifts * periods.length * 2;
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
      void main(){
        vec2 corners[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
        gl_Position=vec4(corners[gl_VertexID],0.,1.);
      }
    `,
    );

    attach(
      gl.FRAGMENT_SHADER,
      `
    ${shader}
    out vec4 colour;
    void main(){
      float period[${periods.length}]=float[](${periods.map((n) => n + ".").join(",")});
      float row=floor(gl_FragCoord.y*.5);
      float phase=(mod(row,${shifts}.)+.5)/${shifts}.;
      float pitch=7./period[int(row/${shifts}.)];
      float s=(gl_FragCoord.x-.5+phase)*pitch;
      float x=s-3.5-4.*pitch;
      // First two channels measure one full period along the guide
      // and along its slanted arm. Cross sections track the arm's
      // centre in the street and aerial views.
      colour=vec4(chevron(s,0.,0.),chevron(s,-.27,0.),
          chevron(.1645-1.155*abs(x),x,0.),
          chevron(.1645-1.155*abs(x),x,1.));
    }`,
    );
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    const pixels = new Uint8Array(w * h * 4);
    gl.disable(gl.DITHER);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() || gl.isContextLost()) throw Error("WebGL error");
    return periods.map((n, i) => {
      const pitch = 7 / n;
      const groups = [0.329, 0.329, 0.78, 2.2].map((metres, channel) => {
        const length = [],
          peak = [];
        for (let j = 0; j < shifts; j++) {
          const y = (i * shifts + j) * 2;
          let total = 0,
            maximum = 0;
          for (let k = 0; k < n + (channel >= 2 ? 8 : 0); k++) {
            const a = pixels[4 * (y * w + k) + channel] / 255;
            total += a;
            maximum = Math.max(maximum, a);
          }
          length.push(total * pitch);
          peak.push(maximum);
        }
        const error = (arr) =>
          Math.max(...arr.map((s) => Math.abs(s - metres)));
        return {
          mean: length.reduce((a, b) => a + b, 0) / shifts,
          error: error(length),
          swing: Math.max(...peak) - Math.min(...peak),
          low: Math.min(...peak),
          high: Math.max(...peak),
        };
      });
      return { pitch, groups };
    });
  }, paintShader);
  const max = (a) => +Math.max(...a).toFixed(4);
  const report = [0.329, 0.329, 0.78, 2.2].map((metres, i) => {
    const points = result.map((row) => ({
      pitch: row.pitch,
      ...row.groups[i],
    }));
    const thin = points.filter((q) => q.pitch > metres);
    return {
      metres,
      bias: max(points.map((q) => Math.abs(q.mean - metres))),
      error: max(points.map((q) => q.error)),
      swing: max(thin.map((q) => q.swing)),
      near: points[0].low,
    };
  });
  console.log(
    JSON.stringify({ report, ...(process.env.DETAIL ? { result } : {}) }),
  );
  for (const r of report) {
    assert.ok(r.near > 0.98, "full contrast at the nearest physical scale");
    assert.ok(r.bias < 0.03, "mean painted length per period");
    assert.ok(r.swing < 0.32, "peak swing for a subpixel chevron");
  }
} finally {
  await browser.close();
}
