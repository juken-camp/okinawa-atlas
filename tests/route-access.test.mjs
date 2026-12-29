import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Network } from "../foot.ts";
import { carResult } from "../outing.ts";
import { travelResult, miniRoute } from "../route-view.ts";
import { test } from "node:test";
import { gapNotice, dailyCheck, sharedAccessView } from "../route-check.ts";
import assert from "node:assert/strict";
import {
  accessCheck,
  sameAccess,
  reviewBounds,
  reviewFrame,
  parkingFrame,
  routePair,
} from "../route-access.ts";

test("経路の両端のずれ。短い道では25m未満でもずれの割合で注意する", () => {
  const state = (length, a, b) => accessCheck({ length, gaps: [a, b] });
  assert.equal(state(3070, 83, 148).farther, 1);
  assert.equal(state(3070, 83, 148).important, true);
  assert.equal(state(9, 11, 40).dominant, true);
  assert.equal(state(24, 8, 5).important, true);
  assert.equal(state(24, 8, 5).farther, 0);
  assert.equal(state(2000, 7, 15).important, false);
  assert.equal(state(2000, 7, 15).visible, true);
  assert.equal(state(1, 0.8, 1.1).visible, false);
  assert.equal(state(25, 0, 0).dominant, false);
});
test("地図の表示範囲だけを変え、徒歩と車で得た線に未計算区間を足さない", () => {
  const p = (i) => ({ lon: 127 + i / 1000, lat: 26 });
  const [from, a, b, c, d, to] = Array.from({ length: 6 }, (_, i) => p(i));
  const legs = Object.freeze([
    { path: Object.freeze([a, b]), gaps: [94, 1] },
    { path: Object.freeze([c, d]), gaps: [1, 99] },
  ]);
  const display = { from, to, legs };
  assert.deepEqual(reviewBounds(display, "all"), [from, a, b, c, d, to]);
  assert.deepEqual(reviewBounds(display, 0), [from, a]);
  assert.deepEqual(reviewBounds(display, 1), [to, d]);
  assert.deepEqual(routePair(display, 0), {
    wanted: from,
    reached: a,
    gap: 94,
  });
  assert.deepEqual(routePair(display, 1), { wanted: to, reached: d, gap: 99 });
  assert.deepEqual(
    legs.map((x) => x.path),
    [
      [a, b],
      [c, d],
    ],
  );
});
test("地図の端、地図ボタン、確認パネルで経路の両端を隠さない", () => {
  for (const [w, h, free] of [
    [320, 444, 291],
    [393, 701, 535],
    [844, 275, 190],
    [956, 792, 616],
  ]) {
    for (const [x, z] of [
      [0, 0],
      [0.07, 12],
      [23, 1],
      [120, 120],
      [5, 0.05],
    ]) {
      const { center, extent } = reviewFrame(w, h, free, x, z);
      assert.ok((center - z / (2 * extent)) * h > 22);
      assert.ok((center + z / (2 * extent)) * h < free - 18);
      assert.ok(w / 2 - (h * x) / (2 * extent) > 68);
      assert.ok(Number.isFinite(extent) && extent >= 3.1);
    }
  }
});

test("施設から道路の区間。道路距離や所要時間には含めず、日常検索のときだけ変更を案内", () => {
  const a = { length: 9, gaps: [11, 40] },
    b = { length: 200, gaps: [1, 0] };
  assert.match(dailyCheck(a), /指定点と道路が離れています/);
  assert.match(dailyCheck(a), /地図で位置を確認/);
  assert.equal(gapNotice(b), "");
  assert.ok(!gapNotice(a).includes("data-act="));
  assert.ok(!gapNotice(a).includes("km"));
});

