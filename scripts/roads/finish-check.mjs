// node scripts/roads/finish-check.mjs /tmp/finish
// Build locally, render both materials from the same asset files and save PNGs.
import { build } from "vite";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
const dest = process.argv[2];
if (!dest) throw Error("Expected an output folder");
mkdirSync(dest, { recursive: true });
const built = await build({
  configFile: false,
  logLevel: "error",
  build: {
    lib: {
      name: "SurfaceTest",
      entry: resolve("scripts/roads/finish-scene.mjs"),
      formats: ["iife"],
    },
    write: false,
    copyPublicDir: false,
    minify: false,
    target: "es2022",
  },
});
const { output } = Array.isArray(built) ? built[0] : built;
const browser = process.env.WEBKIT
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
    });
try {
  const page = await browser.newPage();
  const errors = [];
  const mismatches = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.route("**/*", async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/")
      return r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>surface test</title>",
      });
    if (/^\/((kokusai|street)\/)?[a-z0-9_-]+\.webp$/i.test(path))
      return r.fulfill({
        contentType: "image/webp",
        body: readFileSync("public" + path),
      });
    return r.abort();
  });
  await page.goto("http://127.0.0.1/");
  await page.addScriptTag({
    content: output.find((o) => o.type === "chunk").code,
  });
  for (const [name, x, z] of [
    ["urban", -389.25, 347.125],
    ["coast", 383.859375, -595.9375],
    ["west", -4700.25, 3515.25],
    ["edge", -380.0625, 339.9375],
  ]) {
    if (process.env.PATCH_SAMPLES && name !== "urban") continue;
    const data = await page.evaluate((v) => window.SurfaceTest.sample(v), {
      cement: Number(process.env.CEMENT || 0),
      size: 288,
      samples: Number(process.env.PATCH_SAMPLES || 0),
      x,
      z,
      weather: name === "edge" ? ["dry"] : ["dry", "rain"],
      recenter: name === "edge",
    });
    for (const [key, stats] of Object.entries(data)) {
      const path = dest + "/" + name + "-" + key;
      writeFileSync(
        path + ".png",
        Buffer.from(stats.image.split(",")[1], "base64"),
      );
      delete stats.image;
      // Projection or the final mip blend can differ by a few samples
      // when the camera moves. The identity checks do not move it.
      const moved = key.endsWith("-rebase") || key.endsWith("-adjacent");
      if (
        stats.n !== 288 * 288 ||
        stats.diff.mean > (moved ? 0.2 : 0.1) ||
        stats.diff.p95 > 1 ||
        stats.diff.pixels > (moved ? stats.n * 0.00025 : 0)
      )
        mismatches.push([name, key, stats.diff]);
    }
    console.log(
      name,
      Object.values(data)
        .map((r) => r.diff.mean.toFixed(2))
        .join(" "),
    );
    writeFileSync(
      dest + "/" + name + ".json",
      JSON.stringify({ x, z, data }) + "\n",
    );
  }
  if (errors.length) throw Error(errors.join("\n").slice(0, 2500));
  if (mismatches.length) {
    console.log(JSON.stringify(mismatches));
    if (!process.env.MEASURE_ONLY) throw Error("Unstable surface response");
  }
} finally {
  await browser.close();
}
