import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { localPosition, modelParts } from "../drive/model-parts.ts";
import {
  cabinPart,
  compartments,
  hasCabin,
  readCabins,
} from "../drive/cabin.ts";

const bytes = readFileSync(
  new URL("../public/street/cabins.bin", import.meta.url),
);
const raw = new Uint8Array(gunzipSync(bytes)).buffer;
const data = readCabins(raw);
async function fleet(name) {
  const asset = readFileSync(
    new URL("../public/" + name + ".glb", import.meta.url),
  );
  const { scene } = await new GLTFLoader().parseAsync(
    new Uint8Array(asset).buffer,
    "",
  );
  return modelParts(scene);
}

test("Optional cabin payload has a bounded budget and rejects incomplete, corrupt and trailing data", () => {
  assert.ok(bytes.length < 40000);
  for (const bad of [
    raw.slice(0, 3),
    raw.slice(0, -1),
    raw.slice(1),
    new Uint8Array([...new Uint8Array(raw), 1]).buffer,
  ])
    assert.throws(() => readCabins(bad));
  const invalid = raw.slice(0);
  const v = new DataView(invalid);
  v.setUint16(8 + 10 * v.getUint16(4, true), 65535, true);
  assert.throws(() => readCabins(invalid), /面番号/);
  assert.equal(hasCabin("tree"), false);
  assert.equal(hasCabin("constructor"), false);
});

test("Both posed drivers are on the right with both hands on the inclined 322 mm steering rim", () => {
  for (const { positions, motion } of data.drivers) {
    const hands = [Infinity, Infinity],
      head = new T.Box3(),
      p = new T.Vector3();
    for (let i = 0; i < motion.length; i++) {
      p.fromArray(positions, i * 3);
      if (p.y > 1.16) head.expandByPoint(p);
      if (motion[i] < 80) continue;
      const x = p.x - 0.335,
        y = p.y - 0.878,
        z = p.z + 0.565;
      const r = Math.hypot(x, y * 0.913545 - z * 0.406737);
      const dist = Math.hypot(r - 0.161, y * 0.406737 + z * 0.913545);
      const j = x > 0 ? 1 : 0;
      hands[j] = Math.min(hands[j], dist);
    }
    assert.ok(head.min.x > 0.12 && head.max.x < 0.56 && head.max.y > 1.26);
    for (const d of hands)
      assert.ok(d < 0.026, "hand lost the steering wheel: " + d);
  }
});

test("Cabin fits the actual vehicle glass, parked cars are empty and LOD can recover", async () => {
  for (const [name, { actor }] of Object.entries(compartments)) {
    const glass = (await fleet(name)).find(
      (row) => row.mesh.material.name === "Smoked glass",
    );
    const parked = cabinPart(name, glass, true, data);
    const car = cabinPart(name, glass, false, data);
    const windows = new T.Box3()
      .setFromBufferAttribute(glass.mesh.geometry.attributes.position)
      .applyMatrix4(glass.base);
    const g = car.mesh.geometry;
    assert.equal(parked.mesh.geometry.index.count, data.seats.faces.length);
    assert.equal(
      g.index.count,
      data.seats.faces.length + data.drivers[actor].faces.length,
    );
    assert.ok(g.index.count <= 2800 * 3);
    const head = new T.Vector3(0.335, 1.245, -0.125).applyMatrix4(car.base);
    assert.ok(windows.containsPoint(head));
    assert.ok(head.x > 0 && head.z < 0);
    const inst = new T.InstancedMesh(g, car.mesh.material, 3);
    car.lod(inst);
    assert.equal(inst.castShadow, false);
    inst.userData.projectedSize(8);
    inst.onBeforeRender();
    assert.equal(g.drawRange.count, 0);
    inst.onAfterRender();
    inst.userData.projectedSize(95);
    inst.onBeforeRender();
    assert.equal(g.drawRange.count, Infinity);
    inst.onAfterRender();
    inst.dispose();
  }
});

test("Float instance transport preserves sub-millimetre trim in Ishigaki and starts a new batch after a seek", async () => {
  const parts = (await fleet("street/hatch")).map(({ mesh, base }) => {
    const inst = new T.InstancedMesh(mesh.geometry, mesh.material, 2);
    inst.count = 0;
    return { inst, base };
  });
  const cell = new T.Vector3(),
    p = new T.Vector3(),
    packed = new T.Matrix4();
  const floats = (v) => v.fromArray(v.toArray().map(Math.fround));
  for (const [lon, lat] of [
    [124.153401, 24.345343],
    [125.282, 24.799],
    [127.96, 26.58],
  ]) {
    const origin = new T.Vector3(
      (((180 + lon) / 360) * 2048 - 1752) * 256,
      0.142,
      ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 1024 -
        868) *
        256,
    );
    for (const { inst } of parts) inst.count = 0;
    for (const dx of [0, 2.78]) {
      const at = origin.clone().add(new T.Vector3(dx, 0, -dx));
      localPosition(parts, p, ...at.toArray());
      if (!dx) cell.copy(parts[0].inst.position);
      for (const { inst, base } of parts) {
        assert.ok(inst.position.equals(cell));
        assert.ok(inst.position.clone().add(p).distanceTo(at) < 1e-10);
        const m = new T.Matrix4()
          .makeRotationY(1.2)
          .scale(new T.Vector3().setScalar(1.54 / 69))
          .setPosition(p)
          .multiply(base);
        inst.setMatrixAt(inst.count, m);
        inst.getMatrixAt(inst.count++, packed);
        const a = inst.geometry.attributes.position;
        const cam = p.clone().add(new T.Vector3(-0.08, 0.02, -0.017));
        const cam32 = floats(cam.clone());
        let worst = 0;
        for (let i = 0; i < a.count; i++) {
          const v = new T.Vector3().fromBufferAttribute(a, i);
          const exact = v.clone().applyMatrix4(m).sub(cam);
          const approx = floats(v.applyMatrix4(packed)).sub(cam32);
          worst = Math.max(worst, exact.distanceTo(approx) * 69);
        }
        assert.ok(worst < 0.0001, "maximum position error " + worst + " m");
      }
    }
  }
  for (const { inst } of parts) inst.dispose();
});
