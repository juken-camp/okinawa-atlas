import test from "node:test";
import assert from "node:assert/strict";
import { createClock } from "../arrival.ts";
import { selectStopLeg, stopRoutes } from "../stopover.ts";
import { wholeRoute, wholeStrip, stopMapButton } from "../stopover-map.ts";
import { stopBounds, stopInk } from "../stopover-svg.ts";
import { travelResult } from "../route-view.ts";

const point = (name, lon, lat = 26.21) => ({ name, lon, lat, kind: "施設" });
const a = point("空港", 127.65), b = point("港", 127.68);
const shop = point('店" & <市場>', 127.665);
const make = (motor = true) => ({
  daily: true, busy: false, reverse: true, motor, mode: "walk",
  origin: a, destination: b, stop: shop, noSteps: false, pace: 70, kph: 40,
  clock: createClock(), trips: [], tripIndex: 0,
});
const route = (path, length = 412) => ({ path, length, gaps: [8, 11] });
const project = ({ lon, lat }) => ({
  x: Math.round(100 + (lon - a.lon) * 5000),
  y: Math.round(100 + (lat - a.lat) * 5000),
  visible: true,
});
const ink = (map, fn = project) => stopInk(map, fn, [], 393, 680);
const lines = svg => [...svg.matchAll(/data-stop-line="\d" d="([^"]*)"/g)].map(m => m[1]);

test("立ち寄りの全体図は両区間の実経路だけを重ね、選択中の区間や調整前の地点を変えない", async () => {
  const p = make();
  const carExit = { lon: 127.666, lat: 26.211 };
  p.stop = { ...shop, kind: "駐車場", carExit };
  const first = route([point("a",127.651),point("b",127.664)], 1133);
  const second = route([point("c",127.667),point("d",127.679)], 4728);
  p.stopRoutes = await stopRoutes(p, async q => ({ route: q.from.lon === a.lon ? first : second }));
  assert.ok(selectStopLeg(p, 1));
  const before = structuredClone(p);
  const map = wholeRoute(p);
  assert.equal(map.legs[0], first);
  assert.equal(map.legs[1], second);
  assert.equal(map.stopover.point, p.stop);
  assert.equal(map.stopover.depart.lon, carExit.lon);
  const bounds = stopBounds(map);
  for (const pt of [a, p.stop, map.stopover.depart, b, ...first.path, ...second.path])
    assert.ok(bounds.includes(pt));
  const svg = ink(map);
  assert.deepEqual(lines(svg), ["M105 100L170 100", "M185 100L245 100"]);
  assert.doesNotMatch(svg, /L175|L180|L185|乗|降|>P</);
  assert.match(ink(map, pt => ({ ...project(pt), visible: pt !== first.path[0] })), /d="M170 100"/);
  const strip = wholeStrip(map, p);
  assert.match(strip, /車　約9分/);
  assert.ok(strip.includes("&lt;市場&gt;") && !strip.includes("<市場>"));
  assert.equal((strip.match(/data-act="stopPart"/g) ?? []).length, 2);
  assert.match(strip, /data-act="stopBack"/);
  assert.match(travelResult(p), /data-act="stopMap"/);
  assert.equal(p.car, second);
  p.kph = 20;
  assert.match(wholeStrip(map, p), /約18分/);
  p.kph = before.kph;
  assert.deepEqual(p, before);
});

test("同地点に戻る徒歩と車、縮小時の発・寄・着を区別し、隠れた道を直線で補わない", async () => {
  for (const motor of [false, true]) {
    const p = { ...make(motor), destination: a };
    const mid = point("中間", 127.657, 26.212);
    p.stopRoutes = await stopRoutes(p, async q => ({ route: route([q.from, mid, q.to]) }));
    const map = wholeRoute(p);
    const svg = ink(map);
    assert.deepEqual(lines(svg), ["M100 100L135 110L175 100", "M175 100L135 110L100 100"]);
    assert.match(svg, /data-stop-label="02"/);
    assert.match(svg, /data-stop-line="1"[^>]+stroke-dasharray/);
    assert.match(wholeStrip(map, p), motor ? /車　約2分/ : /徒歩　約12分/);
    const hidden = ink(map, pt => ({ ...project(pt), visible: pt !== mid }));
    assert.deepEqual(lines(hidden), ["M100 100M175 100", "M175 100M100 100"]);
    const tiny = ink(map, () => ({ x: 1, y: 1, visible: true }));
    assert.match(tiny, /data-stop-label="012"/);
    for (const role of ["from", "stop", "to"])
      assert.match(tiny, new RegExp('data-stop-pin="' + role + '"'));
  }
});

test("未接続、片区間だけ、同じ道路上の一点、駐車場経由、通学、バス・鉄道では全体図を出さない", async () => {
  const p = make(false);
  p.stopRoutes = await stopRoutes(p, async q => ({ route: route([q.from, q.to]) }));
  for (const change of [
    { busy: true }, { daily: false }, { via: shop }, { mode: "bus" }, { mode: "rail" },
    { stop: undefined }, { stopRoutes: undefined },
    { stopRoutes: [p.stopRoutes[0], { error: "取得失敗" }] },
    { stopRoutes: [{ route: route([a], 0) }, p.stopRoutes[1]] },
  ]) {
    assert.equal(wholeRoute({ ...p, ...change }), undefined);
    assert.equal(stopMapButton({ ...p, ...change }), "");
  }
  for (const origin of [shop, point("別の島", 124.158, 24.325)]) {
    const partial = { ...p, origin };
    partial.stopRoutes = await stopRoutes(partial, async q => ({ route: route([q.from, q.to]) }));
    assert.equal(stopMapButton(partial), "");
    assert.ok(selectStopLeg(partial, 1));
    assert.ok(partial.walk);
  }
});
