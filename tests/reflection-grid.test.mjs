import test from "node:test";
import assert from "node:assert/strict";
import { galleryType, facadeId } from "../drive/gallery-plan.ts";
import { elevation } from "../drive/elevations.ts";
import {
  wallGrid,
  frontageGrid as size,
  frontageCell as pitch,
  listDepth,
} from "../drive/reflection-grid.ts";

const base = size * size;
const shell = (ring, patch = {}) => ({
  ring: ring.map(([x, y]) => ({ x, y })),
  floor: 11.25,
  height: 13.2,
  rise: 1,
  sign: 1,
  style: { family: 3, edge: 2, industrial: false, entrance: 2 },
  seed: 49123,
  ...patch,
});
function list(data, x, z) {
  const col = Math.floor(x / pitch + size / 2),
    row = Math.floor(z / pitch + size / 2);
  assert.ok(Math.min(col, row) >= 0 && Math.max(col, row) < size);
  let slot = (row * size + col) * 4;
  const refs = [];
  for (let i = 0; i < listDepth * 4; i++) {
    const id = data[slot++];
    if (!id) break;
    if (id < 0) {
      slot = -id * 4;
      continue;
    }
    assert.ok(id >= base && id * 4 + 7 < data.length);
    refs.push(id);
    if (slot % 4 === 0) break;
  }
  return refs;
}

test("反射面は元の外壁方向、軒高、階層と窓割りを共有し、原点移動で模様をずらさない", () => {
  const grid = wallGrid();
  assert.equal(grid.data.byteLength, 256 * 1024);
  for (const [tx, tz, level] of [
    [0, 0, 0],
    [17.71, 32.65, 16],
    [-0.1, -2.4, -9],
  ]) {
    const ring = [
      [-8, 4],
      [2, -6],
      [26, -3],
      [26, 13],
      [-8, 13],
    ].map(([x, z]) => [x - tx, z - tz]);
    const house = shell(ring);
    grid.reset();
    grid.add(house, level);
    assert.equal(grid.stats().dropped, 0);
    assert.equal(grid.stats().walls, ring.length);
    for (let i = 0; i < ring.length; i++) {
      const [x, z] = ring[i],
        [u, v] = ring[(i + 1) % ring.length];
      const id = base + i * 2;
      const [a, b, dx, dz, floor, h, scale, panel] = grid.data.subarray(
        id * 4,
        id * 4 + 8,
      );
      const layout = elevation(
        house.style,
        house.seed,
        i,
        Math.hypot(u - x, v - z),
        house.height,
      );
      const gallery = galleryType(
        house.style,
        layout,
        house.seed,
        i,
        3,
        Math.hypot(u - x, v - z),
        12.2,
      );
      assert.equal(panel, facadeId(layout, gallery));
      assert.equal(panel >= 2097152, i === 3 || i === 2);
      assert.equal(scale, layout.stories * 256 + layout.span);
      assert.ok(
        Math.abs(floor + level - house.floor) < 1e-5 &&
          Math.abs(h - 12.2) < 1e-5,
      );
      for (let k = 0; k <= 100; k++) {
        const s = k / 100;
        const px = x + s * (u - x),
          pz = z + s * (v - z);
        assert.ok(list(grid.data, px, pz).includes(id));
        assert.ok(Math.hypot(a + s * dx - px, b + s * dz - pz) < 1e-5);
      }
    }
  }
});

test("格子境界、逆回り、鋭角、範囲を横切る長い線を含み、画角外の別区画を混ぜない", () => {
  const grid = wallGrid();
  grid.add(
    shell(
      [
        [-120, 0],
        [120, 0],
        [120, -110],
        [-120, -110],
      ],
      { sign: -1, kind: 2 },
    ),
    0,
  );
  grid.add(
    shell(
      [
        [0, 180],
        [0, -220],
        [0.001, -220],
      ],
      { sign: 1 },
    ),
    0,
  );
  for (let i = -100; i <= 100; i++) {
    for (const d of [-0.000001, 0.000001]) {
      assert.ok(list(grid.data, i, d).includes(base));
      assert.ok(list(grid.data, d, i).includes(base + 2));
    }
  }
  assert.ok(grid.data[base * 4 + 6] < 0);
  assert.equal(grid.data[base * 4 + 7], -2);
  assert.deepEqual(list(grid.data, -9, -78), []);
  assert.equal(grid.stats().dropped, 0);
});

