import assert from "node:assert/strict";
import { test } from "node:test";
import { cornerShoulder } from "../../drive/roads/round-turns.ts";
import { courses } from "../../scripts/roads/courses.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { inspectCourse, ribbonFilter } from "../../scripts/roads/geometry.mjs";

test("角で接続道路の方位を使っても既存の歩行位置や0.25mの補正を守る", () => {
  const angle = (deg) => (deg * Math.PI) / 180;
  const station = (deg) => ({
    link: { kind: 5, dx: Math.cos(angle(deg)), dz: Math.sin(angle(deg)) },
    bits: 0,
    left: 0,
    right: 1,
    width: 5.4,
    sideL: 2,
    paveL: 2,
    vergeL: 1.82,
    dx: 1,
    dz: 0,
    nx: -Math.sin(angle(25)),
    nz: -Math.cos(angle(25)),
  });
  for (const [bearing, patch, expected] of [
    [19, {}, 0.5],
    [19, { walkL: 3.56 }, 0.25],
    [19, { vergeL: 1.55 }, 0.25],
    [0, {}, 0.25],
    [65, {}, 0.25],
  ]) {
    const s = Object.assign(station(bearing), patch);
    assert.equal(cornerShoulder([s], 0, 0, 0), true);
    assert.equal(s.shoulderL, expected);
  }
});

test("久米島の曲がり角で車両の前後2mを結ぶ向きのタイヤ外端を歩道に乗せない", async () => {
  const c = courses.find((v) => v.id === "kume");
  await inspectCourse({ ...c, metres: 60 }, ({ g, at, t, length, scene }) => {
    const origin = at(t),
      lane = surfaceAt(g, origin.x, origin.z, 0, 0, 20);
    const visible = ribbonFilter(g);
    const { offsetM: o } = g.attributes;
    const mesh = scene.getObjectByName("road-details"),
      uv = mesh.geometry.attributes.uv;
    const kerb = surfaceAt(
      mesh.geometry,
      origin.x,
      origin.z,
      mesh.position.x,
      mesh.position.z,
      20,
      69 * mesh.scale.x,
    );
    const cap = (a, b, c, i, j, k) => {
      const y = uv.getY(a) * i + uv.getY(b) * j + uv.getY(c) * k;
      return y > 0.98 && y < 7.5;
    };
    for (let j = 55 * 20; j <= 66 * 20; j++) {
      const f = j / 20 / length,
        u = f * (o.count / 2 - 1);
      const offset =
        (1 - (u % 1)) * o.getX(Math.floor(u) * 2) +
        (u % 1) * o.getX(Math.ceil(u) * 2);
      const p = at(f).sub(origin).multiplyScalar(69);
      const d = at(f + 2 / length)
        .sub(at(f - 2 / length))
        .normalize();
      for (const fore of [-1.34, 1.34])
        for (const side of [0.79, 0.91]) {
          const X = p.x + d.x * fore + d.z * (offset + side),
            Z = p.z + d.z * fore - d.x * (offset + side);
          const road = lane(X, Z, visible),
            top = kerb(X, Z, cap);
          assert.ok(Number.isFinite(road));
          assert.ok(top == null || top - road < 0.064, j / 20 + " m");
        }
    }
    assert.ok(g.userData.raisedM > 10);
  });
});
