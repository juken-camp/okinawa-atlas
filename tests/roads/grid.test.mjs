import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { recut, streetGrid, setApproaches } from "../../drive/verge.ts";
import { focusTerrain } from "../../drive/roads/visibility.ts";

const relief = (x, z) =>
  0.17 +
  0.14 * Math.sin(x * 0.26 + z * 0.14) +
  0.002 * Math.cos(x * 21 - z * 5);
function sample(cx, cz, origin = 0) {
  const at = (t) =>
    new Vector3(
      origin + cx + 0.28 * Math.sin(t * 4),
      0,
      origin + cz + t * 1.5 - 0.75,
    );
  let offset = 0;
  const deck = (t) => 0.12 + 0.008 * t + offset;
  const grid = streetGrid(origin, origin, cx + origin, cz + origin, relief, {
    deck,
    at,
    length: 102,
    t: 0.5,
  });
  const change = (h) => {
    offset = h;
    recut(deck);
  };
  return { grid, deck, change, at };
}
function matchesReference(grid) {
  const { position: p, normal: n, uv } = grid.attributes;
  const { widthSegments: w, heightSegments: h } = grid.parameters;
  assert.equal(w * h * 6, grid.index.count);
  assert.equal((w + 1) * (h + 1), p.count);
  assert.equal(uv.count, p.count);
  const control = grid.clone();
  control.computeVertexNormals();
  const ref = control.attributes.normal;
  let delta = 0;
  for (let i = 0; i < n.array.length; i++)
    delta = Math.max(delta, Math.abs(n.array[i] - ref.array[i]));
  assert.ok(delta < 0.000003, "normal error " + delta);
  for (let i = 0; i < p.count; i += 23) {
    assert.ok(Math.abs(uv.getX(i) - p.getX(i) / 128) < 1e-6);
    assert.ok(Math.abs(uv.getY(i) + p.getZ(i) / 128 - 1) < 1e-6);
  }
  control.dispose();
}
test("同じ位置へ地形が届いても、形の変わらない標高配列は再送しない", () => {
  const { grid, deck, change, at } = sample(64, 62);
  const { position, normal } = grid.attributes;
  const versions = () => [position.version, normal.version];
  // Prime the initial 2 m cut with the live (1.5 m) deck samples.
  recut(deck);
  const first = versions();
  recut(deck);
  assert.deepEqual(versions(), first);
  change(-0.11);
  assert.ok(position.version > first[0] && normal.version > first[1]);
  const second = versions();
  focusTerrain(deck, at(0.8));
  recut(deck);
  assert.deepEqual(versions(), second);
  const q = at(0.5);
  const line = [q.x + 0.11, q.z, 0.0001, 0, q.x + 0.49, q.z, 0.001, 5];
  setApproaches(deck, [line]);
  assert.ok(position.version > second[0] && normal.version > second[1]);
  const third = versions();
  recut(deck);
  assert.deepEqual(versions(), third);
  setApproaches(deck, []);
  assert.ok(position.version > third[0] && normal.version > third[1]);
  matchesReference(grid);
  const last = versions();
  grid.dispose();
  change(-0.05);
  assert.deepEqual(versions(), last);
});
for (const [x, z, origin] of [
  [64, 64, 0],
  [0, 4, -128],
  [132, 126, 256],
  [-10, -6, -512],
  [118, 120, 0],
]) {
  test("地形の粗密境界で法線とUVを維持 " + x + "/" + z, () => {
    const { grid, deck, change, at } = sample(x, z, origin);
    matchesReference(grid);
    focusTerrain(deck, at(0.06));
    change(-0.075);
    matchesReference(grid);
    grid.dispose();
  });
}

test("停止中の再計算で海岸の保護範囲を再利用し、壁が届いたら置き換える", async () => {
  const { registerShore, protectShore, shoreTrim } = await import(
    "../../drive/roads/foreshore.ts"
  );
  const { BufferGeometry, Float32BufferAttribute } = await import("three");
  const deck = () => 0.2;
  const road = new BufferGeometry();
  road.userData.deck = deck;
  road.setAttribute(
    "position",
    new Float32BufferAttribute(
      [0.4, 0.2, -0.4, 0.4, 0.2, -0.3, 0.5, 0.2, -0.4, 0.5, 0.2, -0.3],
      3,
    ),
  );
  registerShore(road, 6, new Map([["bank", { coast: [0, 0, 1, 0] }]]));
  const trim = shoreTrim(deck, [0.45], [0.1], 0, 0);
  let calls = 0;
  const graph = {
    nearLane() {
      calls++;
      return false;
    },
  };
  const sample = () => {
    const p = new Float32BufferAttribute([0.45, 0.25, 0.1], 3);
    trim(p, []);
    return p.getY(0);
  };
  protectShore(deck, graph, []);
  assert.equal(sample(), 0);
  assert.equal(calls, 1);
  assert.equal(sample(), 0);
  assert.equal(calls, 1);
  protectShore(deck, graph, [[0.44, 0.1, 0.48, 0.1]]);
  assert.equal(sample(), 0.25);
  protectShore(deck, graph, []);
  assert.equal(sample(), 0);
  assert.equal(calls, 2);
});
