import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { addressBook, parseAddress } from "../address-search.ts";
import { findPlaces } from "../explore.ts";
import { labelAreas } from "../address-labels.ts";
import { towns } from "../drive/street-guide.ts";
import centres from "../addresses.json" with { type: "json" };

const file = (id) => readFileSync("public/" + id + ".bin");
const bytes = (id) => gunzipSync(file(id));
const labels = JSON.parse(bytes("address-labels"));
const index = JSON.parse(bytes("addresses/index"));
const lookup = addressBook(
  async () => index,
  async (id) => bytes("addresses/" + id),
  async () => labels,
);
const result = (q) => lookup(parseAddress(q));
const alias = "1 Chōme-1-1 Izumizaki, Naha, Okinawa 900-8585, Japan";
test("県内でコピペした住所と英字の町名を照合し、郡と町を区別する", async () => {
  const samples = [
    [
      "那覇市泉崎1-1-1",
      alias,
      "1-1-1, Izumizaki, Naha-shi, Okinawa-ken, Japan",
      "1-1-1 IZUMIZAKI, NAHA CITY",
      "1-chōme-1-1 Izumizaki Naha Okinawa 900-0021 Japan",
      "〒900-0021 1-1-1 Izumizaki Naha City Okinawa",
      "900-0021, 1-1-1 Izumizaki, Naha, Okinawa, Japan",
      "Izumizaki 1-1-1, Naha-shi, Okinawa-ken",
      "Izumizaki, 1 Chome-1-1, Naha, Okinawa",
      "日本、〒９００−８５８５　沖縄県那覇市泉崎１丁目１−１",
      "Japan, 〒900-8585, 沖縄県那覇市泉崎\u200b1ー1ー1",
    ],
    [
      "北谷町美浜9-1",
      "9-1 Mihama, Chatan, Nakagami District, Okinawa 904-0115, Japan",
      "9-1 Mihama Chatan Town Nakagami District Okinawa 904-0115 Japan",
    ],
    [
      "北谷町美浜1丁目1-1",
      "1 Chome-1-1 Mihama, Chatan-chō, Nakagami-gun, Okinawa",
      "1 Chome 1-1 Mihama Chatan Cho Nakagami Gun Okinawa",
    ],
    [
      "宮古島市平良字西里240-1",
      "240-1 Hirara Nishizato, Miyakojima, Okinawa 9060012",
      "240-1 Hirara Aza Nishizato Miyakojima-shi Okinawa-ken",
      "Hirara Nishizato 240-1 Miyakojima Okinawa 9060012 Japan",
    ],
    [
      "宮古島市平良字下里1657-128",
      "1657-128 Hirara Shimozato Miyakojima City Okinawa 906-0013",
    ],
    [
      "石垣市字白保1960-104",
      "1960-104 Shiraho Ishigaki City Okinawa 907-0242 Japan",
      "1960-104, Shiraho, Ishigaki City, Okinawa, 907-0242",
    ],
    ["石垣市美崎町1", "1 Misakichō, Ishigaki-shi, Okinawa-ken"],
    [
      "南城市知念字安座真1",
      "1 Chinen Azama, Nanjō",
      "1 Chinen Aza Azama Nanjo-shi",
      "ちねんあざま1",
      "チネンアザアザマ１",
    ],
    [
      "本部町字石川424",
      "424 Ishikawa, Motobu, Kunigami District, Okinawa 905-0206, Japan",
    ],
  ];
  for (const [base, ...list] of samples) {
    const jp = await result(base);
    assert.ok(jp.points.length, base);
    for (const q of list)
      assert.deepEqual((await result(q)).points, jp.points, q);
  }
  for (const q of [
    "9-1 Mihama, Chatan, Kunigami District, Okinawa",
    "9-1 Mihama Chatan Kunigami District Okinawa",
    "1-1-1 Izumizaki Naha Okinawa 904-0115 Japan",
    "1960-104-1 Shiraho Ishigaki",
    "9-1 Mihama, Naha",
    "1-1-1 Izumizaki, Naha, Okinawa 904-0115",
    "1-1-1-99 Izumizaki, Naha",
  ]) {
    assert.equal((await result(q)).points.length, 0, q);
  }
  for (const q of [
    "1-1-1 Izumizaki, Naha Town",
    "1-1-1 Izumizaki Naha Town Okinawa",
    "1-1-1 Izumizaki Okinawa",
    "Mihama Chatan",
    "Naha Main Place",
    "Naha City Hospital Station",
    "900-0021 1-1-1 Izumizaki Naha Okinawa 904-0115",
    "1-1-1 Izumizaki, Naha, Tokyo",
    "1-1-1 Izumizaki, Okinawa",
    "1-1-1 Izumizaki, Naha, 6F",
    "1-1-1 Izumizaki",
    "26.2187,127.6754",
    "１丁目",
    "098-000-0000",
    "〒",
    "日本",
  ]) {
    assert.equal(parseAddress(q), undefined, q);
  }
});

