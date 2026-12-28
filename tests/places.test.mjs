import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { addressBook, parseAddress } from "../address-search.ts";
import { includeCampuses } from "../drive/places.ts";
import { Network } from "../foot.ts";
import { findPlaces, routeLocation, landmarkPoints } from "../explore.ts";
import { areaOf } from "../map-state.ts";

const bin = (id) => readFileSync("public/" + id + ".bin");
const payload = (id) => gunzipSync(bin(id));
const index = JSON.parse(payload("addresses/index"));
const load = (id) => payload("addresses/" + id);
const lookup = addressBook(
  async () => index,
  async (id) => load(id),
);
const results = async (q) => (await lookup(parseAddress(q))).points;

test("住所の分割ファイルを照合し、全件が所属する範囲内にあることを検証", () => {
  assert.equal(new Set(index.towns.map((t) => t[0])).size, 35);
  assert.equal(index.towns.length, 1144);
  assert.ok(bin("addresses/index").length < 24000);
  const totals = [0, 0];
  for (const [i, id] of index.parts.entries()) {
    const file = bin("addresses/" + id);
    assert.ok(file.length < 400000);
    assert.equal(
      createHash("sha256").update(file).digest("hex").slice(0, 12),
      id,
    );
    const data = gunzipSync(file);
    let at = 0;
    function read() {
      let v = 0,
        s = 1;
      while (at < data.length) {
        const b = data[at++];
        v += (b & 127) * s;
        if (b < 128) return v;
        s *= 128;
      }
      assert.fail("住所ファイルが途中で切れています");
    }
    const signed = () => {
      const k = read();
      return k % 2 ? -(k + 1) / 2 : k / 2;
    };
    for (const t of index.towns
      .filter((t) => t[5] === i)
      .sort((a, b) => a[6] - b[6])) {
      assert.equal(at, t[6]);
      const end = at + t[7];
      let a = 0,
        b = 0,
        c = 0,
        x = 0,
        y = 0,
        last = [0, 0, 0];
      while (at < end) {
        const d = read();
        a += d;
        b = (d ? 0 : b) + read();
        c = read();
        if (!(
          a > 0 &&
          (a > last[0] || b > last[1] || c > last[2]) &&
          (!c || b)
        ))
          assert.fail(t[0] + t[1]);
        last = [a, b, c];
        x += signed();
        y += signed();
        const area = areaOf({ lon: x / 1e5, lat: y / 1e5 });
        if (
          area < 0 ||
          (area === 2 && t[0] !== "宮古島市") ||
          (area === 3 && !["石垣市", "竹富町"].includes(t[0]))
        )
          assert.fail(t[0] + t[1]);
        totals[t[4]]++;
      }
      assert.equal(at, end);
    }
    assert.equal(at, data.length);
  }
  assert.deepEqual(totals, [1574015, 230496]);
});

test("住所を書き分けても同じ住居表示を返し、該当しない号を地番で置き換えない", async () => {
  const forms = [
    "沖縄県那覇市泉崎1-1-1",
    "那覇市泉崎１丁目１番１号",
    "泉崎一丁目 1の1",
    "泉崎１ー１－１",
    "いずみざき1-1-1",
    "〒900-8585 那覇市泉崎1-1-1",
  ];
  for (const text of forms)
    assert.deepEqual(await results(text), [
      {
        name: "那覇市泉崎1丁目1番1号",
        kind: "住居表示",
        lon: 127.6791,
        lat: 26.21296,
      },
    ]);
  assert.equal(parseAddress("泉崎1丁目"), undefined);
  assert.equal(parseAddress("沖縄県那覇市"), undefined);
  assert.deepEqual(await results("那覇市泉崎1-1-10000"), []);
  assert.deepEqual(await results("那覇市泉崎1-1-1-7"), []);
  assert.equal(
    (await results("沖縄県中頭郡北谷町美浜９番地の１"))[0].name,
    "北谷町字美浜9-1",
  );
  assert.equal(
    (await results("北谷町美浜１丁目１番地１"))[0].name,
    "北谷町美浜1丁目1-1",
  );
  assert.equal((await results("平良西里240-1"))[0].kind, "地番");
  assert.equal((await results("石垣市美崎町1"))[0].lon, 124.15495);
  assert.deepEqual((await results("真栄里1")).map((p) => p.name).sort(), [
    "石垣市字真栄里1",
    "糸満市字真栄里1",
  ]);
  assert.deepEqual(
    (await results("糸満市真栄里1")).map((p) => p.name),
    ["糸満市字真栄里1"],
  );
});

test("住所を含まない静的ファイルだけを再試行し、同じ町の検索を重複取得しない", async () => {
  let loads = 0;
  const lookup = addressBook(
    async () => index,
    async (id) => {
      assert.match(id, /^[a-f0-9]{12}$/);
      if (++loads === 1) throw Error("offline");
      return load(id);
    },
  );
  const q = parseAddress("泉崎1-1-1");
  await assert.rejects(lookup(q), /offline/);
  const results = await Promise.all([lookup(q), lookup(q)]);
  assert.equal(loads, 2);
  assert.deepEqual(results[0], results[1]);
});

test("観光施設の別名・検索順位と高校の所在地を識別", () => {
  assert.equal(findPlaces("Churaumi Aquarium")[0].name, "沖縄美ら海水族館");
  assert.equal(findPlaces("美ら海")[0].name, "沖縄美ら海水族館");
  assert.equal(findPlaces("なはくうこう")[0].name, "那覇空港");
  assert.equal(
    findPlaces("アメリカンヴィレッジ")[0].name,
    "アメリカンビレッジ",
  );
  assert.equal(
    includeCampuses("浦添市内間３丁目２６番１号", [])[0].name,
    "浦添高校",
  );
  const poi = JSON.parse(payload("destinations"));
  assert.ok(poi.length >= 12000);
  assert.ok(
    poi.find(
      (row) => row[0] === "ジャングリア沖縄" && row[4].includes("Junglia"),
    ),
  );
  assert.ok(poi.filter((row) => row[3] === "レンタカー").length > 100);
});

test("泉崎から空港・観光地への連結を確認。車道と歩道、敷地内の未計算距離を区別", async () => {
  const start = routeLocation((await results("泉崎1-1-1"))[0]);
  const point = (name) =>
    routeLocation(landmarkPoints.find((p) => p.name === name));
  const castle = point("首里城");
  const pinned = routeLocation({ ...castle, kind: "ピン", name: "ここ" });
  assert.ok(!pinned.facility);
  for (const mode of ["walk", "car"]) {
    const net = new Network(Uint8Array.from(payload(mode + "-0")).buffer, mode);
    const r = net.route(start, castle);
    assert.equal(Math.round(r.length), mode === "car" ? 4832 : 4397);
    assert.equal(Math.round(r.gaps[1]), mode === "car" ? 121 : 48);
    assert.ok(net.route(castle, start));
    assert.equal(
      net.route(start, pinned),
      null,
      "手動で指定した点を別の街路へ自動で移さない",
    );
    for (const name of [
      "那覇空港",
      "沖縄美ら海水族館",
      "万座毛",
      "古宇利大橋",
    ]) {
      const route = net.route(start, point(name));
      assert.ok(route && route.gaps.every((d) => d <= 200), name + mode);
      if (name === "那覇空港") assert.ok(route.gaps[1] < 20);
    }
  }
});
