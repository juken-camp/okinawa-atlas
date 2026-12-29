// Test-only audit. Track the decoded pixels bound at draw time, including
// switches back from a shower. Checking network requests alone would not
// catch a glass material that permanently captured the first environment.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { decodeSky } from "../drive/environment.ts";

export function fingerprints() {
  const keys = {};
  for (const name of ["sky", "overcast"]) {
    const file = new URL("../public/" + name + "-pmrem.bin", import.meta.url);
    const { image } = decodeSky(gunzipSync(readFileSync(file)));
    keys[image.data.slice(8100, 8108).join("/")] = name;
  }
  if (Object.keys(keys).length !== 2)
    throw Error("Indistinct reflection probes");
  return keys;
}

export function watchClouds(codes) {
  const proto = window.WebGL2RenderingContext?.prototype;
  if (!proto) return;
  const names = new WeakMap(),
    locations = new WeakMap(),
    programs = new WeakMap();
  const bound = [];
  let unit = 0,
    current;
  function before(name, observe) {
    const fn = proto[name];
    proto[name] = function (...args) {
      if (this.canvas.parentElement?.id === "world") observe.apply(this, args);
      return fn.apply(this, args);
    };
  }
  const changes = new WeakMap();
  window.__clocks = { elapsed: -1, seconds: -1 };
  before("uniform1f", (loc, n) => {
    const name = changes.get(loc);
    if (name) window.__clocks[name] = n;
  });
  const lookup = proto.getUniformLocation;
  proto.getUniformLocation = function (program, key) {
    const loc = lookup.call(this, program, key);
    if (loc && (key === "seconds" || key === "elapsed")) changes.set(loc, key);
    if (loc && ["envMap", "map", "glazing", "glassSky"].includes(key))
      locations.set(loc, { program, key });
    return loc;
  };
  before("activeTexture", function (index) {
    unit = index - this.TEXTURE0;
  });
  before("bindTexture", function (target, texture) {
    if (target === this.TEXTURE_2D) bound[unit] = texture;
  });
  function source(target, level, ...args) {
    const texture = bound[unit];
    if (level || target !== this.TEXTURE_2D || !texture) return;
    const src = args.at(-1);
    if (src instanceof HTMLImageElement) {
      const m = src.src.match(/\/(trip-sky|overcast)\.webp$/);
      if (m) names.set(texture, m[1] === "overcast" ? "overcast" : "sky");
    } else if (src instanceof Uint16Array && src.length === 384 * 512 * 4) {
      const key = src.slice(8100, 8108).join("/");
      if (codes[key]) names.set(texture, codes[key]);
    }
  }
  before("texImage2D", source);
  before("texSubImage2D", source);
  before("useProgram", (p) => {
    current = p;
  });
  before("uniform1i", (loc, n) => {
    const ref = locations.get(loc);
    if (!ref) return;
    if (!programs.has(ref.program)) programs.set(ref.program, {});
    programs.get(ref.program)[ref.key] = n;
  });
  before("clear", function (mask) {
    if (
      mask & this.COLOR_BUFFER_BIT &&
      !this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)
    ) {
      window.__clouds = {};
      window.__cleared = (window.__cleared || 0) + 1;
    }
  });
  before(
    "copyTexSubImage2D",
    function (target, level, dx, dy, sx, sy, width, height) {
      if (
        !level &&
        width === this.drawingBufferWidth &&
        height === this.drawingBufferHeight &&
        window.__clouds
      )
        window.__clouds.copies = (window.__clouds.copies || 0) + 1;
    },
  );
  function record() {
    const mappings = programs.get(current);
    if (!mappings || !window.__clouds) return;
    for (const [k, n] of Object.entries(mappings)) {
      const sky = names.get(bound[n]);
      if (!sky) continue;
      const key = k + "/" + sky;
      window.__clouds[key] = (window.__clouds[key] || 0) + 1;
    }
  }
  for (const name of [
    "drawElements",
    "drawArrays",
    "drawElementsInstanced",
    "drawArraysInstanced",
  ])
    before(name, record);
}

// Run on a paused car outdoors (e.g. 1c:800). Follow several real frames
// and resize the render target twice, including a portrait/landscape swap.
export async function checkWindscreen(p, f) {
  const original = p.viewportSize();
  async function check(action, copies, lift = "0.000", size) {
    const pass = await f.evaluate((action) => {
      const e = (id) => document.getElementById(id);
      const before = window.__cleared;
      if (action === "sun" || action === "rain") {
        e("weather").value = action;
        e("weather").dispatchEvent(new Event("change"));
      } else if (action === "look") {
        e("look").dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowLeft" }),
        );
      } else if (action !== "resize") e(action).click();
      return before;
    }, action);
    if (size) await p.setViewportSize(size);
    await f.waitForFunction(
      ({ pass, copies, lift, size }) => {
        const c = document.querySelector("#world canvas");
        return (
          window.__cleared > pass &&
          (window.__clouds.copies || 0) === copies &&
          document.querySelector("#tour").dataset.lift === lift &&
          (!size || c.width > c.height === size.width > size.height)
        );
      },
      { pass, copies, lift, size },
    );
    const error = await f.evaluate(() =>
      document.querySelector("#world canvas").getContext("webgl2").getError(),
    );
    assert.equal(error, 0, "WebGL error after " + action);
    console.log("Windscreen", action, lift, copies);
  }
  const read = () => f.evaluate(() => window.__clocks);
  await check("rain", 1);
  const start = await read();
  await check("play", 1);
  await f.waitForFunction(
    (n) => window.__cleared >= n,
    await f.evaluate(() => window.__cleared + 2),
  );
  await check("play", 1);
  const end = await read();
  const moving = await f.evaluate(
    () => !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  console.log("Rain time", start, end, moving);
  for (const k of ["elapsed", "seconds"]) {
    assert.ok(start[k] >= 0, k + " uniform");
    assert.equal(end[k] > start[k], moving, k + " rain motion");
  }
  await check("panorama", 0);
  await check("panorama", 1);
  await check("look", 0);
  await check("front", 1);
  await check("view", 0, "1.000");
  await check("view", 1);
  await check("resize", 1, "0.000", {
    width: original.height,
    height: original.width,
  });
  await check("resize", 1, "0.000", original);
  assert.deepEqual(await read(), end, "rain moved while paused");
  await check("sun", 0);
  await check("rain", 1);
}
