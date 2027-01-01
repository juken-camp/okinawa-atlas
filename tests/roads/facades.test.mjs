import assert from "node:assert/strict";
import { test } from "node:test";
import { Object3D } from "three";
import {
  runModel,
  segment,
  testPath,
  centre,
} from "../../scripts/roads/model.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
import { wallLimits } from "../../drive/roads/facades.ts";
import { facadeTest } from "../../scripts/roads/facade-test.mjs";

function wall(distance = 2.6, a = -3, b = 6) {
  return [
    centre + a / 69,
    centre + distance / 69,
    centre + b / 69,
    centre + distance / 69,
  ];
}
const rows = [segment(5, -45, 0, 45, 0, 64 | 512)];
async function withWall(opts, inspect) {
  await runModel({ rows, ...opts, inspect });
}
function sample(g) {
  const { roadWidth, vergeM, offsetM } = g.attributes;
  const w = roadWidth.getX(60);
  return {
    w,
    right: w * 0.5 + vergeM.getX(60),
    left: w * 0.5 + vergeM.getY(60),
    off: offsetM.getX(60),
  };
}

test("石垣型の近接した壁で推定した車線と路肩を絞り、左右反転しても物理側を保つ", async () => {
  for (const reverse of [false, true]) {
    const at = (t) => testPath(reverse ? 1 - t : t);
    let before;
    await withWall({ at }, ({ g }) => (before = sample(g)));
    await withWall({ at, houseWalls: wall() }, ({ g }) => {
      const s = sample(g),
        near = reverse ? s.left : s.right,
        far = reverse ? s.right : s.left;
      assert.ok(near <= 2.6, JSON.stringify(s));
      assert.ok(s.w >= 4.9 - 1e-5 && s.w <= 5.1, JSON.stringify(s));
      assert.ok(Math.abs(far - before.left) < 0.01);
      assert.equal(s.off, before.off);
      assert.equal(g.attributes.streetInfo.getX(60), 2);
      assert.ok(g.userData.facadeTapers > 0);
      const w = g.attributes.roadWidth;
      for (let i = 2; i < w.count; i += 2)
        assert.ok(Math.abs(w.getX(i) - w.getX(i - 2)) <= 0.16);
    });
  }
});

test("初期表示後に届く壁、一時的な建物補完、撤去でも通行位置を変えない", async () => {
  await withWall({}, async ({ g, scene, update }) => {
    const before = sample(g);
    const obj = new Object3D();
    obj.userData.footprints = [];
    obj.userData.walkWalls = wall(3.29);
    scene.add(obj);
    await update(0.5);
    const next = sample(g);
    assert.ok(
      next.right < 3.29 && next.right > 2.9 && next.left === before.left,
    );
    assert.equal(next.w, before.w);
    assert.equal(next.off, before.off);
    const revision = g.attributes.roadWidth.version;
    await update(0.5);
    assert.equal(g.attributes.roadWidth.version, revision);
    obj.removeFromParent();
    await update(0.5);
    assert.deepEqual(sample(g), before);
    assert.equal(g.userData.facadeTapers, 0);
  });
});

test("別の階層、明記された幅、明示的な歩道上の視点を保護する", async () => {
  for (const k of [5, 15])
    await withWall(
      {
        rows: [segment(k, -45, 0, 45, 0, 64 | (k === 5 ? BRIDGE : 0))],
        houseWalls: wall(),
      },
      ({ g }) => {
        assert.equal(g.attributes.roadWidth.getX(60), Math.fround(5.4));
        assert.ok(sample(g).right > 3);
      },
    );
  await withWall(
    { details: [[[0, 2, 0, 56]], [], [], []], houseWalls: wall() },
    ({ g }) => assert.equal(sample(g).w, Math.fround(5.6)),
  );
  let base;
  for (const houseWalls of [undefined, wall(-3.82)]) {
    await withWall({ walking: true, houseWalls }, ({ g }) => {
      const s = sample(g);
      if (!houseWalls) base = s;
      else {
        assert.ok(s.left >= s.off + 0.27);
        assert.equal(s.off, base.off);
      }
    });
  }
});

test("読み込まれた外壁とリボンの交差を通行位置・車道・両側に分離する", () => {
  const p = [
    90,
    centre,
    0,
    centre + 8 / 69,
    centre,
    0,
    centre - 8 / 69,
    6,
    1.25,
    0,
    0,
    0,
    0,
    0,
    0,
    1,
    1.4,
    1.3,
  ];
  const q = facadeTest(
    [p],
    [...wall(-1), ...wall(-4), ...wall(3.95), ...wall(-4.1)],
    "car",
    90,
  );
  assert.deepEqual(q, {
    segments: 4,
    stations: 1,
    body: [90],
    paved: [90],
    edges: [90, -90],
  });
  for (const w of [
    wall(4.5),
    wall(-6),
    wall(-3, 7, 19),
    [centre - 1, 0, centre + 1, 0],
  ])
    assert.deepEqual(facadeTest([p], w, "car", 90).edges, []);
});

test("白線は壁の角で左右に折れず、手前から徐々に寄る", async () => {
  await withWall({ houseWalls: wall(2.6, -0.3, 0.3) }, ({ g }) => {
    const w = g.attributes.roadWidth;
    let turn = 0;
    for (let i = 2; i < w.count - 2; i += 2)
      turn = Math.max(
        turn,
        Math.abs(w.getX(i - 2) + w.getX(i + 2) - 2 * w.getX(i)) * 0.5,
      );
    assert.ok(turn < 0.022, "edge second difference " + turn);
    assert.ok(w.getX(60) <= 5.0);
    assert.ok(w.getX(46) < 5.4 - 0.065);
    assert.equal(w.getX(18), Math.fround(5.4));
  });
});

test("建物の角が断面の途中に来ても、薄い袖壁の裏に歩道が入り込まない", async () => {
  for (const a of [-0.88, -0.74, -0.56, -0.41, 0.43, 0.67, 0.83, 0.94]) {
    await withWall({ houseWalls: wall(3.48, a, a + 0.018) }, ({ g }) => {
      const v = g.attributes.vergeM;
      const edge =
        3.48 -
        (2.7 +
          v.getX(60) +
          ((v.getX(a < 0 ? 58 : 62) - v.getX(60)) * Math.abs(a)) / 1.5);
      assert.ok(edge > 0.01, a + " m, gap " + edge);
    });
  }
});

test("建物の検索は負座標・符号ビット・同じビットに重なる別の街区を区別する", () => {
  for (const [x, z] of [[-1750, -0.1], [181, 7.99], [-405, -80.01]]) {
    const s = { x, z, nx: 1, nz: 0, m: 0, width: 4, link: { kind: 5 } };
    const samples = [s, { ...s, x: x + 16 }, { ...s, z: z + 8 }];
    const side = (m) => [x + m / 69, z - 0.02, x + m / 69, z + 0.02];
    const walls = [[...side(3), ...side(-4)]];
    for (const radius of [8.5, 10.3]) {
      const { left, right } = wallLimits(samples, walls, 1.5, radius);
      assert.deepEqual([...left], [3, Infinity, Infinity]);
      assert.deepEqual([...right], [4, Infinity, Infinity]);
    }
  }
});