test("同じ格子の複数の棟を順序に依存せず保持し、容量を超えても他の壁を壊さない", () => {
  const grid = wallGrid();
  for (let i = 0; i < 3; i++) {
    const t = i * 0.8 + 0.1;
    grid.add(
      shell([
        [t, 0.1],
        [t + 0.4, 0.1],
        [t + 0.4, 0.6],
        [t, 0.6],
      ]),
      0,
    );
  }
  const ids = list(grid.data, 0.1, 0.2);
  assert.deepEqual(
    ids,
    Array.from({ length: 12 }, (_, i) => base + 2 * i),
  );
  assert.equal(grid.stats().dropped, 0);
  assert.ok(grid.stats().overflow > 0);
  const old = grid.data.slice(4 * base, 4 * base + 12 * 8);
  for (let i = 0; i < 2000; i++)
    grid.add(
      shell([
        [0.3, 0.2],
        [0.81, 0.2],
        [0.82, 0.63],
        [0.1, 0.65],
      ]),
      0,
    );
  assert.ok(grid.stats().dropped > 0);
  assert.deepEqual(grid.data.slice(4 * base, 4 * base + 12 * 8), old);
  assert.deepEqual(list(grid.data, 0.1, 0.2).slice(0, 12), ids);
  grid.reset();
  assert.deepEqual(list(grid.data, 0.1, 0.2), []);
  assert.deepEqual(grid.stats(), { walls: 0, dropped: 0, overflow: 0 });
});

test("周囲の空域を飛ばしても原点の内外と地形高の差を含むすべての壁が残る", () => {
  const grid = wallGrid();
  assert.ok(grid.low[0] > grid.high[0]);
  grid.add(
    shell([
      [-105, -1],
      [2, 4],
      [3, 8],
    ]),
    11,
  );
  grid.add(
    shell(
      [
        [87, 12],
        [114, 101],
        [88, 130],
      ],
      { floor: 20, height: 12, rise: 0 },
    ),
    11,
  );
  assert.equal(grid.low[0], (-size * pitch) / 2);
  assert.ok(grid.low[1] < 0.03 && grid.high[1] > 21);
  assert.ok(
    grid.low[2] < -1 &&
      grid.high[0] === (size * pitch) / 2 &&
      grid.high[2] === (size * pitch) / 2,
  );
  grid.reset();
  grid.add(
    shell([
      [230, 0],
      [333, 123],
      [254, 20],
    ]),
    5,
  );
  assert.ok(grid.low[1] > grid.high[1]);
  assert.equal(grid.stats().walls, 0);
  grid.add(
    shell(
      [
        [12, -5],
        [21, -2],
        [17, -1],
      ],
      { floor: -2, height: 3, rise: 0 },
    ),
    6,
  );
  assert.ok(grid.low[0] > 11 && grid.high[2] < 0);
  assert.ok(grid.low[1] < -8.22 && grid.high[1] > -5 && grid.high[1] < -4.95);
});

test("空き区画のスキップ範囲と全ての壁との距離を全4096区画で突合する", () => {
  const g = wallGrid();
  for (const ring of [
    [
      [-101, -99],
      [-101, -96],
      [-100, -96],
    ],
    [
      [19, -69],
      [56, -26],
      [71, -82],
    ],
    [
      [0, -120],
      [0, 106],
      [-17, 123],
    ],
    [
      [-67, 45],
      [-14, 40],
      [-44, 0],
    ],
  ])
    g.add(shell(ring), 3);
  const occupied = [];
  for (let i = 0; i < base; i++)
    if (g.data[i * 4] > 0) occupied.push([i % size, Math.floor(i / size)]);
  const pre = g.data.slice();
  g.measureGaps();
  const packed = g.data.slice();
  g.measureGaps();
  assert.deepEqual(g.data, packed);
  let wide = 0;
  for (let i = 0; i < base; i++) {
    if (pre[4 * i]) {
      assert.deepEqual(
        g.data.slice(4 * i, 4 * i + 4),
        pre.slice(4 * i, 4 * i + 4),
      );
      continue;
    }
    const x = i % size,
      z = Math.floor(i / size);
    let d = Infinity;
    for (const [u, v] of occupied)
      d = Math.min(d, Math.max(Math.abs(x - u), Math.abs(z - v)));
    assert.equal(g.data[i * 4], 1 - d);
    if (d >= 4) wide++;
  }
  assert.ok(wide > 900);
  g.reset();
  g.measureGaps();
  assert.ok(g.data.subarray(0, 4 * base).every((x) => x === 0));
});
