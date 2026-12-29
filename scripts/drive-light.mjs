// Pre-filter the original CC0 HDR panorama once with the pinned Three build.
// Run from the repo root with Chromium and Playwright. All inputs are local.
import { chromium } from "playwright";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { strict as assert } from "node:assert";

// Optional rain preset. The source is never downloaded by a visitor.
// node scripts/drive-light.mjs public/overcast-pmrem.bin SOURCE.hdr public/overcast.webp
const rain = process.argv[3]
  ? (await import("./overcast.mjs")).bakeShower(
      process.argv[3],
      process.argv[4],
    )
  : null;

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
});
try {
  const p = await browser.newPage();
  const files = {
    "sky.hdr": "scripts/sky.hdr",
    "three.module.js": "node_modules/three/build/three.module.js",
    "three.core.js": "node_modules/three/build/three.core.js",
    "HDRLoader.js": "node_modules/three/examples/jsm/loaders/HDRLoader.js",
  };
  await p.route("**/*", (r) => {
    const file = new URL(r.request().url()).pathname.slice(1);
    if (file === "")
      return r.fulfill({
        contentType: "text/html",
        body: '<script type="importmap">{"imports":{"three":"/three.module.js"}}</script>',
      });
    if (rain && file === "cloud.bin")
      return r.fulfill({ contentType: "application/octet-stream", body: rain });
    if (!Object.hasOwn(files, file)) return r.abort();
    return r.fulfill({
      body: readFileSync(files[file]),
      contentType: file.endsWith(".js")
        ? "text/javascript"
        : "application/octet-stream",
    });
  });
  await p.goto("http://localhost/");
  const bytes = await p.evaluate(async (rainy) => {
    const T = await import("three");
    const { HDRLoader } = await import("/HDRLoader.js");
    const renderer = new T.WebGLRenderer();
    let original;
    if (rainy) {
      const pixels = await (await fetch("/cloud.bin")).arrayBuffer();
      original = new T.DataTexture(
        new Uint16Array(pixels),
        1024,
        512,
        T.RGBAFormat,
        T.HalfFloatType,
      );
      original.colorSpace = T.LinearSRGBColorSpace;
      original.flipY = true;
      original.minFilter = original.magFilter = T.LinearFilter;
    } else original = await new HDRLoader().loadAsync("/sky.hdr");
    // The sun is represented by our shadow-casting directional light.
    // Preserve the HDR cloud highlights for reflections without baking a
    // second, unshadowed sun into every rough surface.
    const pixels = original.image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const peak = T.DataUtils.fromHalfFloat(
        Math.max(pixels[i], pixels[i + 1], pixels[i + 2]),
      );
      const stop = rainy ? 1 : 1.37 * Math.min(1, 21 / Math.max(1, peak));
      for (let c = 0; c < 3; c++)
        pixels[i + c] = T.DataUtils.toHalfFloat(
          T.DataUtils.fromHalfFloat(pixels[i + c]) * stop,
        );
    }
    original.needsUpdate = true;
    const filter = new T.PMREMGenerator(renderer);
    const cube = filter.fromEquirectangular(original);
    if (
      cube.width !== 768 ||
      cube.height !== 1024 ||
      cube.texture.type !== T.HalfFloatType ||
      T.REVISION !== "180"
    )
      throw Error("Review the CubeUV atlas layout before updating the build");
    // The top two rows of faces are the 256px sharp level. The remaining
    // rectangle is exactly the 128px layout (including the extra rough LODs).
    const w = 384,
      h = 512,
      texels = new Uint16Array(w * h * 4);
    renderer.readRenderTargetPixels(cube, 0, 512, w, h, texels);
    const encoded = new Uint8Array(w * h * 6);
    let peak = 0;
    for (let c = 0; c < 3; c++) {
      let last = 0;
      for (let i = 0; i < w * h; i++) {
        const v = texels[4 * i + c];
        if (v >= 0x7c00) throw Error("expected a finite non-negative radiance");
        peak = Math.max(peak, v);
        const delta = (v - last) & 65535;
        encoded[i + 2 * c * w * h] = delta & 255;
        encoded[i + (2 * c + 1) * w * h] = delta >> 8;
        last = v;
      }
    }
    if (peak <= 0x3c00) throw Error("HDR range lost");
    filter.dispose();
    cube.dispose();
    original.dispose();
    renderer.dispose();
    const pieces = [];
    for (let i = 0; i < encoded.length; i += 8192)
      pieces.push(String.fromCharCode(...encoded.subarray(i, i + 8192)));
    return btoa(pieces.join(""));
  }, !!rain);
  const raw = Buffer.from(bytes, "base64");
  assert.equal(raw.length, 384 * 512 * 6);
  const gzip = gzipSync(raw, { level: 9 });
  const out = process.argv[2] || "public/sky-pmrem.bin";
  writeFileSync(out, gzip);
  console.log("Pre-filtered 128px CubeUV", out, gzip.length, "bytes");
} finally {
  await browser.close();
}
