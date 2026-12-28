import test from "node:test";
import assert from "node:assert/strict";
import { DoubleSide, Raycaster, Vector3 } from "three";
import { runModel, segment, testPath } from "../../scripts/roads/model.mjs";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import {
  NO_WALK,
  SIDEWALK,
  UNPAVED,
  roadSpan,
} from "../../drive/street-profile.ts";

function level({ at, g, scene, length }, m, offset, name = "road-pavement") {
  const mesh = scene.getObjectByName(name);
  if (!mesh?.visible) return 0;
  mesh.material.side = DoubleSide;
  mesh.updateMatrixWorld(true);
  const t = m / length,
    p = at(t);
  const d = at(t + 0.002)
    .sub(at(t - 0.002))
    .normalize();
  p.x += (d.z * offset) / 69;
  p.z -= (d.x * offset) / 69;
  p.y = g.userData.deck(t) + 0.6 / 69;
  const ray = new Raycaster(p, new Vector3(0, -1, 0));
  const hit = ray.intersectObject(mesh, false)[0];
  return hit?.distance ? 0.6 - 69 * hit.distance : 0;
}
const line = (bits = SIDEWALK, k = 6) => [
  segment(k, -45, 0, 0, 0, 64 | bits),
  segment(k, 0, 0, 45, 0, 64 | bits),
];
test("歩道の天端・誘導の基準・リソースの解放", async () => {
  await runModel({
    withRibbon: true,
    walking: true,
    rows: line(),
    height: (x) => 0.31 + 0.022 * (x - 64),
    inspect: ({ g, scene, roads, ...r }) => {
      const road = scene.children.find((e) => e.geometry === g);
      const walk = scene.getObjectByName("road-pavement");
      assert.ok(walk?.visible, "missing top");
      assert.equal(walk.material, road.material);
      const top = walk.geometry;
      for (const [name, a] of Object.entries(g.attributes)) {
        assert.equal(a.itemSize, top.attributes[name].itemSize);
        assert.equal(a.normalized, top.attributes[name].normalized);
      }
      const { position, uv } = top.attributes;
      for (let i = 0; i < position.count; i++) {
        const t = uv.getY(i) / 90;
        const z = (64 - position.getZ(i)) * 69;
        assert.ok(Math.abs(z - (uv.getX(i) - 0.5) * roadSpan) < 0.001);
        assert.ok(Math.abs(position.getX(i) - testPath(t).x) < 0.0001);
        assert.ok((position.getY(i) - g.userData.deck(t)) * 69 < 0.139);
      }
      const probe = { ...r, g, scene };
      for (const sign of [-1, 1]) {
        assert.ok(Math.abs(level(probe, 45, sign * 3.8) - 0.05) < 0.002);
        assert.ok(
          Math.abs(level(probe, 45, sign * 3.07, "road-details") - 0.15) <
            0.002,
        );
      }
      assert.equal(level(probe, 45, 2.98), 0);
      let freed = 0;
      top.addEventListener("dispose", () => freed++);
      roads.dispose();
      roads.dispose();
      assert.equal(freed, 1);
      assert.ok(!scene.getObjectByName("road-pavement"));
    },
  });
});
test("推定のみの余白・歩道なし・未舗装路・トンネルに縁石を作らない", async () => {
  for (const [bits, k] of [
    [0, 6],
    [NO_WALK, 6],
    [UNPAVED, 6],
    [SIDEWALK, 16],
  ]) {
    await runModel({
      withRibbon: true,
      rows: line(bits, k),
      inspect: ({ scene }) =>
        assert.ok(!scene.getObjectByName("road-pavement")?.visible),
    });
  }
});
test("片側の枝道で開口側だけを切り下げる", async () => {
  await runModel({
    withRibbon: true,
    rows: [...line(), segment(5, 0, 0, 0, -35)],
    inspect: (r) => {
      assert.ok(Math.abs(level(r, 45, -3.7) - 0.05) < 0.002);
      assert.equal(level(r, 45, 3.7), 0);
      assert.ok(Math.abs(level(r, 63, 3.7) - 0.05) < 0.002);
    },
  });
});
test("横断帯の高さを両側で下げる", async () => {
  await runModel({
    withRibbon: true,
    rows: [...line(), segment(-2, 0, 0)],
    details: [[], [[2, 2]], [], []],
    inspect: (r) => {
      for (const side of [-1, 1]) {
        assert.ok(Math.abs(level(r, 45, side * 3.7) - 0.02) < 0.002);
        assert.ok(
          Math.abs(level(r, 45, side * 3.07, "road-details") - 0.02) < 0.002,
        );
        assert.ok(Math.abs(level(r, 58, side * 3.7) - 0.05) < 0.002);
      }
    },
  });
});
test("古宇利の往復で地覆までの歩道が路肩に乗らない", async () => {
  for (const id of ["bridge-kouri-walk", "bridge-kouri-walk-rev"]) {
    const c = bridgeRoutes().find((c) => c.id === id);
    await inspectCourse(
      c,
      (r) => {
        const m = r.length * r.t;
        const sign = c.reverse ? 1 : -1;
        assert.equal(level(r, m, sign * 3.37), 0);
        assert.ok(level(r, m, sign * 5) > 0.08);
        assert.equal(level(r, m, -sign * 4), 0);
      },
      { withRibbon: true },
    );
  }
});

