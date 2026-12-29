import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { decodeSky } from "../drive/environment.ts";
import { shower, rainCount, rainCell } from "../drive/shower.ts";

import { wetGlass } from "../drive/windshield.ts";

const at = (name) =>
  readFileSync(new URL("../public/" + name, import.meta.url));

test("pre-filtered daylight and rain fit the same HDR slot without clipping the relative highlights", () => {
  const skies = ["sky-pmrem.bin", "overcast-pmrem.bin"].map((name) => {
    const texture = decodeSky(gunzipSync(at(name)));
    assert.equal(texture.mapping, T.CubeUVReflectionMapping);
    assert.equal(texture.type, T.HalfFloatType);
    const { data, width, height } = texture.image;
    assert.equal(width, 384);
    assert.equal(height, 512);
    let peak = 0,
      high = 0,
      black = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 0x3c00) throw Error("Non-opaque probe");
      for (let c = 0; c < 3; c++) {
        const value = data[i + c];
        if (value >= 0x7c00) throw Error("Negative or non-finite light");
        if (value === 0) black++;
        if (value > 0x3c00) high++;
        peak = Math.max(peak, value);
      }
    }
    assert.ok(black < data.length / 3, name + " unexpectedly empty");
    assert.ok(high > 1000, name + " highlights were lost");
    return T.DataUtils.fromHalfFloat(peak);
  });
  assert.ok(skies[1] < skies[0], skies.join(" / "));
  const dome = at("overcast.webp");
  assert.equal(dome.toString("ascii", 8, 12), "WEBP");
  assert.ok(dome.length + at("overcast-pmrem.bin").length < 320 * 1024);
});

test("drops cross positive and negative cell boundaries in world space without a jump", () => {
  const { rain } = shower();
  const { span } = rain.material.uniforms;
  const wrap = (v, s) => ((((v + s * 0.5) % s) + s) % s) - 0.5 * s;
  for (let i = 0; i < 3; i++) {
    const period = span.value.getComponent(i);
    for (const k of [-11517, -1, 0, 1, 11517]) {
      const centre = k * period;
      const sample = (origin) => {
        const eye = new T.Vector3().setComponent(i, origin / 69);
        const local = rainCell(eye, new T.Vector3()).getComponent(i);
        return origin + wrap(3 - local, period);
      };
      assert.ok(
        Math.abs(sample(centre - 0.1) - sample(centre + 0.1)) < 0.000001,
      );
    }
  }
});

test("the shower reuses one unmodified buffer, clamps large time steps and freezes when paused, dry or sheltered", () => {
  const { rain, update } = shower();
  const geometry = rain.geometry;
  const { elapsed, visibility } = rain.material.uniforms;
  const p = geometry.getAttribute("position");
  const seed = geometry.getAttribute("sizeSeed");
  const eye = new T.Vector3(0.68, 0.43, -0.31);
  assert.equal(p.count, rainCount * 2);
  for (let i = 0; i < p.count; i += 2) {
    for (const a of [p, seed])
      for (let c = 0; c < a.itemSize; c++)
        assert.equal(a.getComponent(i, c), a.getComponent(i + 1, c));
  }
  const version = p.version;
  update(eye, 0.39, 1, 90);
  assert.equal(elapsed.value, 0.1);
  assert.ok(rain.visible);
  update(eye, 0.39, 0.3, 0);
  assert.equal(visibility.value, 0.3);
  update(eye, 0.39, 0, 0.08);
  assert.equal(elapsed.value, 0.1);
  assert.equal(rain.visible, false);
  update(eye, 0.39, 1, 1 / 30);
  assert.equal(elapsed.value, 0.1 + 1 / 30);
  assert.equal(version, p.version);
  assert.equal(rain.material.depthWrite, false);
  assert.ok(rain.position.equals(eye));
});

test("wet windscreen uses a single correctly-sized copy per draw and releases the GPU allocations", () => {
  const { mesh, update, dispose } = wetGlass();
  assert.equal(mesh.visible, false);
  const { street, seconds } = mesh.material.uniforms;
  const frame = street.value;
  const counts = { frame: 0, material: 0, geometry: 0 };
  for (const [key, obj] of Object.entries({
    frame,
    material: mesh.material,
    geometry: mesh.geometry,
  }))
    obj.addEventListener("dispose", () => counts[key]++);
  const copies = [];
  let queried = 0;
  const draw = (w, h) =>
    mesh.onBeforeRender({
      getContext() {
        queried++;
        return { getContextAttributes: () => ({ alpha: false }) };
      },
      getDrawingBufferSize: (v) => v.set(w, h),
      copyFramebufferToTexture: (texture) => {
        assert.equal(texture, frame);
        assert.equal(texture.format, T.RGBFormat);
        assert.equal(texture.internalFormat, "RGB8");
        copies.push([texture.image.width, texture.image.height]);
      },
    });
  update(1, 0.06);
  assert.ok(mesh.visible);
  draw(393, 852);
  update(1, 0);
  draw(393, 852);
  assert.equal(counts.frame, 1);
  draw(852, 393);
  assert.equal(counts.frame, 2);
  assert.equal(queried, 1);
  assert.deepEqual(copies, [
    [393, 852],
    [393, 852],
    [852, 393],
  ]);
  update(0, 0.1);
  assert.equal(mesh.visible, false);
  assert.equal(seconds.value, 0.06);
  dispose();
  assert.deepEqual(counts, { frame: 3, material: 1, geometry: 1 });
});
