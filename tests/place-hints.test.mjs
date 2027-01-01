import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { placeHints, placeHint } from "../place-hints.ts";
import { categoryPlaces, prepareSearch, routeLocation } from "../explore.ts";
import { searchAt } from "../place-search.ts";
import { loadDistricts } from "../locality.ts";
import { placeNames } from "../route-view.ts";
import { meetingPlace } from "../meeting.ts";

const at = { lon: 127.7, lat: 26.2 };
const cafe = (x, y) =>
  Object.freeze({
    name: "なぎさ",
    kind: "カフェ",
    lon: at.lon + x,
    lat: at.lat + y,
  });
const same = (points, from = at, ref = "選択地点") =>
  placeHints(
    points,
    points.map(() => "テスト町"),
    from,
    ref,
  );

test("同じ町字・同名・同種にだけ方角と直線の概算を添え、候補はそのまま", () => {
  const points = Object.freeze([
    cafe(0, 0.001),
    cafe(0.001, 0),
    cafe(0.00001, 0.00001),
  ]);
  const result = same(points);
  assert.deepEqual(result, [
    "選択地点から北・直線約110m",
    "選択地点から東・直線約100m",
    "選択地点から直線5m未満",
  ]);
  assert.deepEqual(placeHints(points, ["A", "B", "C"], at, ""), ["", "", ""]);
  assert.deepEqual(same(points.slice(0, 1)), [""]);
  for (const change of [
    { name: "別名" },
    { kind: "商店" },
    { school: 0 },
    { amenity: "既存の案内" },
    { ref: "2022" },
    { byAddress: true },
  ])
    assert.deepEqual(same([points[0], { ...points[1], ...change }]), ["", ""]);
  for (const kind of [
    "学校",
    "地番",
    "住所",
    "駐車場",
    "バス停",
    "出入口",
    "駅",
    "道路",
    "公共施設",
  ])
    assert.deepEqual(same(points.map((p) => ({ ...p, kind }))), ["", "", ""]);
  assert.deepEqual(same(points, { lat: NaN, lon: 127 }), ["", "", ""]);
  assert.deepEqual(placeHints(points, ["A", "A", "B"], at, "地図の中心"), [
    "地図の中心から北・直線約110m",
    "地図の中心から東・直線約100m",
    "",
  ]);
  assert.ok(!placeHint('<span class="tag">').includes("<span"));
  assert.ok(!placeNames(points).includes("place-hint"));
  const html = placeNames(points, result);
  assert.deepEqual(
    [...html.matchAll(/data-id="(\d+)"/g)].map((m) => m[1]),
    ["0", "1", "2"],
  );
  assert.equal(
    (html.match(/class="amenity-info place-hint"/g) ?? []).length,
    3,
  );
});

test("方角と丸めた距離まで重なる場合は相対位置を追加して検索順を維持", () => {
  const places = Object.freeze([cafe(0.0005, 0.1), cafe(-0.0005, 0.1)]);
  const hints = same(places, at, "");
  assert.deepEqual(hints, [
    "北・直線約11.1km（東側）",
    "北・直線約11.1km（西側）",
  ]);
  assert.deepEqual(same([places[1], places[0]], at, ""), [hints[1], hints[0]]);
  const other = same([cafe(0.1, 0), cafe(0.1, -0.0005), cafe(0.1, 0.0005)]);
  assert.equal(new Set(other).size, 3);
  assert.match(other[0], /北から2番目/);
  const samePoint = same([places[0], places[0]]);
  assert.equal(samePoint[0], samePoint[1]);
});

test("収録済みの店名・役割・座標の一致が必要。隣店の階を流用しない", () => {
  const shop = {
    name: "ローソン",
    kind: "コンビニ",
    lon: 127.65091,
    lat: 26.20684,
  };
  const other = { ...shop, lon: 127.65098, lat: 26.20749 };
  assert.deepEqual(same([shop, other]), [
    "那覇空港 国内線1F店",
    "那覇空港 国内線2F店",
  ]);
  for (const patch of [{ name: "ローソン別店" }, { kind: "カフェ" }])
    for (const hint of same([
      { ...shop, ...patch },
      { ...other, ...patch },
    ]))
      assert.match(hint, /直線/);
  const moved = same([{ ...shop, lon: 127.65092 }, other]);
  assert.match(moved[0], /直線/);
  assert.equal(moved[1], "那覇空港 国内線2F店");
  assert.deepEqual(same([shop]), [""]);
});

