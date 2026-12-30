import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { namedDestination, reviewedDestination, sameDestination } from "../destination-names.ts";
import { findPlaces, landmarkAliases, prepareSearch, sourceLandmark } from "../explore.ts";
import { loadDistricts } from "../locality.ts";
import { meetingPlace } from "../meeting.ts";
import { parentPlace } from "../passenger-access.ts";

const naha = meetingPlace("a01");
const ishigaki = meetingPlace("a04");
test("施設の別表記は読込前にも別の設備や他島のホテルに置き換えない", async () => {
  const { findPlaces: initial } = await import("../explore.ts?beforeVenueInputs");
  assert.deepEqual(initial("ヒルトン沖縄宮古島リゾート", naha), []);
  assert.deepEqual(initial("識名園", ishigaki), []);
  assert.equal(initial("ナハ空港", ishigaki)[0]?.name, "那覇空港");
  assert.equal(initial("ナハ空港駅", ishigaki)[0]?.kind, "駅");
  assert.equal(initial("イシガキ空港", naha)[0]?.name, "新石垣空港");
});

test("空港・公共施設・宿泊施設は地点そのものと出入口や同名の別候補を区別", async t => {
  const old = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  const requests = [];
  t.mock.method(globalThis, "fetch", async path => {
    assert.match(path, /^\.\/[a-z0-9-]+\.bin$/);
    requests.push(path);
    return new Response(readFileSync("public/" + path));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const loaded = requests.length;
  for (const [name, ...queries] of [
    ["那覇空港", "ナハ空港", "那覇くうこう"],
    ["宮古空港", "ミヤコ島空港", "ミヤコジマ空港", "宮古島くうこう"],
    ["新石垣空港", "イシガキ島空港", "イシガキ空港", "新イシガキ空港", "イシガキジマ空港"],
    ["下地島空港", "ミヤコシモジシマ空港"],
    ["本部港", "モトブ港"], ["座間味港フェリーターミナル", "ざまみ港"],
    ["石垣港離島ターミナル", "イシガキ港離島ターミナル"],
    ["沖縄県立中部病院", "沖縄県立中部びょういん"],
    ["那覇市立病院", "ナハ市立病院"], ["沖縄県庁", "オキナワ県庁"],
    ["沖縄美ら海水族館", "美ら海すいぞくかん", "沖縄ちゅらうみ水族館"],
    ["イオンモール沖縄ライカム", "イオンモールオキナワライカム"],
    ["首里城公園", "しゅりじょうこうえん"], ["識名園", "識名園", "シキナエン"],
    ["DMMかりゆし水族館", "ディーエムエムかりゆし水族館"],
    ["沖縄こどもの国", "沖縄子供の国"], ["古宇利大橋", "こうり大橋"],
    ["道の駅許田", "道の駅きょだ"], ["川平湾", "カビラ湾"],
    ["ホテル日航アリビラ", "ホテルニッコウアリビラ"],
    ["ヒルトン沖縄北谷リゾート", "Hilton Okinawa Chatan Resort"],
    ["Hilton Okinawa Miyako Island Resort", "ヒルトン沖縄宮古島リゾート"],
    ["Hilton Okinawa Sesoko Resort", "ヒルトン沖縄瀬底リゾート"],
    ["ダブルツリー・バイ・ヒルトン那覇", "ダブルツリーbyヒルトン那覇", "DoubleTree by Hilton Naha"],
    ["ダブルツリー by ヒルトンホテル那覇首里城", "DoubleTree by Hilton Naha Shuri Castle"],
    ["ホテルモントレ沖縄 スパリゾート", "ホテルモントレ沖縄スパ＆リゾート", "Hotel Monterey Okinawa Spa and Resort"],
    ["琉球ホテル&リゾート 名城ビーチ", "琉球ホテルアンドリゾート名城ビーチ", "Ryukyu Hotel and Resort Nashiro Beach"],
  ]) {
    for (const query of queries) for (const origin of [naha, ishigaki]) {
      const first = findPlaces(query, origin)[0];
      assert.equal(first?.name, name, query);
      const site = namedDestination(query);
      assert.ok(site, query);
      assert.equal(reviewedDestination(first), site, query);
      if (site.kind === "宿泊") {
        assert.equal(landmarkAliases({ ...first, kind: "バス停" }), "");
        assert.equal(landmarkAliases({ ...first, lon: first.lon + 0.00001 }), "");
      }
    }
  }
  for (const origin of [naha, ishigaki]) {
    const airports = findPlaces("空港", origin);
    for (const q of ["Okinawa Airport", "沖縄空港", "沖縄県 空港", "オキナワのクウコウ"])
      assert.deepEqual(findPlaces(q, origin), airports, q);
    assert.deepEqual(findPlaces("沖縄県那覇市 ホテル", origin), findPlaces("那覇市 ホテル", origin));
  }
  for (const [q, kind] of [
    ["ナハ空港駅", "駅"], ["那覇くうこう駅", "駅"], ["那覇市立病院前駅", "駅"],
    ["那覇市立病院前", "バス停"], ["識名園 レンタサイクル", "レンタサイクル"],
    ["ホテルモントレ沖縄スパ＆リゾート バス停", "バス停"], ["石垣空港 バス停", "バス停"],
    ["とまり港", "港"], ["ナハ港", "港"],
  ]) assert.equal(findPlaces(q, ishigaki)[0]?.kind, kind, q);
  for (const [q, name] of [
    ["那覇空港1階2番入口", "那覇空港 国内線 1階 2番出入口"],
    ["那覇空港２階３番出入口", "那覇空港 国内線 2階 3番出入口"],
    ["那覇空港国内線 2階3番出口", "那覇空港 国内線 2階 3番出入口"],
    ["那覇空港国際線3階11番", "那覇空港 国際線側 3階 11番出入口"],
  ]) {
    const door = findPlaces(q, ishigaki)[0];
    assert.equal(door?.name, name, q);
    assert.equal(parentPlace(door), "那覇空港");
  }
  for (const q of ["那覇空港国際線2階3番出入口", "那覇空港2階3番ゲート", "那覇空港2階11番出入口"])
    assert.equal(findPlaces(q).some(p => parentPlace(p) === "那覇空港"), false, q);

  for (const id of ["c17", "s05", "s33", "s34"]) {
    const selected = meetingPlace(id);
    const hits = findPlaces(selected.name, ishigaki).filter(p =>
      p.name === selected.name && p.kind === selected.kind);
    assert.equal(hits.length, 1, selected.name);
    assert.equal(sourceLandmark(hits[0]), selected);
  }
  const office = meetingPlace("c17");
  const copy = { ...office, lon: 124.18457, lat: 24.34451 };
  assert.ok(sameDestination(office, copy));
  assert.ok(!sameDestination(office, { ...copy, lon: copy.lon + 0.00001 }));
  assert.ok(!sameDestination(office, { ...copy, kind: "バス停" }));
  assert.ok(!sameDestination(office, { ...copy, name: "石垣市役所水道部" }));
  assert.equal(findPlaces("石垣市役所水道部")[0]?.name, "石垣市役所水道部");
  assert.ok(findPlaces("東横イン").filter(p => p.kind === "宿泊").length >= 4);
  assert.equal(requests.length, loaded);
});
