import { gradeSlopes } from "../../drive/roads/bank-slope.ts";
import { network } from "../../drive/roads/network.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { inspectCourse, terrain } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { Vector3 } from "three";
const shape = [1, 0.49, 0.08, 0, 0, 0.08, 0.49, 1];
const runs = ({ scene, g, length }) => {
  const mesh = scene.getObjectByName("road-details"),
    { position: p, uv } = mesh.geometry.attributes;
  const rows = [];
  const a = g.attributes.position;
  const n = a.count / 2 - 1;
  const point = (i) =>
    new Vector3().fromBufferAttribute(p, i).addScaledVector(mesh.position, 69);
  for (let j = 0; j + 8 <= p.count; j++) {
    if (
      !shape.every(
        (q, k) => uv.getY(j + k) === 0.5 && Math.abs(uv.getX(j + k) - q) < 1e-5,
      )
    )
      continue;
    const row = shape.map((_, k) => point(j + k));
    const centre = row[3].clone().lerp(row[4], 0.5);
    let best = Infinity,
      m;
    for (let k = 0; k <= n; k++) {
      const x = (a.getX(2 * k) + a.getX(2 * k + 1)) * 34.5,
        z = (a.getZ(2 * k) + a.getZ(2 * k + 1)) * 34.5;
      const d = Math.hypot(x - centre.x, z - centre.z);
      if (d < best) {
        best = d;
        m = (length * k) / n;
      }
    }
    if (best < 0.035 && m > 1198 && m < 1227) rows.push({ m, row });
    j += 7;
  }
  return rows;
};
const flat = (v) => v.clone().setY(0);
const angle = (a, b, c) =>
  (flat(a)
    .sub(flat(b))
    .angleTo(flat(b).sub(flat(c))) *
    180) /
  Math.PI;
const grade = (a, b) =>
  (Math.atan2(Math.abs(a.y - b.y), flat(a).distanceTo(flat(b))) * 180) /
  Math.PI;
for (const sharedHeight of [false, true])
  test(
    "慶留間島の折返しで法線を交差させず、外側の法面と上端の折れを緩める " +
      (sharedHeight ? "共有" : "通常"),
    async () => {
      const c = shoreRoutes().find((q) => q.id === "shore-tokashiki-walk");
      await inspectCourse(
        { ...c, metres: 1218 },
        (ctx) => {
          const data = runs(ctx);
          assert.ok(data.length > 15);
          const rows = data.map((q) => q.row);
          let steep = 0,
            turn = 0,
            face = 0,
            inside = 0;
          for (let i = 1; i < rows.length - 1; i++) {
            const a = rows[i - 1],
              b = rows[i],
              c = rows[i + 1];
            steep = Math.max(steep, grade(b[5], b[7]));
            turn = Math.max(turn, angle(a[5], b[5], c[5]));
            inside = Math.max(inside, angle(a[0], b[0], c[0]));
            // Two projected triangles per strip must advance in the same direction.
            for (const j of [0, 1, 5, 6]) {
              const area = (p, q, r) => {
                const n = q.clone().sub(p).cross(r.clone().sub(p));
                if (j >= 5)
                  face = Math.max(
                    face,
                    (Math.atan2(Math.hypot(n.x, n.z), Math.abs(n.y)) * 180) /
                      Math.PI,
                  );
                return n.y;
              };
              assert.ok(
                area(a[j], b[j], a[j + 1]) * area(a[j + 1], b[j], b[j + 1]) > 0,
              );
            }
          }
          assert.ok(
            steep < 62 && face < 58 && turn < 23 && inside < 76,
            JSON.stringify({ steep, face, turn, inside }),
          );
        },
        sharedHeight ? { sharedHeight: true } : { height: terrain(c.area) },
      );
    },
  );

test("法面を広げる余地がない側は元の形状を保ち、斜面の途中で切り返さない", () => {
  const n = 41;
  const samples = Array.from({ length: n }, (_, i) => ({
    index: i,
    m: i * 1.5,
    x: (i * 1.5) / 69,
    z: 0,
    nx: 0,
    nz: -1,
    width: 3,
    vergeL: 0.38,
    vergeR: 0.38,
  }));
  const barrier = [3, 28 / 69, -11 / 69, 32 / 69, -11 / 69, 0];
  function expand(block = "", depth = 8) {
    const land = {
      graph: network(block === "road" ? [barrier] : []),
      paths: block === "path" ? network([barrier]) : undefined,
      walls: block === "wall" ? [barrier.slice(1, 5)] : [],
      sea: (x, z) => (block === "water" && z * 69 < -11 ? -1 : -50),
    };
    const height = (x, z) =>
      block === "low" && z * 69 < -11 ? 1 / 69 : 10 / 69;
    return gradeSlopes(
      land,
      samples,
      new Float32Array(n).fill(depth),
      [[0, n - 1]],
      height,
      () => 10 + depth,
    );
  }
  const free = expand();
  assert.equal(free.size, n - 2);
  assert.ok(free.get(20).left.run > 10);
  assert.equal(expand("", 5).size, 0);
  for (const obstacle of ["road", "path", "wall", "water", "low"]) {
    const limited = expand(obstacle);
    for (const [k, p] of free) {
      const e = limited.get(k);
      assert.deepEqual(e.right, p.right, obstacle);
      assert.equal(e.left?.run ?? 3.8, 3.8, obstacle);
    }
  }
});
