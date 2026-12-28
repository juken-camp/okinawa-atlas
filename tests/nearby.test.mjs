import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { buildAreas } from "../scripts/place-areas.mjs";
import { decodePlaceDistricts } from "../place-areas.ts";
import { Network } from "../foot.ts";
import { byRoad, routeEstimates, eligible } from "../nearby.ts";
import { areaOf } from "../map-state.ts";
import { landmarkPoints, routeLocation } from "../explore.ts";
import { separation } from "../commute.ts";
const binary = (name) => gunzipSync(readFileSync("public/" + name + ".bin"));
const destinations = JSON.parse(binary("destinations")).map(
  ([name, lon, lat, kind]) => ({ name, lon, lat, kind }),
);

test("施設の町・字は同じ代表点の統計境界からのみ取得。未登録の住所やピンに拡大しない", () => {
  const file = JSON.parse(binary("place-areas"));
  const { areas, locations } = buildAreas();
  assert.deepEqual(file, areas);
  const label = decodePlaceDistricts(file);
  let matches = 0;
  for (const [key, t] of locations) {
    const point = {
      lon: (120000000 + Math.floor(key / 1e8)) / 1e6,
      lat: (key % 1e8) / 1e6,
    };
    const actual = label(point);
    if (t) {
      matches++;
      assert.equal(actual.city + "\t" + actual.name, t);
    } else assert.equal(actual, undefined);
  }
  assert.ok(matches > 31000);
  const hotel = destinations.find((p) => p.name === "ホテルコレクティブ");
  assert.deepEqual(label(hotel), { city: "那覇市", name: "松尾二丁目" });
  assert.equal(label({ ...hotel, lon: hotel.lon + 0.000002 }), undefined);
  assert.throws(() => decodePlaceDistricts([["那覇市", "松尾二丁目", [0, 0]]]));
});

test("４エリアで候補の徒歩・車時間を個別経路と照合。起点候補は逆方向に流用しない", () => {
  let valid = 0,
    directed = 0;
  for (const [area, airport] of [
    "那覇空港",
    "久米島空港",
    "宮古空港",
    "新石垣空港",
  ].entries()) {
    const anchor = routeLocation(
      landmarkPoints.find((p) => p.name === airport),
    );
    const around = destinations
      .filter(
        (p) => areaOf(p) === area && !["駅", "バス停", "空港"].includes(p.kind),
      )
      .sort((a, b) => separation(anchor, a) - separation(anchor, b))
      .slice(0, 18)
      .map(routeLocation);
    for (const mode of ["walk", "car"]) {
      const net = new Network(
        Uint8Array.from(binary(mode + "-" + area)).buffer,
        mode,
      );
      const car = mode === "car";
      for (const avoid of car ? [false] : [false, true]) {
        const forth = routeEstimates(net, anchor, around, car, false, avoid);
        const back = routeEstimates(net, anchor, around, car, true, avoid);
        assert.equal(forth.length, around.length);
        for (let i = 0; i < around.length; i++) {
          const target = around[i];
          const leg = eligible(anchor, target)
            ? net.route(anchor, target, avoid)
            : null;
          const home = eligible(anchor, target)
            ? net.route(target, anchor, avoid)
            : null;
          for (const [estimate, route] of [
            [forth[i], leg],
            [back[i], home],
          ]) {
            if (!route || route.length < 1) {
              assert.equal(estimate, null);
              continue;
            }
            valid++;
            assert.ok(
              Math.abs(estimate.length - route.length) < 1e-5,
              mode + " " + area + " " + estimate.length + " " + route.length,
            );
            assert.deepEqual(estimate.gaps, route.gaps);
            assert.equal(estimate.path, undefined);
          }
          if (
            car &&
            forth[i] &&
            back[i] &&
            Math.abs(forth[i].length - back[i].length) > 80
          )
            directed++;
        }
      }
    }
  }
  assert.ok(valid > 245, valid.toString());
  assert.ok(directed > 0);
});

test("候補の順序は道路距離、離隔100m超、経路なしの順。速度に連動して元の選択番号を保つ", () => {
  const input = [
    { length: 55, gaps: [101, 2] },
    null,
    { length: 450, gaps: [0, 0] },
    { length: 49, gaps: [1, 3] },
    { length: 450, gaps: [40, 2] },
  ];
  const walk = byRoad(input, false, 80),
    car = byRoad(input, true, 20);
  assert.deepEqual(
    walk.map((r) => r.i),
    [3, 2, 4, 0, 1],
  );
  assert.equal(walk[0].time, "徒歩 1分未満");
  assert.equal(walk[1].time, "徒歩 約6分");
  assert.equal(car[1].time, "車 約2分");
  assert.equal(car[3].warning, true);
  assert.deepEqual(walk[3].displacement, [101, 2]);
  assert.equal(walk[4].time, "");
  const [a, b] = ["那覇空港", "新石垣空港"].map((name) =>
    landmarkPoints.find((p) => p.name === name),
  );
  assert.deepEqual(routeEstimates({}, a, [a, b], false, true, false), [
    null,
    null,
  ]);
});
