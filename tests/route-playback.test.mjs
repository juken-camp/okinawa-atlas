import assert from "node:assert/strict";
import test from "node:test";
import {
  openingRate,
  rateLabel,
  seekGesture,
  routeDistance,
  tapStation,
  tripArrival,
  approachingEnd,
} from "../drive/route-playback.ts";
import { cueGraphic, guidance } from "../drive/guidance.ts";
import { guide } from "../drive/street-guide.ts";

function polyline(pairs) {
  const points = pairs.map(([x, z]) => ({ x, z }));
  const lengths = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(
      lengths.at(-1) +
        Math.hypot(
          points[i].x - points[i - 1].x,
          points[i].z - points[i - 1].z,
        ),
    );
  return { points, lengths, size: lengths.at(-1) };
}
test("経路の頂点間にも移動できる。縮尺と指先の距離、重複する端点を考慮", () => {
  const line = polyline([
    [-7, 6],
    [-3, 6],
    [-3, 6],
    [-3, 12],
  ]);
  assert.equal(tapStation(line, { x: -6, z: 6.2 }, 40, 1, 13), 0.1);
  assert.equal(tapStation(line, { x: -6, z: 6.2 }, 100, 1, 13), undefined);
  assert.equal(tapStation(line, { x: -6, z: 6.2 }, 100, 1, 24), 0.1);
  assert.equal(tapStation(line, { x: -2.8, z: 9 }, 100, 0, 24), 0.7);
  assert.equal(tapStation(line, { x: -7.2, z: 6 }, 100, 0.5, 24), 0);
  assert.equal(tapStation(line, { x: -3, z: 12.2 }, 100, 0.5, 24), 1);
  assert.equal(
    tapStation(
      polyline([
        [0, 1],
        [0, 1],
      ]),
      { x: 0, z: 1 },
      1,
      0,
      20,
    ),
    undefined,
  );
});
test("一つの地点を二度通る経路は再生位置に近い方を選ぶ。近くを並走する別の区間とは区別", () => {
  const line = polyline([
    [0, 0],
    [10, 0],
    [0, 0],
  ]);
  assert.equal(tapStation(line, { x: 5, z: 0 }, 10, 0.09, 16), 0.25);
  assert.equal(tapStation(line, { x: 5, z: 0 }, 10, 0.91, 16), 0.75);
  const parallel = polyline([
    [0, 0],
    [10, 0],
    [10, 1],
    [0, 1],
  ]);
  assert.ok(tapStation(parallel, { x: 5, z: 0.95 }, 10, 0, 16) > 0.7);
  const crossing = polyline([
    [-10, -10],
    [10, 10],
    [10, -10],
    [-10, 10],
  ]);
  assert.ok(tapStation(crossing, { x: 0, z: 0 }, 110, 1, 15) > 0.75);
  assert.ok(tapStation(crossing, { x: 0, z: 0 }, 110, 0, 15) < 0.25);
});
test("短い街区の初期速度を抑える。全体を1分で再生しても倍率が0にならない", () => {
  for (const [n, factor] of [
    [1, "1"],
    [35, "1"],
    [36, "2"],
    [89.9, "2"],
    [90, "5"],
    [3600, "5"],
  ])
    assert.equal(openingRate(n), factor);
  assert.equal(rateLabel(1 / 60), "0.02倍");
  assert.equal(rateLabel(0.001), "0.01倍未満");
  assert.equal(rateLabel(5), "5倍");
  assert.equal(routeDistance(86.75), "87 m");
  assert.equal(routeDistance(3281), "3.28 km");
});
test("地図上の移動先を調べても現在地の案内を変えず、別方向の道路名を表示しない", () => {
  const street = guide();
  const start = { lon: 127.1, lat: 26.1 },
    target = { lon: 127.11, lat: 26.1 };
  street.areas([
    [
      "町",
      "一区",
      [
        [
          127109000, 26099000, 127111000, 26099000, 127111000, 26101000,
          127109000, 26101000,
        ],
      ],
    ],
  ]);
  street.roads([["東西線", [127109000, 26100000, 127111000, 26100000]]]);
  const station = () =>
    street.sample(
      start,
      () => 0,
      "car",
      "出発地",
      () => start,
      520,
    );
  const current = station();
  assert.equal(current.address, "出発地");
  assert.equal(
    street.preview(target, Math.PI / 2, "car", "町", target),
    "町 一区 ・ 東西線",
  );
  assert.equal(street.preview(target, 0, "car", "町", target), "町 一区");
  const eye = { ...target, lat: target.lat + 0.000014 };
  street.areas([
    [
      "町",
      "二区",
      [
        [
          127109000, 26099999, 127111000, 26099999, 127111000, 26100009,
          127109000, 26100009,
        ],
      ],
    ],
  ]);
  assert.equal(
    street.preview(target, Math.PI / 2, "car", "一区", target),
    "町 二区 ・ 東西線",
  );
  assert.equal(
    street.preview(eye, Math.PI / 2, "car", "一区", target),
    "一区 ・ 東西線",
  );
  assert.equal(station().address, "出発地");
  street.preview(target, Math.PI / 2, "car", "町", target);
  assert.equal(station(), undefined);
});

