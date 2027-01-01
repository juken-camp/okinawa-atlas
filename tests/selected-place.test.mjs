import test from "node:test";
import assert from "node:assert/strict";
import records from "../place-branches.json" with { type: "json" };
import {
  endpointNote,
  mapPlaceDetails,
  selectedCaption,
} from "../selected-place.ts";
import { namedDestination } from "../destination-names.ts";
import { officeCaption } from "../office-caption.ts";
import { bookmarked, decodeBook, placeKey, putPlace } from "../place-book.ts";
import { routeLocation } from "../explore.ts";
import { outingPage } from "../outing.ts";
import { plannerPage, placeNames } from "../route-view.ts";

const lawson = Object.freeze({
  name: "ローソン",
  kind: "コンビニ",
  lon: 127.65091,
  lat: 26.20684,
});
const upstairs = Object.freeze({ ...lawson, lon: 127.65098, lat: 26.20749 });
const first = "那覇空港 国内線1F店",
  second = "那覇空港 国内線2F店";

test("選択後の補足は同じ名前・種類・座標の公開88地点と確認済み9庁舎だけ", () => {
  assert.equal(records.length, 88);
  const offices = [
    "宮古島市役所",
    "浦添市役所",
    "糸満市役所",
    "豊見城市役所",
    "南城市役所",
    "今帰仁村役場",
    "読谷村役場",
    "北谷町役場",
    "西原町役場",
  ].map((name) => {
    const p = namedDestination(name);
    return [p.name, p.kind, p.lon, p.lat, officeCaption(p)];
  });
  for (const [name, kind, lon, lat, caption] of [...records, ...offices]) {
    const p = Object.freeze({ name, kind, lon, lat });
    const before = routeLocation(p);
    assert.ok(caption);
    assert.equal(selectedCaption(p), caption);
    assert.ok(endpointNote(p, "to").html.includes(caption));
    assert.equal(mapPlaceDetails(p).split(caption).length, 2);
    assert.deepEqual(routeLocation(p), before);
    for (const variation of [
      { name: name + "別館" },
      { kind: "ピン" },
      { kind: "バス停" },
      { kind: "自宅" },
      { kind: "地番" },
      { lon: lon + 1e-7 },
      { lat: lat - 1e-7 },
      { byAddress: true },
      { ref: "別地点" },
      { school: 0 },
    ])
      assert.equal(selectedCaption({ ...p, ...variation }), "");
  }
  assert.equal(selectedCaption(), "");
  const other = namedDestination("石垣市役所");
  assert.ok(other);
  assert.equal(selectedCaption(other), "");
  assert.deepEqual(endpointNote({ ...lawson, kind: "ピン" }, "from"), {
    describe: "",
    html: "",
  });
});

test("日常ルートでは選択した両端の補足を入れ替え、既存の操作名を維持", () => {
  for (const motor of [false, true])
    for (const reverse of [false, true]) {
      const origin = reverse ? upstairs : lawson,
        destination = reverse ? lawson : upstairs;
      const html = outingPage(
        { origin, destination, motor, mode: "walk" },
        undefined,
        "",
        "",
      );
      for (const [slot, buttonLabel, expected, other] of [
        ["from", "出発地", reverse ? second : first, reverse ? first : second],
        ["to", "目的地", reverse ? first : second, reverse ? second : first],
      ]) {
        const button = html
          .split('data-act="choosePoint" data-key="' + slot + '"')[1]
          .split("</button>")[0];
        assert.ok(
          button.includes('aria-label="' + buttonLabel + 'を選ぶ　ローソン"'),
        );
        assert.ok(button.includes('aria-describedby="site-' + slot + '"'));
        assert.ok(
          button.includes(
            'id="site-' +
              slot +
              '" aria-hidden="true">' +
              expected +
              "</small>",
          ),
        );
        assert.ok(!button.includes(other));
      }
    }
  const clear = outingPage({ origin: lawson, mode: "walk" }, undefined, "", "");
  assert.ok(!clear.includes("site-to"));
  assert.ok(!clear.includes(second));
  const changed = outingPage(
    {
      origin: { ...lawson, kind: "ピン" },
      destination: upstairs,
      mode: "walk",
    },
    undefined,
    "",
    "",
  );
  assert.ok(!changed.includes("site-from"));
  assert.ok(!changed.includes(first));
  assert.ok(changed.includes(second));
  // Matching a branch must not change single-item suggestions.
  assert.ok(!placeNames([lawson]).includes(first));
});

