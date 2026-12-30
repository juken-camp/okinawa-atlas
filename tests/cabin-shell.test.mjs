import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { modelParts } from "../drive/model-parts.ts";
import { readSilhouettes, attachSilhouette } from "../drive/silhouette.ts";
import { readCabins, cabinPart, compartments } from "../drive/cabin.ts";
import { fitWheels } from "../drive/wheels.ts";

const raw = (name) => readFileSync("public/street/" + name);
const bytes = (name) => Uint8Array.from(raw(name)).buffer;
const levels = readSilhouettes(bytes("silhouettes.bin"));
const data = readCabins(Uint8Array.from(gunzipSync(raw("cabins.bin"))).buffer);
const upward = new T.Vector3(0, 1, 0);
const heights = { kei: 1.82, taxi: 1.65, hatch: 1.54 };

async function assemble(type) {
  const { scene } = await new GLTFLoader().parseAsync(bytes(type + ".glb"), "");
  const name = "street/" + type;
  const parts = modelParts(scene);
  for (const p of parts)
    p.lod = attachSilhouette(
      p.mesh.geometry,
      levels,
      p.hub ? 16 : p.mesh.material.name === "Paint" ? 56 : 30,
    );
  const pane = parts.find((p) => p.mesh.material.name === "Smoked glass");
  const {
    index,
    attributes: { position, normal },
  } = pane.mesh.geometry;
  const glass = pane.mesh.material;
  const before = index.array.slice();
  const coordinates = position.array.slice(),
    directions = normal.array.slice();
  fitWheels(parts, name);
  const cabin = cabinPart(name, pane, false, data);
  const h = heights[type],
    scale = new T.Matrix4().makeScale(h, h, h);
  const fit = scale.clone().multiply(cabin.base);
  const outer = parts
    .filter((p) => !p.hub)
    .map((p) => {
      const object = new T.Mesh(p.mesh.geometry, p.mesh.material);
      object.matrixWorld.multiplyMatrices(scale, p.base);
      return object;
    });
  const { mesh } = cabinPart(name, pane, true, data);
  const seat = new T.Mesh(mesh.geometry, mesh.material);
  seat.matrixWorld.copy(fit);
  const forward = (point, slope) =>
    new T.Raycaster(
      point,
      new T.Vector3(0, slope, -1).normalize(),
    ).intersectObjects([...outer, seat], false)[0];
  const cast = (point, direction, limit = Infinity) =>
    new T.Raycaster(point, direction, 0, limit).intersectObjects(outer, false);
  const driver = data.drivers[compartments[name].actor];
  function points(section, select = () => true) {
    const result = [];
    for (let i = 0; i < section.motion.length; i++) {
      if (select(section.motion[i]))
        result.push(
          new T.Vector3().fromArray(section.positions, i * 3).applyMatrix4(fit),
        );
    }
    return result;
  }
  const fixed = points(data.seats, (m) => m === 0);
  const body = points(driver);
  return {
    type,
    position,
    normal,
    coordinates,
    directions,
    before,
    glass,
    pane,
    fit,
    cast,
    paint: outer.find((m) => m.material.name === "Paint"),
    forward,
    lower: [...fixed, ...body].filter((v) => v.y < 1),
    seats: fixed.filter((v) => v.y > 0.57 && v.z > -0.21 && v.z < 0.27),
    dash: fixed.filter((v) => v.z < -0.6),
    head: new T.Box3().setFromPoints(body),
    hands: points(driver, (m) => m >= 80),
    wheel: points(data.seats, (m) => m === 1),
  };
}
const fleet = await Promise.all(Object.keys(heights).map(assemble));

test("左右の窓と前後ガラスは位置・法線・材質を保ち、床を覆う面だけを除く", () => {
  for (const {
    type,
    pane,
    position,
    normal,
    coordinates,
    directions,
    before,
    glass,
  } of fleet) {
    const { geometry: g, material } = pane.mesh;
    assert.equal(g.attributes.position, position);
    assert.equal(g.attributes.normal, normal);
    assert.deepEqual(position.array, coordinates);
    assert.deepEqual(normal.array, directions);
    assert.equal(material, glass);
    const y = Array.from(
      { length: position.count },
      (_, i) =>
        new T.Vector3().fromBufferAttribute(position, i).applyMatrix4(pane.base)
          .y,
    );
    const bottom = Math.min(...y);
    const expected = [];
    for (let i = 0; i < before.length; i += 3) {
      const face = before.slice(i, i + 3);
      if (!face.every((id) => y[id] < bottom + 0.0001)) expected.push(...face);
    }
    assert.equal(
      before.length - expected.length,
      3 * { kei: 6, taxi: 8, hatch: 0 }[type],
    );
    assert.deepEqual([...g.index.array], expected);
  }
});