test("郵便番号付き住所で同名町域を限定し、日英の誤入力で無関係な丁目を出さない", async () => {
  for (const [postal, reference] of [
    ["〒９０７-０００２ 真栄里1", "石垣市字真栄里1"],
    ["〒901-0362沖縄県糸満市字真栄里1", "糸満市真栄里1"],
    ["日本、〒904-0115 沖縄県中頭郡北谷町美浜9-1", "北谷町美浜9-1"],
    ["〒900-0021 那覇市いずみざき1-1-1", "那覇市泉崎1-1-1"],
    ["900-0021, 沖縄県那覇市泉崎１丁目１−１", "那覇市泉崎1-1-1"],
  ]) {
    const correct = await result(reference);
    assert.equal(correct.points.length, 1);
    assert.deepEqual(await result(postal), correct, postal);
  }
  for (const q of [
    "〒904-0115 那覇市泉崎1丁目1-1",
    "日本〒907-0002 糸満市字真栄里1",
    "〒900-0021 北谷町美浜",
    "1-1-1 Izumizaki, Naha, Okinawa 904-0115",
  ]) {
    const wrong = await result(q);
    assert.equal(wrong.points.length, 0, q);
    assert.match(wrong.message, /一致しません/);
  }
  for (const q of [
    "1-1-1 Izumizaki, Naha, Okinawa 904-0115",
    "1-1-1 Izumizaki, Naha, Tokyo",
    "1-1-1 Okinawa",
  ]) {
    assert.ok(!findPlaces(q).some((p) => p.kind === "住所"), q);
  }
  assert.deepEqual(
    (await result("〒900-0021 沖縄県那覇市泉崎一丁目")).points.map(
      (p) => p.name,
    ),
    ["那覇市泉崎一丁目"],
  );
  assert.deepEqual(
    (await result("〒900-0021")).points,
    (await result("Izumizaki, Naha")).points,
  );
  assert.deepEqual(
    (await result("〒904-0115")).points,
    (await result("Mihama, Chatan")).points,
  );
  assert.ok(
    (await result("Mihama, Chatan")).points.some((p) =>
      p.name.includes("美浜一丁目"),
    ),
  );
  assert.deepEqual(
    (await result("〒904-2162")).points.map((p) => p.name).sort(),
    ["沖縄市海邦一丁目", "沖縄市海邦二丁目", "沖縄市海邦町"].sort(),
  );
});