test("通学・ドライブ・地図カードは別々に説明し、座標も操作名も書き換えない", () => {
  const ids = new Set();
  for (const slot of ["from", "to", "ride-from", "ride-to", "commute"]) {
    const note = endpointNote(lawson, slot);
    assert.equal(note.describe, ' aria-describedby="site-' + slot + '"');
    assert.ok(note.html.includes(first));
    assert.ok(!note.html.includes("直線"));
    ids.add(note.describe);
  }
  assert.equal(ids.size, 5);
  const html = plannerPage({
    origin: lawson,
    mode: "walk",
    pace: 80,
    noSteps: false,
  });
  assert.ok(html.includes('data-act="origin" aria-describedby="site-commute"'));
  assert.ok(html.includes('aria-hidden="true">' + first + "</small>"));
  assert.ok(mapPlaceDetails(upstairs).includes(second));
  assert.ok(!mapPlaceDetails(upstairs).includes(first));
  assert.ok(!endpointNote(upstairs).html.includes("aria-hidden"));
});

test("保存名や同じ座標のピンを元施設に読み替えず、保存データも変えない", () => {
  const simple = putPlace([], lawson, "");
  const book = decodeBook(JSON.parse(JSON.stringify(simple)));
  const restored = bookmarked(book[0]);
  assert.equal(selectedCaption(restored), first);
  assert.equal(placeKey(restored), placeKey(lawson));
  assert.deepEqual(restored, lawson);
  assert.ok(!JSON.stringify(book).includes(first));
  for (const [point, alias] of [
    [{ ...lawson, kind: "ピン" }, "ローソン"],
    [{ ...lawson, name: "別店舗" }, "ローソン"],
    [lawson, "集合地点"],
    [lawson, "<a>別名</a>"],
  ]) {
    const stored = putPlace([], point, alias);
    const raw = JSON.stringify(stored);
    const restored = bookmarked(decodeBook(JSON.parse(raw))[0]);
    assert.equal(restored.name, alias);
    assert.equal(selectedCaption(restored), "");
    assert.ok(!mapPlaceDetails(restored).includes(first));
    assert.deepEqual(Object.keys(restored).sort(), [
      "kind",
      "lat",
      "lon",
      "name",
    ]);
    const route = outingPage(
      { origin: restored, destination: upstairs, mode: "walk" },
      undefined,
      "",
      "",
    );
    assert.ok(!route.includes(first));
    assert.ok(!route.includes("<a>別名</a>"));
    assert.equal(JSON.stringify(stored), raw);
  }
});

test("候補一覧での相対位置をルート結果に転用しない", () => {
  const p = {
    name: "うどぅん山公園",
    kind: "公園",
    lat: 26.22559,
    lon: 127.72589,
  };
  const q = { ...p, lat: 26.22638, lon: 127.72613 };
  const list = placeNames([p, q], ["南南西・直線約45m", "北北東・直線約45m"]);
  assert.ok(list.includes("南南西"));
  const result = outingPage(
    { origin: p, destination: q, mode: "walk" },
    undefined,
    "",
    "",
  );
  assert.ok(!result.includes("南南西"));
  assert.ok(!result.includes("selected-site"));
  assert.ok(!result.includes("site-from"));
  assert.ok(!result.includes("site-to"));
});
