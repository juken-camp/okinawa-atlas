import { districtHaze, hazeAt } from "../drive/district-haze.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  roofSamples,
  skyExposure,
  size,
  pitch,
  cells,
  below,
  step,
} from "../drive/sky-exposure.ts";
import { porchLights, volumeDepth } from "../drive/porch-light.ts";

const door = {
  x: 1.5,
  z: 1.5,
  y: 2.23,
  nx: 1,
  nz: 0,
  power: 0.54,
  width: 2,
  warmth: 0.75,
  depth: 3.16,
};
function render(doors, sites = [], x = 0, z = 0, y = 0) {
  const data = roofSamples(x, y, z, sites);
  const sky = skyExposure(data);
  const texture = porchLights({ ...data, doors }, sky);
  assert.deepEqual(texture.subarray(0, sky.length), sky);
  assert.equal(texture.length, volumeDepth * size * size * 4);
  assert.ok(texture.byteLength <= 384 * 1024);
  return (i, j, k = 0) => {
    const ix = 32 + i - data.origin.x / pitch,
      iz = 32 + j - data.origin.z / pitch;
    const p =
      4 *
      (ix + size * (iz + size * (cells + (k + below - data.origin.y) / step)));
    return Array.from(texture.subarray(p, p + 4));
  };
}
test("Modelled entrances light only the outward receiver, with a bounded taper and incoming direction", () => {
  const light = render([door]);
  const [warm, cool, x, z] = light(1, 0, 4);
  assert.ok(warm > cool && cool > 0);
  assert.ok(x < 50 && z === 128);
  assert.ok(light(1, 0)[0] > light(2, 0)[0] && light(2, 0)[0] > light(3, 0)[0]);
  assert.equal(light(-1, 0)[0], 0);
  assert.deepEqual(light(6, 0), [0, 0, 128, 128]);
  assert.ok(light(1, 0, 12)[0] < light(1, 0, 0)[0]);
  const east = render([{ ...door, nx: 0, nz: 1, warmth: 0 }]);
  assert.ok(east(0, 1)[1] > 0 && east(0, 1)[3] < 60);
  assert.equal(east(0, 1)[0], 0);
});
test("Porch irradiance uses existing roof heights and first hit, and remains anchored when the camera crosses a grid boundary", () => {
  const ring = [
    { x: 3, y: -4 },
    { x: 6, y: -4 },
    { x: 6, y: 6 },
    { x: 3, y: 6 },
  ];
  const open = render([door]),
    wall = render([door], [{ ring, y: 6 }]);
  assert.ok(open(2, 0)[0] > 0 && wall(2, 0)[0] === 0);
  assert.deepEqual(render([door], [{ ring, y: 1 }])(2, 0), open(2, 0));
  const moved = render([door], [], 9.3, -11, 5);
  for (let j = -5; j < 6; j++)
    for (let i = -5; i < 6; i++) assert.deepEqual(moved(i, j), open(i, j));
});
test("Opposite apertures cancel direction, retain both colours and clear cleanly on an empty or invalid tile", () => {
  const joined = render([
    { ...door, warmth: 1 },
    { ...door, x: 7.5, nx: -1, warmth: 0 },
  ])(1, 0);
  assert.equal(joined[0], joined[1]);
  assert.deepEqual(joined.slice(2), [128, 128]);
  assert.deepEqual(render([])(1, 0), [0, 0, 128, 128]);
  for (const p of [
    { ...door, power: 0 },
    { ...door, y: Infinity },
    { ...door, z: NaN },
    { ...door, x: 5555 },
  ]) {
    assert.deepEqual(render([p])(1, 0), [0, 0, 128, 128]);
  }
});

import { lowWindows, roomEmission } from "../drive/window-wash.ts";
import { elevation } from "../drive/elevations.ts";
import { nightLights, registerPorches } from "../drive/emitters.ts";
import * as T from "three";