test("郵便番号743件は全て町名の代表点。事業所の番号や曖昧な町名から番地を作らない", async () => {
  let asked = 0;
  const nope = async () => {
    asked++;
    throw Error("unexpected address download");
  };
  const book = addressBook(nope, nope, async () => labels);
  const codes = new Set(
    labels.flatMap(([, , rows]) => rows.map((r) => r[2])).filter(Boolean),
  );
  assert.equal(codes.size, 743);
  assert.equal(new Set(centres.map((r) => r[0])).size, centres.length);
  const where = towns(JSON.parse(bytes("guide-towns")));
  for (const code of codes) {
    const q = parseAddress(code);
    const known = labelAreas(labels, q);
    const res = await book(q);
    assert.ok(res.points.length > 0 && res.points.length <= 24, code);
    assert.match(res.message, /代表点/);
    for (const p of res.points) {
      assert.equal(p.kind, "住所");
      const key = p.name
        .split("郡")
        .at(-1)
        .replace(/[一二三四五六七八九十]+丁目$/, "")
        .replace(/字/g, "");
      assert.ok(known.includes(key), p.name);
      const area = where(p);
      if (area) assert.ok(key.startsWith(area.city), p.name);
      if (
        /^宮古島市(伊良部字|平良字大神|下地字来間)|南城市大里字平良/.test(
          p.name,
        )
      )
        assert.equal(area?.city + area?.name, p.name);
    }
  }
  assert.equal(asked, 0);
  assert.deepEqual(
    (await result("〒９００‐００２１")).points.map((p) => p.name),
    ["那覇市泉崎一丁目", "那覇市泉崎二丁目"],
  );
  assert.equal((await result("〒900-8585")).points.length, 0);
});

test("英字検索は全1,144町字・丁目の先頭の番地を同じ座標で返す", async () => {
  const cache = new Map();
  const part = async (id) => {
    if (!cache.has(id)) cache.set(id, bytes("addresses/" + id));
    return cache.get(id);
  };
  const lookup = addressBook(
    async () => index,
    part,
    async () => labels,
  );
  assert.ok(file("address-labels").length < 12000);
  const cities =
    "uruma-shi yonabaru-cho nakagusuku-son kumejima-cho nakijin-son iheya-son izena-son ie-son yaese-cho kitanakagusuku-son chatan-cho nanjo-shi haebaru-cho nago-shi kadena-cho kunigami-son ogimi-son ginoza-son ginowan-shi miyakojima-shi zamami-son onna-son motobu-cho higashi-son okinawa-shi urasoe-shi tokashiki-son ishigaki-shi taketomi-cho aguni-son itoman-shi nishihara-cho yomitan-son tomigusuku-shi naha-shi kin-cho".split(
      " ",
    );
  assert.equal(labels.length, cities.length);
  assert.equal(index.towns.length, 1144);
  for (const [city, area, , chome, , i, start] of index.towns) {
    const ci = labels.findIndex(([n]) => n === city);
    const [, , rows] = labels[ci];
    const key = area.replace(/字/g, "");
    const [, words] = rows.find(([k]) => key === k);
    const v = await part(index.parts[i]);
    let at = start;
    function read() {
      let n = 0,
        unit = 1;
      for (let shift = 0; shift <= 28; shift += 7) {
        const b = v[at++];
        n += (b & 127) * unit;
        if (b < 128) return n;
        unit *= 128;
      }
      assert.fail(area);
    }
    const nums = [read(), read(), read()].filter(Boolean).join("-");
    const signed = (n) => (n % 2 ? -(n + 1) / 2 : n / 2) / 1e5;
    const x = signed(read()),
      y = signed(read());
    for (const alias of words.split(" ")) {
      const number = (chome ? chome + " Chome-" : "") + nums;
      const query = number + " " + alias + ", " + cities[ci];
      const q = parseAddress(query);
      assert.equal(q?.city, city, query);
      for (const pasted of [
        number + " " + alias + " " + cities[ci] + " Okinawa Japan",
        alias + " " + number + ", " + cities[ci] + ", Okinawa",
      ])
        assert.deepEqual(parseAddress(pasted), q, pasted);
      const points = (await lookup(q)).points;
      assert.ok(
        points.some(
          (p) => p.lon === x && p.lat === y && p.name.startsWith(city + area),
        ),
        query,
      );
    }
  }
});