test("石垣・宮古の別地点が同じ道路上の点になるときは、徒歩・車の0 m・再生を提示しない", () => {
  const point = ([lat, lon]) => ({ lat, lon });
  for (const [island, origin, destination, target, gaps] of [
    [
      3,
      [24.363444, 124.153737],
      [24.363238, 124.153361],
      [24.363326, 124.15427],
      [29, 54],
    ],
    [
      2,
      [24.798077, 125.258163],
      [24.798335, 125.258008],
      [24.798442, 125.258857],
      [50, 46],
    ],
  ])
    for (const mode of ["walk", "car"]) {
      const graph = new Network(
        Uint8Array.from(
          gunzipSync(readFileSync("public/" + mode + "-" + island + ".bin")),
        ).buffer,
        mode,
      );
      const [from, to, adjusted] = [origin, destination, target].map(point);
      const route = graph.route(from, to);
      assert.deepEqual(route.path[0], route.path.at(-1));
      assert.deepEqual(route.gaps.map(Math.round), gaps);
      assert.ok(sameAccess(route));
      const spec = {
        daily: true,
        motor: mode === "car",
        mode: "walk",
        trips: [],
        pace: 80,
        walk: route,
        car: route,
      };
      const html = travelResult(spec);
      assert.match(miniRoute(spec), /入口の位置を確認/);
      assert.match(html, /駐車場内の通路/);
      assert.match(html, /道路上の計算地点が同じ/);
      assert.match(html, /直線/);
      assert.match(html, /data-act="checkEnds"/);
      assert.match(html, /adjustPoint" data-key="to"/);
      for (const gap of gaps) assert.ok(html.includes(gap + " m"));
      assert.doesNotMatch(
        html,
        /約0分|>0 m<|walk-top|route-drive|地図で見る|歩く道の詳細|高低差|所要時間の目安/,
      );
      const trial = sharedAccessView(route, "drive");
      assert.match(trial, /data-ride="review"/);
      assert.match(trial, /data-ride="adjust" data-i="0"/);
      assert.match(trial, /data-ride="adjust" data-i="1"/);
      assert.doesNotMatch(trial, /data-act=/);
      assert.doesNotMatch(sharedAccessView(route, "noMap"), /<button/);
      const usable = graph.route(from, adjusted);
      assert.ok(!sameAccess(usable) && usable.length > 34);
      if (spec.motor)
        assert.match(
          carResult({ ...spec, car: usable }),
          /この道を３Ｄドライブ/,
        );
    }
});
test("学校側の入口を通学の向きに合わせる。既存の短い経路とバスの乗り降りは維持する", () => {
  const a = { lat: 26.1, lon: 127.1 };
  const route = { path: [a, a], gaps: [0.2, 17], length: 0.5 };
  assert.ok(sameAccess(route));
  assert.ok(!sameAccess({ ...route, length: 1 }));
  assert.ok(!sameAccess({ ...route, path: [] }));
  const words = sharedAccessView(route, "commute", true);
  assert.ok(
    words.indexOf('data-act="entry"') < words.indexOf('data-act="pick"'),
  );
  assert.match(words, /経路が1 m未満/);
  assert.match(words, /1 m未満/);
  assert.doesNotMatch(words, /adjustPoint|checkEnds|data-ride/);
  const normal = sharedAccessView(route, "commute");
  assert.ok(
    normal.indexOf('data-act="entry"') > normal.indexOf('data-act="pick"'),
  );
});

test("駐車位置と発着が下見パネル、右の操作列に隠れない", () => {
  for (const [w, h, x, y, bw] of [
    [320, 457, 9, 250, 302],
    [393, 728, 11, 524, 369],
    [568, 210, 10, 19, 269],
    [844, 333, 10, 110, 350],
    [987, 766, 265, 516, 413],
  ]) {
    const beside = h < 400;
    for (const [dx, dz] of [
      [8, 82],
      [98, 0.4],
      [0.1, 2],
      [125, 67],
      [0, 0],
    ]) {
      const { center, extent, offset } = parkingFrame(
        w,
        h,
        { offsetLeft: x, offsetWidth: bw, offsetTop: y },
        beside,
        dx,
        dz,
      );
      const l = w / 2 + offset - (dx * h) / extent / 2,
        t = h * center - (dz * h) / extent / 2;
      assert.ok(l >= 16 && l + (dx * h) / extent < w - 64);
      assert.ok(t >= 16 && t + (dz * h) / extent < h - 16);
      assert.ok(beside ? l >= x + bw + 16 : t + (dz * h) / extent <= y - 16);
    }
  }
});