test("Window spill respects the rendered window bays, door location and correct storey", () => {
  const b = {
    ring: [
      { x: -12, y: -8 },
      { x: 12, y: -8 },
      { x: 12, y: 8 },
      { x: -12, y: 8 },
    ],
    floor: 7,
    rise: 1,
    height: 14,
    seed: 476012,
    sign: 1,
    style: { edge: 0, entrance: 1, family: 1, industrial: false },
  };
  const light = lowWindows({ buildings: [b], x: 12, z: 44 });
  assert.ok(light.length > 2);
  const front = elevation(b.style, b.seed, 0, 24, b.height);
  assert.ok(light.some((p) => p.nz === -1));
  const door = (front.id >> 12) & 63;
  for (const p of light) {
    assert.ok(p.y > 7 && p.y < 14);
    assert.ok(p.power > 0 && p.power < 1 && p.warmth >= 0 && p.warmth <= 1);
    if (p.nz === -1 && p.y < 10.25)
      assert.notEqual(Math.floor((p.x / 24) * front.span), door);
  }
  assert.deepEqual(lowWindows({ buildings: [b], x: 12, z: 44 }), light);
  assert.deepEqual(
    lowWindows({
      buildings: [{ ...b, style: { ...b.style, industrial: true } }],
      x: 12,
      z: 44,
    }),
    [],
  );
  const energy = Array.from({ length: 40 }, (_, j) =>
    roomEmission(front.id, j, 0),
  );
  assert.ok(energy.some(Boolean) && energy.some((t) => !t));
});
test("Entry lights share two scene spots, leave the pavement on exit and do not glow during the day", () => {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(),
    batch = new T.Group();
  scene.add(batch);
  const light = nightLights(scene);
  light.start();
  const spots = [];
  scene.traverse((o) => {
    if (o.isSpotLight) spots.push(o);
  });
  assert.equal(spots.length, 2);
  registerPorches(batch, [door, { ...door, power: 0.06, x: -1 }]);
  assert.deepEqual(light.update(camera, 1, 0), { lamps: 1, halos: 0 });
  assert.equal(light.shopLights, 1);
  const source = spots.find((s) => s.intensity > 0);
  assert.ok(
    source.color.r > source.color.b &&
      source.target.position.x > source.position.x,
  );
  assert.ok(
    source.target.position.y < source.position.y && source.distance * 69 < 10,
  );
  assert.ok(Math.abs(source.position.y * 69 - (door.y - 0.05)) < 0.01);
  assert.equal(light.update(camera, 0, 0).lamps, 0);
  assert.equal(light.shopLights, 0);
  camera.position.x = 35 / 69;
  assert.equal(light.update(camera, 1, 0).lamps, 0);
  camera.position.x = 0;
  assert.equal(light.update(camera, 1, 1).lamps, 0);
  registerPorches(batch, []);
  assert.equal(light.update(camera, 1, 0).lamps, 0);
  light.dispose();
});

test("Sky glow follows local lit frontage with smooth world samples, not preset or city names", () => {
  const doors = [
    door,
    { ...door, x: -27.2, width: 1.2 },
    { ...door, x: 32, z: -32 },
  ];
  const a = districtHaze(0, 0, doors),
    b = districtHaze(-42, 42, doors);
  const before = hazeAt(a, -19.15, 21.2);
  assert.ok(before > 0 && before < 1);
  assert.ok(Math.abs(before - hazeAt(b, -19.15, 21.2)) < 1e-12);
  assert.ok(Math.abs(hazeAt(a, 11.99999, 3) - hazeAt(a, 12.00001, 3)) < 1e-6);
  assert.equal(hazeAt(a, 73, 73), 0);
  assert.equal(hazeAt(undefined, 12, 3), 0);
  assert.equal(hazeAt(districtHaze(0, 0, [{ ...door, power: 0 }]), 0, 0), 0);
  assert.ok(
    hazeAt(districtHaze(0, 0, Array(100).fill(door)), 0, 0) > hazeAt(a, 0, 0),
  );
});
