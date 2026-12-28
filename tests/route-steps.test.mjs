import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Network } from "../foot.ts";
import { landmarkPoints, routeLocation } from "../explore.ts";
import { streets, towns } from "../drive/street-guide.ts";
import {
  describeSteps,
  routeSteps,
  stepLabel,
  stepSlice,
} from "../route-steps.ts";
import { stepList, stepMap } from "../step-view.ts";

const route = (xy) => ({
  path: xy.map(([x, y]) => ({
    lon: 127.68 + x / 100000,
    lat: 26.2 + y / 110800,
  })),
  length: xy
    .slice(1)
    .reduce(
      (sum, [x, y], i) => sum + Math.hypot(x - xy[i][0], y - xy[i][1]),
      0,
    ),
  gaps: [2, 6],
});
function check(leg, motor = false) {
  const steps = routeSteps(leg);
  const c = {
    tab: "steps",
    at: 0,
    from: "家",
    to: "公園",
    motor,
    review: { steps, leg },
  };
  assert.equal(steps[0].start, 0);
  assert.equal(steps.at(-1).end, leg.length);
  const joined = [];
  for (const [at, s] of steps.entries()) {
    assert.ok(s.end > s.start);
    assert.ok(s.last > s.first);
    assert.ok(s.bearing >= 0 && s.bearing < 8);
    const span = stepSlice({ ...c, at });
    assert.equal(span.label, stepLabel(s));
    if (at) {
      assert.equal(s.start, steps[at - 1].end);
      assert.equal(s.first, steps[at - 1].last);
      assert.equal(span.path[0], joined.at(-1));
    }
    joined.push(...span.path.slice(at ? 1 : 0));
  }
  assert.deepEqual(joined, leg.path);
  assert.equal(stepSlice({ ...c, at: steps.length }), undefined);
  return c;
}

test("隣り合う曲がり角を左右に識別し、重複点と折り返しを含めても経路を変形しない", () => {
  const sample = check(
    route([
      [0, 0],
      [0, 30],
      [10, 30],
      [10, 60],
    ]),
  );
  assert.deepEqual(sample.review.steps.map(stepLabel), [
    "北へ出発",
    "右に曲がって東へ",
    "左に曲がって北へ",
  ]);
  const u = check(
    route([
      [0, 0],
      [0, 0],
      [0, 100],
      [0, 100],
      [0, 0],
      [0, 0],
    ]),
    true,
  );
  assert.deepEqual(u.review.steps.map(stepLabel), [
    "北へ出発",
    "折り返して南へ",
  ]);
  assert.deepEqual(
    routeSteps(
      route([
        [0, 0],
        [0, 0],
      ]),
    ),
    [],
  );
  assert.deepEqual(
    routeSteps(
      route([
        [0, 0],
        [0.7, 0],
      ]),
    ),
    [],
  );
  assert.equal(
    check(
      route([
        [0, 0],
        [-1, 0],
      ]),
    ).review.steps.length,
    1,
  );
});

test("通り名は複数の位置・方向が合ったときだけ。地名なしでも地図の対象区間は変わらない", () => {
  const c = check(
    route([
      [0, 0],
      [0, 60],
      [80, 60],
    ]),
    true,
  );
  const rows = c.review.steps;
  const paths = stepSlice(c).path;
  const query = [];
  const names = ["横道", "北通り", "北通り", "東通り", "", ""];
  describeSteps(c, {
    area: () => ({ city: "那覇市", name: "泉崎" }),
    street: (_, x, y, walk) => {
      query.push({ x, y, walk });
      return names.shift();
    },
  });
  assert.deepEqual(
    rows.map((s) => [s.area, s.road]),
    [
      ["那覇市 泉崎", "北通り"],
      ["那覇市 泉崎", ""],
    ],
  );
  assert.ok(query.every(({ walk }) => !walk));
  assert.ok(query.slice(0, 3).every(({ y }) => y > 0.99));
  assert.ok(query.slice(3).every(({ x }) => x > 0.99));
  assert.deepEqual(stepSlice(c).path, paths);
  const f = check(c.review.leg);
  describeSteps(f, {});
  assert.match(stepList(f, false), /出発側の計算地点/);
  assert.deepEqual(stepSlice(f).path, paths);
});

test("地図の読み込みに失敗した場合は一覧を残し、移動用ボタンは無効化。名称はエスケープ", () => {
  const c = check(
    route([
      [0, 0],
      [0, 60],
      [80, 60],
    ]),
    true,
  );
  c.to = '<img src="/">';
  c.review.steps[0].road = "<a>通り";
  c.review.leg.gaps = [0, 180];
  const html = stepList(c, true);
  assert.doesNotMatch(html, /<img|<a>/);
  assert.doesNotMatch(stepMap(c), /<a>/);
  assert.match(html, /運転案内には使えません/);
  assert.match(html, /180 m/);
  assert.equal(
    (html.match(/data-act="reviewSpan"[^>]*disabled/g) || []).length,
    2,
  );
  assert.match(stepMap(c), /前の区間" disabled/);
  assert.match(stepMap({ ...c, at: 1 }), /次の区間" disabled/);
});

test("那覇・北部までの徒歩・車の全区間を連結すると実際の計算経路と一致する", () => {
  const payload = (id) => gunzipSync(readFileSync("public/" + id + ".bin"));
  const point = (name) =>
    routeLocation(landmarkPoints.find((p) => p.name === name));
  const lookup = {
    area: towns(JSON.parse(payload("guide-towns"))),
    street: streets(JSON.parse(payload("guide-roads"))),
  };
  for (const mode of ["walk", "car"]) {
    const network = new Network(
      Uint8Array.from(payload(mode + "-0")).buffer,
      mode,
    );
    for (const label of ["首里城", "沖縄美ら海水族館"]) {
      const leg = network.route(point("那覇空港"), point(label));
      assert.ok(leg, mode + label);
      const c = check(leg, mode === "car");
      describeSteps(c, lookup);
      assert.ok(c.review.steps.length > 3);
      assert.ok(c.review.steps.some((s) => s.area.includes("那覇市")));
      assert.ok(c.review.steps.some((s) => s.road));
    }
  }
});
