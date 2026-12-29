import test from "node:test";
import assert from "node:assert/strict";
import { nearestPassing, spatial } from "../drive/ambience.ts";
import {
  wallGrid, tableWidth, tableRows, frontageGrid,
} from "../drive/reflection-grid.ts";
import {
  acousticScreen,
  echoMetres,
  speedOfSound,
  streetReturns,
} from "../drive/street-acoustics.ts";

const near = (a, b, tol = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const origin = { x: 0, y: 0, z: 0 };
const listener = { x: 0, y: 1.65, z: 0 };
const field = (...faces) => ({
  origin,
  faces: Float32Array.from(faces.flat()),
});
// The face looks back towards the listener at X=0.
function right(x, z = 8, span = 16, floor = 0, height = 9, id = 0) {
  return [x, z, 0, -span, floor, height, 257, id];
}
const total = (mix) => mix.taps.reduce((n, v) => n + v.level ** 2, 0);
function centroid(mix) {
  const energy = total(mix);
  return mix.taps.reduce(
    (n, v, i) => n + v.level ** 2 * (2 * echoMetres[i] / speedOfSound), 0,
  ) / energy;
}

test("描画と同じ壁を読み、シーク先で同数の壁や空の区画に更新しても旧位置を使わない", () => {
  const grid = wallGrid(), mix = streetReturns();
  const scene = {
    origin: { x: 0, y: 15, z: 0 },
    get faces() { return grid.faces(); },
  };
  const source = { x: 12, z: 0 };
  const ear = { ...listener, y: 16.65 };
  const screen = () => acousticScreen(scene, ear, source, 15.5, 1.7);
  const add = (x, reversed) => {
    const ring = [[x, -9], [x + 2, -9], [x + 2, 9], [x, 9]];
    if (reversed) ring.reverse();
    grid.add({
      ring: ring.map(([x, y]) => ({ x, y })),
      floor: 15, height: 7, rise: 0,
      sign: reversed ? -1 : 1,
      style: { family: 0, edge: -1, industrial: false, entrance: 0 },
      seed: 0,
    }, scene.origin.y);
    grid.measureGaps();
  };
  for (const flip of [false, true]) {
    grid.reset();
    add(4, flip);
    const view = scene.faces, bytes = grid.data.slice();
    assert.equal(view.buffer, grid.data.buffer);
    assert.equal(view.length, 32);
    assert.equal(scene.faces, view);
    near(screen(), 1);
    assert.equal(mix.update(scene, ear, 0, true), true);
    assert.ok(total(mix) > 0);
    assert.deepEqual(grid.data, bytes);
    grid.reset();
    add(23, flip);
    assert.equal(scene.faces, view);
    near(screen(), 0);
    assert.equal(mix.update(scene, ear, 0, true), false);
    near(total(mix), 0);
  }
  grid.reset();
  assert.equal(scene.faces.length, 0);
  near(screen(), 0);
  for (const none of [scene, undefined]) {
    assert.equal(mix.update(none, ear, 0, false), false);
    near(acousticScreen(none, ear, source, 15.5, 9), 0);
    assert.ok(mix.taps.every((v) => !v.pan && !v.level));
    assert.equal(mix.cutoff, 0);
  }
});

test("壁の配列が上限まで埋まっても、最後の一面と空き領域の境界を守る", () => {
  const capacity = (tableWidth * tableRows - frontageGrid ** 2) / 2;
  const faces = new Float32Array(capacity * 8);
  const scene = { origin, faces }, mix = streetReturns();
  const source = { x: 12, z: 0 };
  for (let i = 0; i < capacity; i++) faces.set(right(30 + i % 64), i * 8);
  const probe = (expected) => {
    near(acousticScreen(scene, listener, source, 0.52, 1.72), +expected);
    assert.equal(mix.update(scene, listener, 0, true), expected);
    assert.equal(total(mix) > 0, expected);
  };
  probe(false);
  faces.set(right(4), faces.length - 8);
  probe(true);
  scene.faces = faces.subarray(0, faces.length - 8);
  probe(false);
});

test("遮蔽は地面、軒、視点と音源の高さを通る有限な経路で決まる", () => {
  const walls = field(right(4, 20, 40, 3, 6));
  const source = { x: 12012, z: -29896 };
  walls.origin = { x: 12000, y: 105, z: -29900 };
  // Independently interpolate the height one third along each segment.
  const ear = { x: 12000, y: 0, z: -29905 };
  for (let y = 102; y < 124; y += 0.125) {
    ear.y = y;
    for (const sourceY of [104.25, 108.5, 113, 119]) {
      const h = (2 * y + sourceY) / 3;
      const value = acousticScreen(walls, ear, source, sourceY, 0);
      assert.ok(value >= 0 && value <= 1);
      if (h <= 107.78 || h >= 114) near(value, 0);
      if (h >= 108.28 && h <= 112.75) near(value, 1);
      if (h > 112.75 && h < 114) {
        const t = (114 - h) / 1.25;
        near(value, 3 * t ** 2 - 2 * t ** 3);
      }
    }
  }
  const shadow = (...faces) =>
    acousticScreen(field(...faces), listener, { x: 10, z: 0 }, 0.52, 1.72);
  near(shadow(right(-1), right(11), right(3, 10, 2)), 0);
  near(shadow(right(0), right(10)), 0);
  near(shadow(right(5, 0.1)), 0.73);
  near(shadow(right(5, 0.1), right(5, 8, 8)), 1);
  near(shadow(right(5, 8, 16, 0, 9, -7)), 0);
  assert.ok(shadow(right(5, 8, 16, 0, 9, -1)) < 0.5);
});

test("橋の車と街路の車の選択、見上げた時の距離と左右を同じ音源高で計算する", () => {
  const bridge = { x: 1, y: 14, z: 0, id: 1, speed: 7 };
  const road = { x: 4, y: 0, z: 0, id: 2, speed: 9 };
  const nearCar = nearestPassing([bridge, road], listener, 0);
  assert.equal(nearCar.id, 2);
  near(nearCar.y, 0.52);
  near(nearCar.m, Math.hypot(4, 1.65 - 0.52));
  const above = nearestPassing([bridge], listener, 0, nearCar);
  assert.equal(above.id, 1);
  near(above.pan, 0.86 / Math.hypot(1, 14.52 - 1.65));
  assert.equal(nearestPassing([{ ...bridge, y: 60 }], listener, 0), undefined);
  near(spatial({ x: 4, y: 4.65, z: 0 }, listener, 0).m, 5);
});

test("斜めの壁と音源を一緒に回しても幅のある波の遮蔽は変わらない", () => {
  for (let i = 0; i < 96; i++) {
    const angle = i * Math.PI / 48;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const source = { x: 26 * cos, z: 26 * sin };
    // In the unrotated scene the wall runs from (9, 0.5) to
    // (14, -8). The centre and one outer ray hit, the other misses.
    const scene = field([
      9 * cos - 0.5 * sin, 9 * sin + 0.5 * cos,
      5 * cos + 8.5 * sin, 5 * sin - 8.5 * cos,
      0, 4, 257, 0,
    ]);
    near(acousticScreen(scene, listener, source, 0.35, 9), 0.73);
  }
});

test("反射の遅れを足・タイヤから壁と耳までの経路長と照合し、首を振っても変えない", () => {
  const mix = streetReturns();
  assert.equal(speedOfSound, 343);
  for (const walk of [false, true]) {
    const ear = { ...listener, y: walk ? 1.65 : 1.45 };
    const floor = walk ? 0.1 : 0.15;
    for (const distance of [1.25, 2.5, 3, 5.25, 8.5, 11, 13.75]) {
      const walls = field(right(distance));
      // Brute force the shortest path, independent of the mirror formula.
      let length = Infinity;
      for (let y = 0; y <= 1.7; y += 0.001)
        length = Math.min(length,
          Math.hypot(distance, y - floor) + Math.hypot(distance, y - ear.y));
      const delay = (length - (ear.y - floor)) / 343;
      let energy;
      for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 4]) {
        assert.equal(mix.update(walls, ear, angle, walk), true);
        near(centroid(mix), delay, 1e-8);
        if (energy) near(total(mix), energy);
        energy = total(mix);
        const active = mix.taps.filter((t) => t.level);
        assert.ok(active.length > 0 && active.length <= 2);
        for (const tap of active) near(tap.pan, Math.cos(angle) * 0.83);
      }
    }
  }
});