test("前後左右の内張りと床の手前に車体の塗装が残らず窓の下枠は閉じている", () => {
  for (const { type, cast } of fleet) {
    if (type === "hatch") continue;
    for (const x of [-0.48, 0, 0.48])
      for (const z of [-0.52, 0.11, 0.52]) {
        const [hit] = cast(new T.Vector3(x, 1.1, z), new T.Vector3(0, -1, 0));
        assert.equal(hit.object.material.name, "Tyre");
        assert.ok(hit.point.y > 0.39 && hit.point.y < 0.52);
        assert.ok(hit.face.normal.length() > 0.99);
      }
    for (const side of [-1, 1]) {
      const origin = new T.Vector3(0, 0.72, 0.02);
      for (const direction of [
        new T.Vector3(side, 0, 0),
        new T.Vector3(0, 0, side),
      ]) {
        const [hit] = cast(origin, direction);
        assert.equal(hit.object.material.name, "Tyre");
        assert.ok(hit.distance > 0.54 && hit.distance < 1.35);
      }
      const sill = new T.Vector3(
        side * (type === "kei" ? 0.68 : 0.81),
        1.04,
        0.08,
      );
      const edge = cast(sill, new T.Vector3(0, -1, 0)).find(
        ({ object }) => object.material.name !== "Smoked glass",
      );
      assert.equal(edge.object.material.name, "Paint");
      assert.ok(edge.point.y > 0.91 && edge.point.y < 1);
    }
  }
});

test("軽とタクシーの窓下の塗装は荷室の丸みで折り返さず、全ての面が上を向く", () => {
  for (const { type, paint } of fleet) {
    if (type === "hatch") continue;
    const { attributes, drawRange, index } = paint.geometry;
    const y = type === "kei" ? 0.989 : 0.918;
    const corner = (i) =>
      new T.Vector3()
        .fromBufferAttribute(attributes.position, index.getX(i))
        .applyMatrix4(paint.matrixWorld);
    let faces = 0;
    const full = Math.min(drawRange.count, index.count);
    for (let i = 0; i < full; i += 3) {
      const vertices = [corner(i), corner(i + 1), corner(i + 2)];
      if (vertices.some((v) => Math.abs(v.y - y) > 0.001)) continue;
      const tri = new T.Triangle(...vertices);
      assert.ok(tri.getArea() > 0.00001);
      assert.ok(tri.getNormal(new T.Vector3()).y > 0.999, type + " " + i / 3);
      faces++;
    }
    assert.equal(faces, 24);
  }
});

test("運転者と座席、ダッシュボードがドアや足元の内張りを貫通しない", () => {
  const origin = new T.Vector3(0, 0.75, 0);
  for (const { type, cast, lower } of fleet) {
    if (type === "hatch") continue;
    for (const v of lower) {
      const dir = v.clone().sub(origin);
      const length = dir.length();
      const [hit] = cast(origin, dir.normalize(), length + 0.0001);
      assert.ok(!hit, type + " " + v.toArray().join(","));
    }
  }
});

test("右前窓から手、ステアリング、背もたれとダッシュボードまでの見通しがある", () => {
  for (const { type, cast, hands, wheel, seats, dash } of fleet) {
    if (type === "hatch") continue;
    // Side views, in model metres. Count only rays going through a pane.
    const eye =
      type === "kei"
        ? new T.Vector3(2.54, 1.445, -1.027)
        : new T.Vector3(3.52, 1.438, -0.578);
    // The lower rim and dashboard can sit behind the window frame.
    for (const [targets, ratio] of [
      [hands, 0.85],
      [wheel, 0.73],
      [seats, 0.85],
      [dash, 0.78],
    ]) {
      let through = 0,
        clear = 0;
      for (const v of targets) {
        const dir = v.clone().sub(eye);
        const hits = cast(eye, dir.clone().normalize(), dir.length() - 0.00025);
        if (!hits.some((row) => row.object.material.name === "Smoked glass"))
          continue;
        through++;
        if (hits.every((row) => row.object.material.name === "Smoked glass"))
          clear++;
      }
      assert.ok(through > 80);
      assert.ok(clear / through > ratio, type + " " + clear + "/" + through);
    }
  }
});

test("3車種の運転席は屋根と前方への視線に余裕があり、両手がリムに届く", () => {
  for (const { type, cast, forward, fit, head, hands, wheel } of fleet) {
    const at = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(fit);
    const centre = at(0.335, 0.878, -0.565);
    // Approximate eye height from the crown. No biometric measurements.
    const eye = at(0.335, 1.22, -0.155);
    eye.y = head.max.y - 0.105;
    const [roof] = cast(eye, upward);
    assert.equal(roof.object.material.name, "Paint");
    assert.ok(
      roof.point.y - head.max.y > 0.04 && roof.point.y - head.max.y < 0.26,
      type,
    );
    for (const slope of [-0.25, 0, 0.1]) {
      const pane = forward(eye, slope);
      assert.equal(pane.object.material.name, "Smoked glass", type);
    }
    assert.ok(eye.y - Math.max(...wheel.map((v) => v.y)) > 0.13);
    assert.ok(centre.x > 0.28 && centre.x < 0.4 && eye.z - centre.z > 0.38);
    for (const side of [-1, 1]) {
      const hand = hands.filter((v) => (v.x - centre.x) * side > 0);
      const distance = Math.min(
        ...hand.flatMap((p) => wheel.map((v) => v.distanceTo(p))),
      );
      assert.ok(distance < 0.016, type + " " + side + " " + distance);
    }
  }
});
