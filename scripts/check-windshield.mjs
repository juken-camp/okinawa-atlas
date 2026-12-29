// Isolate the screen copy from the full scene. No network or route fixture.
import { build, normalizePath } from "vite";
import { webkit, chromium } from "playwright";
import assert from "node:assert/strict";
const useWebkit = process.env.ENGINE === "webkit";
const entry = normalizePath(process.cwd() + "/scripts/windshield-test.ts");
const [js] = await build({
  configFile: false,
  logLevel: "error",
  plugins: [
    {
      name: "windshield-test",
      resolveId(id) {
        if (normalizePath(id) === entry) return entry;
      },
      load(id) {
        if (id !== entry) return;
        return `import * as T from "three";import {wetGlass} from "/drive/windshield.ts";window.T=T;window.wetGlass=wetGlass;`;
      },
    },
  ],
  build: {
    write: false,
    minify: false,
    lib: { entry, formats: ["iife"], name: "glassCheck", fileName: "glass" },
  },
});
const b = useWebkit
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: ["--enable-unsafe-swiftshader"],
    });
try {
  const p = await b.newPage({ viewport: { width: 540, height: 540 } });
  const warnings = [];
  p.on("console", (m) => {
    if (/INVALID_|(GL|WebGL) ERROR|Error:/.test(m.text()))
      warnings.push(m.text());
  });
  p.on("pageerror", (m) => warnings.push(String(m)));
  await p.addScriptTag({ content: js.output[0].code });
  const results = await p.evaluate(() => {
    const { T, wetGlass } = window;
    const values = [];
    for (const alpha of [false, true]) {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("webgl2", { alpha, antialias: true });
      const renderer = new T.WebGLRenderer({ canvas, context });
      const view = new T.PerspectiveCamera();
      const scene = new T.Scene();
      const pane = wetGlass();
      scene.add(pane.mesh);
      scene.background = new T.Color("#4989cf");
      for (const [width, height] of [
        [341, 511],
        [341, 511],
        [507, 319],
        [360, 512],
      ]) {
        renderer.setSize(width, height);
        pane.update(1, 0.016);
        renderer.render(scene, view);
        const glError = context.getError();
        const pixels = new Uint8Array(width * height * 4);
        context.readPixels(
          0,
          0,
          width,
          height,
          context.RGBA,
          context.UNSIGNED_BYTE,
          pixels,
        );
        const center = [...pixels.subarray(0, 3)];
        let dark = 0,
          bright = 0;
        for (let j = 0; j < pixels.length; j += 4) {
          if (pixels[j] < center[0] - 5) dark++;
          if (pixels[j] > center[0] + 8) bright++;
        }
        const frame = pane.mesh.material.uniforms.street.value;
        values.push({
          alpha: context.getContextAttributes().alpha,
          glError,
          format: frame.internalFormat,
          center,
          dark,
          bright,
        });
      }
      pane.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    }
    return values;
  });
  console.log(
    useWebkit ? "WebKit" : "Chrome",
    results
      .map((v) => [v.alpha, v.glError, v.format, v.dark, v.bright].join("/"))
      .join(" "),
  );
  for (const row of results) {
    assert.equal(row.glError, 0);
    assert.ok(row.center[2] > 120);
    assert.ok(row.dark > 10 && row.bright > 10);
  }
  assert.deepEqual(warnings, []);
} finally {
  await b.close();
}
