import test from "node:test";
import assert from "node:assert/strict";
import {
  Scene,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  BufferGeometry,
  Float32BufferAttribute,
} from "three";
import { recut, streetGrid } from "../../drive/verge.ts";
import { registerShore, protectShore } from "../../drive/roads/foreshore.ts";
import { network } from "../../drive/roads/network.ts";
import { roadRelief } from "../../drive/roads/land-depth.ts";
function inlet() {
  const geo = new BufferGeometry();
  const position = [];
  for (let i = 0; i <= 80; i++)
    for (const side of [-1, 1])
      position.push(0.5 + i / 40, 0.12, 1 + side * 0.1);
  geo.setAttribute("position", new Float32BufferAttribute(position, 3));
  const deck = () => 0.12;
  Object.assign(geo.userData, {
    deck,
    tags: new Uint16Array(81),
    under: new Uint8Array(81),
  });
  const height = () => 0.12;
  const leg = {
    at: (t) => new Vector3(0.5 + t * 2, 0.12, 1),
    deck,
    t: 0.5,
    length: 138,
  };
  function load() {
    // Two natural banks of a channel span a 128-unit tile boundary.
    const coast = [];
    for (let x = -2; x < 6; x++) {
      coast.push(x, 1.31, 1, 0, x + 1, 1.94, -1, 0);
    }
    assert.ok(
      registerShore(geo, leg.length, new Map([["one", { coast }]]), height),
    );
    protectShore(deck, network([]), []);
    recut(deck);
  }
  const build = (left = 0) => streetGrid(left, 0, 0, 2, height, leg);
  return { deck, build, load };
}

test("停止中に海岸が届いても、最初からある区画と同じ岸を一度だけ作る", () => {
  const { deck, build, load } = inlet();
  const scene = new Scene(),
    layer = roadRelief(scene);
  const tile = new Mesh(
    new PlaneGeometry(128, 128),
    new MeshStandardMaterial({ transparent: true, depthWrite: false }),
  );
  tile.renderOrder = -3;
  scene.add(tile);
  layer.use(deck);
  const dispose = tile.geometry;
  tile.geometry = build();
  dispose.dispose();
  const old = tile.geometry;
  let released = 0;
  old.addEventListener("dispose", () => released++);
  load();
  const now = tile.geometry;
  const other = inlet();
  other.load();
  const fresh = other.build();
  assert.equal(now.attributes.position.count, fresh.attributes.position.count);
  assert.ok(now.attributes.position.count > old.attributes.position.count);
  assert.equal(released, 1);
  assert.deepEqual(
    now.attributes.position.array,
    fresh.attributes.position.array,
  );
  assert.deepEqual(now.index.array, fresh.index.array);
  recut(deck);
  assert.equal(tile.geometry, now);
  now.dispose();
  fresh.dispose();
  tile.material.dispose();
  layer.dispose();
});

test("海岸の辺を区画間で共有し、海側で追加した三角形が裏返らない", () => {
  const { load, build } = inlet();
  load();
  function edge(left) {
    const g = build(left),
      p = g.attributes.position;
    const col = left === 0 ? 0 : 128,
      vertices = [];
    for (let i = 0; i < p.count; i++)
      if (p.getX(i) === col) vertices.push([p.getZ(i), p.getY(i)]);
    const index = g.index.array;
    let area = 0;
    for (let k = 0; k < index.length; k += 3) {
      const a = index[k],
        b = index[k + 1],
        c = index[k + 2];
      const cross =
        (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) -
        (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
      assert.ok(cross > 0);
      area += cross;
    }
    assert.ok(Math.abs(area - 2 * 128 ** 2) < 1e-4);
    assert.ok(vertices.length > g.parameters.heightSegments + 1);
    g.dispose();
    return vertices.sort((a, b) => a[0] - b[0]);
  }
  assert.deepEqual(edge(-128), edge(0));
});