test("ローマ字・郵便番号の追加辞書は必要時だけ取得し失敗から復帰。日本語は影響を受けない", async () => {
  let requests = 0;
  const book = addressBook(
    async () => index,
    async (id) => bytes("addresses/" + id),
    async () => {
      if (++requests === 1) throw Error("offline");
      return labels;
    },
  );
  const jp = await book(parseAddress("泉崎1-1-1"));
  assert.equal(requests, 0);
  await assert.rejects(book(parseAddress(alias)), /offline/);
  assert.deepEqual(await book(parseAddress("那覇市泉崎1-1-1")), jp);
  assert.deepEqual(
    await Promise.all([book(parseAddress(alias)), book(parseAddress(alias))]),
    [jp, jp],
  );
  assert.equal(requests, 2);
});

test("事業所個別番号は市町村・町字・丁目・番地の完全一致時にだけ住所を検索する", async () => {
  const offices = JSON.parse(readFileSync("office-addresses.json", "utf8"));
  assert.equal(Object.keys(offices).length, 106);
  for (const [zip, address] of Object.entries(offices)) {
    assert.match(zip, /^90[0-7][0-79]\d{3}$/);
    assert.deepEqual(labelAreas(labels, parseAddress(zip)), []);
    assert.equal((await result(zip)).points.length, 0, zip);
    const q = parseAddress(address);
    const street = await lookup(q);
    assert.equal(street.points.length, 1, address);
    const decoded = parseAddress(street.points[0].name);
    assert.deepEqual(decoded, q, address);
    assert.deepEqual(await result("〒" + zip + " " + address), street, zip);
    const [city, county, areas] = labels.find(([name]) => q.key.startsWith(name));
    const [, words] = areas.find(([town]) => city + town === q.key);
    for (const key of words.split(" "))
      assert.deepEqual(await lookup({ ...q, zip, key, city, county }), street, zip);
    assert.equal((await lookup({ ...q, zip, tail: [...q.tail, 1] })).points.length, 0, zip);
  }
  for (const [original, ...queries] of [
    [
      "宜野湾市字喜友名1076",
      "日本、〒901-2725 沖縄県宜野湾市字喜友名1076番地",
      "1076 Aza Kiyuna Ginowan City Okinawa 901-2725 Japan",
    ],
    [
      "うるま市字宮里281",
      "〒904-2293 うるま市宮里281",
      "281 Miyazato, Uruma, Okinawa 904-2293",
    ],
    [
      "浦添市西洲3丁目1-1",
      "〒901-2507 沖縄県浦添市西洲３−１−１",
      "3 Chome-1-1 Irijima Urasoe-shi Okinawa 901-2507",
    ],
    [
      "南風原町字新川118-1",
      "〒901-1193 沖縄県島尻郡南風原町字新川118-1",
      "118-1 Arakawa Haebaru-cho Shimajiri-gun Okinawa 901-1193",
    ],
  ]) {
    const numbered = await result(original);
    for (const text of queries) assert.deepEqual(await result(text), numbered, text);
  }
  for (const text of [
    "〒901-2725", "〒901-2725 喜友名1076", "〒901-2725 宜野湾市字喜友名",
    "〒901-2725 宜野湾市字喜友名1076-1", "〒901-2725 うるま市字宮里281",
    "〒904-2293 沖縄市宮里281", "281 Miyazato Nago Okinawa 904-2293",
    "〒901-2507 浦添市西洲3丁目1", "3-1-2 Irijima Urasoe 901-2507",
    "〒901-1193 中頭郡南風原町字新川118-1",
    "118-1 Arakawa Haebaru-cho Nakagami-gun Okinawa 901-1193",
    "〒903-0213 西原町字千原1",
  ]) assert.equal((await result(text)).points.length, 0, text);
});