test("経路・ドライブ共通の候補。那覇空港の各店、別の島の出発地、再検索", async (t) => {
  const previous = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  t.mock.method(globalThis, "fetch", async (path) => {
    assert.match(path, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + path));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const ref = meetingPlace("a04");
  for (const campuses of [false, true]) {
    const input = {
      isConnected: true,
      value: "",
      addEventListener() {},
      closest() {},
      focus() {},
    };
    t.after(() => {
      input.isConnected = false;
    });
    let result;
    searchAt(input, ref, campuses, (places, note, hints) => {
      result = { query: input.value, places, note, hints };
    });
    const query = async (q) => {
      input.value = q;
      input.oninput();
      const until = Date.now() + 60000;
      while (result?.query !== q || /確認中|読み込み中/.test(result.note)) {
        assert.ok(Date.now() < until, q);
        await delay(3);
      }
      return result;
    };
    const near = await query("那覇空港の近くのコンビニ");
    assert.deepEqual(
      near.places.map((p) => p.name),
      ["ファミリーマート", "ローソン", "ローソン", "ローソン"],
    );
    assert.deepEqual(near.hints, [
      "",
      "那覇空港 国内線1F店",
      "那覇空港 国内線2F店",
      "那覇空港国際線ターミナル店・1階",
    ]);
    const original = categoryPlaces("コンビニ", () => true);
    for (const p of near.places) {
      assert.ok(original.includes(p));
      assert.equal(routeLocation(p).lon, p.lon);
      assert.ok(!("hint" in p));
    }
    const parks = await query("26.2260,127.7260 周辺 公園");
    assert.match(parks.note, /指定した座標/);
    const pair = parks.places.flatMap((p, i) =>
      p.name === "うどぅん山公園" ? [parks.hints[i]] : [],
    );
    assert.deepEqual(pair, ["北北東・直線約45m", "南南西・直線約45m"]);
    const airport = await query("那覇空港");
    assert.ok(airport.places.length);
    assert.ok(airport.hints.every((s) => !s.includes("国内線")));
    assert.ok(
      !placeNames(airport.places, airport.hints).includes("国内線1F店"),
    );
    input.isConnected = false;
  }
});

test("別の島のタイル座標は一致した支店だけに限定し、階だけなら位置も示す", () => {
  const shop = {
    name: "ファミリーマート",
    kind: "コンビニ",
    lon: 124.15762,
    lat: 24.3387,
  };
  const other = { ...shop, lon: 124.16466, lat: 24.34907 };
  assert.equal(same([shop, other])[0], "石垣730記念碑前店");
  assert.match(same([{ ...shop, lon: 124.15761 }, other])[0], /直線/);
  const first = {
    name: "コインランドリー",
    kind: "ランドリー",
    lon: 127.757129,
    lat: 26.291674,
  };
  const next = { ...first, lon: 127.756054, lat: 26.289301 };
  const hints = same([first, next]);
  assert.match(hints[0], /^1階・選択地点から.*直線/);
  assert.doesNotMatch(hints[1], /1階/);
});

test("同じ注意書きがある海岸の候補でも、注意書きを消さずに位置を区別する", () => {
  const beaches = [cafe(0.01, 0), cafe(-0.01, 0)].map((p) => ({
    ...p,
    kind: "ビーチ",
    amenity: "入口とは異なる場合があります",
  }));
  const hints = same(beaches);
  assert.ok(hints.every((h) => h.includes("直線")));
  assert.notEqual(hints[0], hints[1]);
  assert.equal(
    (placeNames(beaches, hints).match(/入口とは異なる場合があります/g) ?? [])
      .length,
    2,
  );
});