test("進行方向、折り返し、目的地、到着の図を端末の記号フォントに依存させない", () => {
  const cues = [
    guidance([], 0, 450, "到着します"),
    ...["↰", "↱", "↶"].map((icon) =>
      guidance(
        [{ distance: 45, icon, action: "曲がります" }],
        18,
        570,
        "到着します",
      ),
    ),
    guidance([], 30, 45, "到着します"),
    { icon: "✓" },
  ];
  assert.deepEqual(
    cues.map((c) => c.icon),
    ["↑", "↰", "↱", "↶", "◎", "✓"],
  );
  const art = cues.map((c) => cueGraphic(c.icon));
  assert.equal(new Set(art).size, 6);
  for (const icon of art) {
    assert.match(
      icon,
      /^<svg [^>]+><path d="[MLHVQCSvcmlaZ0-9. ,-]+"\/><\/svg>$/,
    );
  }
  assert.equal(cueGraphic(""), "");
  assert.equal(cueGraphic('<svg onload="">'), "");
});

test("長い施設名でも未計算距離を先頭に出し、検索した目的地に到着したと案内しない", () => {
  const name = "沖縄県立博物館・美術館（おきみゅー）";
  const end = tripArrival(name, 135.6, false);
  assert.equal(end.line, "未計算 約136 m ・ " + name);
  assert.doesNotMatch(end.title + end.heading, /到着/);
  assert.equal(
    guidance([], 50, 50, approachingEnd(5)).text,
    "約50 m先で終点です",
  );
  assert.equal(guidance([], 50, 7, approachingEnd(5)).text, "まもなく終点です");
  assert.equal(
    guidance([], 50, 7, approachingEnd(4.99)).text,
    "まもなく到着します",
  );
  assert.equal(tripArrival(name, 5, false).heading, "終点");
  assert.equal(tripArrival(name, 4.9, false).heading, "到着");
  assert.equal(tripArrival(name, 4.9, false).line, "");
  const parking = tripArrival(name, 19.8, true);
  assert.equal(parking.heading, "経由地");
  assert.equal(parking.line, "未計算 約20 m");
  assert.match(parking.title, /駐車場付近/);
});

test("つまみの移動と静止、端からの逆戻りは指を離すまで進行させない", t => {
  const previous = globalThis.window;
  const win = globalThis.window = new EventTarget();
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  let muted = 0, updated = 0;
  const range = {}, gesture = seekGesture(range, () => muted++, () => updated++);
  const press = (pointerId, isPrimary = true, button = 0) =>
    range.onpointerdown({ pointerId, isPrimary, button });
  const lift = (pointerId, type = "pointerup") =>
    win.dispatchEvent(Object.assign(new Event(type), { pointerId }));
  press(2, false);
  press(2, true, 2);
  assert.equal(gesture.waiting(), false);
  press(10);
  press(11);
  lift(11);
  assert.equal(muted, 1);
  assert.equal(updated, 1);
  for (const fraction of [0.48, 1, 0.85, 0.42]) {
    gesture.changed();
    assert.ok(gesture.held && gesture.waiting());
    for (let i = 0; i < 30; i++) assert.ok(gesture.waiting(), String(fraction));
  }
  lift(10);
  assert.equal(updated, 2);
  assert.equal(gesture.held, false);
  assert.equal(gesture.waiting(), true);
  assert.equal(gesture.waiting(), false);
  for (const end of ["pointercancel", "blur"]) {
    press(5);
    lift(5, end);
    assert.equal(gesture.held, false);
    assert.equal(gesture.waiting(), true);
    assert.equal(gesture.waiting(), false);
  }
  range.onkeydown({ key: "Tab" });
  assert.equal(gesture.held, false);
  range.onkeydown({ key: "ArrowLeft" });
  range.onkeydown({ key: "ArrowLeft" });
  gesture.changed();
  lift(4);
  assert.ok(gesture.waiting() && gesture.held);
  win.dispatchEvent(Object.assign(new Event("keyup"), { key: "ArrowLeft" }));
  assert.ok(gesture.waiting() && !gesture.held);
  assert.equal(gesture.waiting(), false);
  press(7);
  gesture.changed();
  gesture.reset();
  const before = updated;
  lift(7);
  assert.equal(updated, before);
  assert.equal(gesture.waiting(), false);
  gesture.changed();
  assert.ok(!gesture.held && gesture.waiting());
  assert.equal(gesture.waiting(), false);
});
