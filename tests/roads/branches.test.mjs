import { test } from "node:test";
import assert from "node:assert/strict";
import { runModel, segment, centre } from "../../scripts/roads/model.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { trace } from "../../scripts/roads/surface-check.mjs";
import { supportRoutes } from "../../scripts/roads/support-routes.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
import { fittedPair } from "../../drive/roads/roadbed.ts";
import { barrierRoutes } from "../../scripts/roads/barrier-routes.mjs";
test("来間大橋の取り付けに重なる一般道の終端が橋台の高さから地面に落ちない", async () => {
  const c = courses.find((c) => c.id === "kurima");
  const r = await inspectCourse({ ...c, metres: 192 }, (o) => trace(o, 15));
  assert.ok(r.branch > 200);
  assert.ok(r.under > -0.115, r.under + " m");
  assert.ok(r.over < 0.02);
});
test("坂の屈曲部で車幅の両端も含めて枝道の三角形が運転位置を横切らない", async () => {
  const c = supportRoutes().find((c) => c.id === "post-gate-car-rev");
  const r = await inspectCourse({ ...c, metres: 335 }, trace);
  assert.ok(r.branch > 2900);
  assert.equal(r.extra, 0);
  assert.ok(r.over < 0.02, "over " + r.over);
  assert.ok(r.under > -0.1, "under " + r.under);
});
test("近くの橋と別層の横断路を高所の道路へ引き上げない", async () => {
  for (const [bits, layer] of [
    [BRIDGE, 0],
    [0, 1],
    [0, -1],
  ]) {
    await runModel({
      rows: [segment(5, -45, 0, 45, 0), segment(5, 0, -20, 0, 20, bits)],
      details: [[[1, 0, 0, 0, 0, 0, 0, layer]], [], [], []],
      inspect: ({ scene }) => {
        const surface = scene.children.find(
          (a) => a.geometry?.attributes?.carriage,
        );
        const p = surface.geometry.attributes.position;
        let count = 0;
        for (let i = 0; i < p.count; i++) {
          const x = (p.getX(i) - centre) * 69,
            z = (p.getZ(i) - centre) * 69;
          if (Math.abs(z) > 1 || Math.abs(x) > 4.5) continue;
          count++;
          assert.ok(
            Math.abs(p.getY(i) - 0.00095) < 0.00001,
            "layer " + layer + " " + p.getY(i),
          );
        }
        assert.ok(count >= 2);
      },
    });
  }
});

test("向きを変えた辺戸と西原の歩行位置の両端でも路面の高さを合わせる", async () => {
  for (const c of [
    ...barrierRoutes().filter((c) => c.id.startsWith("rail-narrow-walk")),
    ...supportRoutes().filter((c) => c.id === "post-gate-walk"),
  ]) {
    const r = await inspectCourse(c, trace);
    assert.ok(r.branch > 200);
    assert.equal(r.near, 0, c.id + " " + r.over);
    assert.equal(r.extra, 0);
    assert.equal(r.low, 0);
    assert.ok(r.added < 1800);
  }
});

function pairModel(height) {
  const B = { vertices: [], strips: [], paint: [], crosses: [], idx: [] };
  for (let x = 0; x <= 12; x += 6)
    for (const z of [0, 6]) {
      B.vertices.push(x / 69, height(x, z) / 69, z / 69);
      B.strips.push(z - 3, x, 3, -0.75);
      B.paint.push(x, 1, 2, 3);
      B.crosses.push(x, 4, 5, 6);
    }
  const project = (x, z) => ({ y: height(x * 69, z * 69) / 69, gap: -0.75 });
  for (const i of [0, 2]) fittedPair({}, i, i + 2, project, B);
  return B;
}

test("枝道の中間点は一度だけ分け、両側で同じ継ぎ目・頂点順・白帯を保つ", () => {
  // Two successive 6 x 6 m cells. Deliberately change the flat paint
  // attribute at their common boundary.
  const flat = pairModel((x, z) => 0.03 * x + 0.05 * z);
  assert.deepEqual(flat.idx, [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]);
  for (const surface of [
    (x, z) => 0.23 * Math.cos((z * Math.PI) / 3),
    (x, z) => 0.1 * Math.sin(z * 1.35) + 0.021 * x * z,
    (x, z) => 0.1 * Math.abs(x + z * 0.32 - 6),
  ]) {
    const { idx, vertices, paint, crosses, strips } = pairModel(surface);
    assert.ok(idx.length > 12);
    const X = (i) => vertices[i * 3] * 69,
      Z = (i) => vertices[i * 3 + 2] * 69;
    let covered = 0;
    const edges = new Map();
    const key = (i) => [X(i), Z(i)].map((v) => v.toFixed(7)).join(",");
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = idx.slice(i, i + 3);
      const area =
        ((Z(b) - Z(a)) * (X(c) - X(a)) - (Z(c) - Z(a)) * (X(b) - X(a))) / 2;
      assert.ok(area > 0);
      covered += area;
      const end = (X(a) + X(b) + X(c)) / 3 < 6 ? 6 : 12;
      assert.equal(paint[4 * c], end);
      assert.equal(crosses[4 * c], end);
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        assert.ok(Math.abs(strips[4 * u] - Z(u) + 3) < 1e-8);
        assert.ok(Math.abs(strips[4 * u + 1] - X(u)) < 1e-8);
        assert.ok(
          Math.abs(vertices[3 * u + 1] * 69 - surface(X(u), Z(u))) < 1e-8,
        );
        const k = [key(u), key(v)].sort().join("/");
        edges.set(k, (edges.get(k) ?? 0) + 1);
      }
    }
    assert.ok(Math.abs(covered - 72) < 1e-5);
    for (const [k, n] of edges) {
      const [[x, z], [r, s]] = k
        .split("/")
        .map((v) => v.split(",").map(Number));
      const outer =
        (x === r && (x === 0 || x === 12)) || (z === s && (z === 0 || z === 6));
      assert.equal(n, outer ? 1 : 2, k);
    }
  }
});