test("起点が道の途中のとき実際に続く側だけ足元を描き足す", async () => {
  const c = {
    ...(await import("../../scripts/roads/courses.mjs")).courses.find(
      (c) => c.id === "itoman",
    ),
  };
  await inspectCourse(
    c,
    ({ at, g, scene, length }) => {
      const mesh = scene.getObjectByName("road-pavement");
      const { uv, paving } = mesh.geometry.attributes;
      assert.equal(g.attributes.uv.getY(0), 0);
      assert.ok(
        Math.abs(g.attributes.uv.getY(g.attributes.uv.count - 1) - length) <
          0.005,
      );
      let seen = 0;
      for (let i = 0; i < uv.count; i++)
        if (uv.getY(i) < 0) {
          assert.ok(paving.getW(i) >= 64, "do not extend guidance");
          assert.ok(uv.getY(i) > -16);
          seen++;
        }
      assert.ok(seen >= 8, "missing pavement behind start");
    },
    { withRibbon: true },
  );
});
test("歩道の立ち上がりは実際の歩道面上でのみ取得できる", async () => {
  await runModel({
    withRibbon: true,
    rows: [...line(), segment(5, 0, 0, 0, -35)],
    inspect: ({ g, roads, length }) => {
      const lift = g.userData.footLift;
      assert.equal(typeof lift, "function");
      assert.ok(Math.abs(lift(29, 3.74) - 0.05) < 0.002);
      assert.equal(lift(29, -1.5), 0);
      assert.equal(lift(29, 3.04), 0);
      assert.ok(Math.abs(lift(0, 3.7) - 0.05) < 0.002);
      assert.ok(Math.abs(lift(length, -3.7) - 0.05) < 0.002);
      assert.equal(lift(45, 3.74), 0);
      assert.equal(lift(45, -7.3), 0);
      assert.equal(lift(-99, 3.7), 0);
      assert.equal(lift(length + 1, 3.7), 0);
      roads.dispose();
      assert.equal(g.userData.footLift, undefined);
    },
  });
});

test("直線の縁石では1.5mごとの両側の分割を残さないが、舗装面標本は維持", async () => {
  await runModel({
    withRibbon: true,
    rows: line(),
    inspect: ({ scene }) => {
      const details = scene.getObjectByName("road-details");
      const walk = scene.getObjectByName("road-pavement");
      assert.ok(details.geometry.index.count / 3 < 400);
      assert.equal(walk.geometry.index.count / 3, 240);
    },
  });
});

test("橋と陸で外側線が横に飛ばず、路肩が広がる間も縁石と交わらない", async () => {
  const c = (await import("../../scripts/roads/courses.mjs")).courses.find(
    (c) => c.id === "kurima",
  );
  await inspectCourse(c, ({ g, length }) => {
    const { roadWidth, paving, streetInfo, uv } = g.attributes;
    let rows = 0;
    for (const get of ["getX", "getY"]) {
      let prev;
      for (let i = 0; i < uv.count; i += 2) {
        const m = uv.getY(i);
        if (m < 184 || m > 208) continue;
        const edge = roadWidth.getX(i) / 2;
        const span = Math.floor(paving.getZ(i) / 4) / 9;
        const shoulder = Math.floor(paving[get](i) / 8) * 0.25;
        const line = edge - 0.34 * (1 - span);
        assert.equal(streetInfo.getX(i), 2);
        assert.ok(
          edge + shoulder - line > 0.18,
          "outside line must clear the kerb",
        );
        if (prev !== undefined)
          assert.ok(Math.abs(line - prev) < 0.08, `${m} m: ${prev} -> ${line}`);
        if (m > 201) assert.equal(line, 2.5);
        if (m < 188) assert.equal(line, 2.66);
        rows++;
        prev = line;
      }
    }
    assert.ok(rows >= 30 && length > 1000);
  });
});