test("外壁の種類、反射点の端、手前の低い障害物を区別する", () => {
  const mix = streetReturns();
  const strength = (...faces) => {
    mix.update(field(...faces), listener, 0, true);
    return total(mix);
  };
  const hard = right(5, 8, 16, 0, 9, 3 * 262144);
  const gallery = right(5, 8, 16, 0, 9, 2097152);
  const hardLevel = strength(hard), bright = mix.cutoff;
  assert.ok(hardLevel > strength(gallery));
  assert.ok(bright > mix.cutoff && mix.cutoff > 0);
  assert.ok(strength(gallery) > strength(right(5, 8, 16, 0, 9, -1)));
  near(strength(right(5, 8, 16, 0, 9, -7)), 0);
  near(strength(right(5, 9, 6)), 0); // no projection onto a line extension
  near(strength(right(5, 8, 16, 2)), 0);
  near(strength(right(5, 8, 16, 0, 0.7)), 0);
  near(strength(right(15)), 0);
  // Short blockers cannot create their own return. A 1 m obstacle
  // catches the outgoing leg below the unobstructed ear-to-wall leg.
  const low = right(1, 0.2, 0.4, 0, 1);
  assert.ok(strength(hard, low) < strength(hard) * 0.5);
  near(strength(hard, right(1, 0.2, 0.4)), 0);
  near(strength(hard, right(6)), strength(hard));
});

test("移動中は固定した遅延に連続的に分配し、反対側と重なっても一方の壁に偏らない", () => {
  const mix = streetReturns(), ref = mix.taps.slice();
  const scene = field(right(0), [-1, -8, 0, 16, 0, 9, 257, 0]);
  let previous = 0;
  for (let n = 0; n <= 1300; n++) {
    const d = 1 + n / 100;
    scene.faces[0] = d;
    scene.faces[8] = -d;
    mix.update(scene, listener, n * 0.1, true);
    const energy = total(mix);
    if (n) assert.ok(energy <= previous + 1e-9);
    for (let k = 0; k < ref.length; k++) {
      assert.equal(mix.taps[k], ref[k]);
      near(mix.taps[k].pan, 0);
    }
    previous = energy;
  }
  near(previous, 0);
});
