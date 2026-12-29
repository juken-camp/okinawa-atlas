import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  findMeetings, meetingOffer, meetingPlace, meetingUrl, readMeeting,
} from "../meeting.ts";
import {
  findPlaces, landmarkPoints, prepareSearch, schoolPoint, sourceLandmark,
} from "../explore.ts";
import { loadDistricts } from "../locality.ts";
import { areaOf } from "../map-state.ts";
import { bookmarked, putPlace } from "../place-book.ts";
import names from "../meeting-places.json" with { type: "json" };
import rail from "../rail.json" with { type: "json" };

const root = "https://local.test/map/";
const airport = meetingPlace("a01");
const castle = meetingPlace("v02");
const carPlan = {
  origin: airport, destination: castle, mode: "walk", motor: true,
};

test("待ち合わせの掲載施設だけが一意に解決し、４地域で同じ地図上の代表点に戻る", () => {
  const choices = findMeetings("");
  assert.equal(choices.length, Object.keys(names).length);
  assert.equal(new Set(choices.map(([, p]) => p)).size, 157);
  assert.equal(choices.filter(([, p]) => p.kind === "駅").length, 19);
  for (const [id, p] of choices) {
    assert.match(id, /^[afbrsvpc]\d\d$/);
    assert.equal(p.name, names[id]);
    assert.equal(findMeetings(p.name)[0][1], p);
    assert.equal(sourceLandmark(p), p);
    assert.ok(landmarkPoints.includes(p));
    assert.ok(!["病院", "学校", "道路"].includes(p.kind));
    assert.doesNotMatch(p.name, /高校|中学校|飛行場|大橋|幼稚園|クリニック/);
    const href = meetingUrl({ to: p }, root);
    assert.equal(href, root + "#route/m1/" + id);
    assert.equal(readMeeting(new URL(href).hash).to, p);
  }
  for (const [i, name] of ["那覇空港", "久米島空港", "宮古空港", "新石垣空港"].entries()) {
    const [[, p]] = findMeetings("空港", String(i), "af");
    assert.equal(p.name, name);
    assert.equal(areaOf(p), i);
    assert.ok(findMeetings("", String(i)).length >= 3);
  }
  assert.equal(findMeetings("Ｃｈｕｒａｕｍｉ Aquarium")[0][1].name, "沖縄美ら海水族館");
  assert.equal(findMeetings("なはくうこう")[0][1], airport);
  assert.equal(findMeetings("Shuri Castle")[0][1], castle);
  assert.deepEqual(findMeetings("県庁前駅", "3"), []);
});

test("発地と交通手段は明示した場合だけ。サブディレクトリを維持し検索条件と認証情報を落とす", () => {
  const base = "https://name:pass@local.test/map/index.html?query=泉崎1-1-1#compare/example";
  for (const mode of ["walk", "car", "rail", "bus"]) {
    const proposal = meetingOffer({
      ...carPlan,
      mode: mode === "car" ? "walk" : mode,
      motor: mode === "car", kph: 50, pace: 60, noSteps: true,
      clock: { there: "07:33" }, notes: "private", home: "private",
    });
    assert.equal(meetingUrl(proposal, base), root + "#route/m1/v02");
    const shared = meetingUrl(proposal, base, true);
    assert.equal(shared, root + "#route/m1/" + mode + "/a01/v02");
    const restored = readMeeting(new URL(shared).hash);
    assert.deepEqual(restored, { to: castle, route: { from: airport, mode } });
    assert.equal(meetingUrl(restored, base), root + "#route/m1/v02");
  }
  assert.equal(meetingUrl({ to: castle }, "file:///private/index.html"), undefined);
  const reversed = meetingOffer({ ...carPlan, origin: castle, destination: airport });
  assert.equal(meetingUrl(reversed, base, true), root + "#route/m1/car/v02/a01");
});

test("自宅・現在地・入力した住所やピン・呼び名・高校・医療施設は一致する座標でも共有しない", () => {
  const book = alias => bookmarked(putPlace([], airport, alias)[0]);
  for (const p of [
    ...["自宅", "現在地", "住所", "地番", "住居表示", "座標", "ピン", "学校側の指定点"]
      .map(kind => ({ ...airport, kind })),
    book(""), book("自宅の目印"), book("那覇空港"), { ...airport },
    schoolPoint(0), landmarkPoints.find(p => p.kind === "病院"),
    landmarkPoints.find(p => p.kind === "学校"),
    landmarkPoints.find(p => p.name === "嘉手納飛行場"),
  ]) {
    assert.ok(p);
    assert.equal(meetingOffer({ ...carPlan, destination: p }), undefined);
    assert.equal(meetingUrl({ to: p }, root), undefined);
    const safe = meetingOffer({ ...carPlan, origin: p });
    assert.deepEqual(safe, { to: castle });
    assert.equal(meetingUrl(safe, root), root + "#route/m1/v02");
    assert.equal(meetingUrl(safe, root, true), undefined);
    assert.equal(meetingUrl({ to: castle, route: { from: p, mode: "car" } }, root, true), undefined);
  }
  // Swapping private and public endpoints must not leave the other offer active.
  assert.equal(meetingOffer({ ...carPlan, destination: book("秘密") }), undefined);
});

test("駐車場経由・別地域・同一点を２地点検索に変えず、壊れたリンクを部分復元しない", () => {
  for (const change of [{ via: airport }, { origin: meetingPlace("a02") }, { origin: castle }]) {
    const offer = meetingOffer({ ...carPlan, ...change });
    assert.deepEqual(offer, { to: castle });
    assert.equal(meetingUrl(offer, root, true), undefined);
  }
  for (const suffix of [
    "", "m2/a01", "m1/", "m1/a0", "m1/a99", "m1/B01", "m1/xx01",
    "m1/a01?home=1", "m1/a01\n", "m1/a01/extra", "m1/#compare/school",
    "m1/a01,26.218,127.32", "m1/住居表示", "m1/泉崎1-1-1", "m1/%6101",
    "m1/walk/a01", "m1/walk/a01/a01", "m1/car/a01/a02", "m1/bus/a00/v02",
    "m1/drive/a01/v02", "m1/__proto__/a01/v02", "m1/walk/a01/v02/a02",
    "m1/rail/a01/<img src=x>", "m1/" + "0".repeat(5000),
  ]) assert.equal(readMeeting("#route/" + suffix), undefined, suffix);
  for (const mode of ["drive", "toString", "__proto__", "car/a02"]) {
    assert.equal(meetingUrl({ to: castle, route: { from: airport, mode } }, root, true), undefined);
  }
});

test("交通手段の収録地域を確認し、島にデータのない交通手段を共有しない", () => {
  for (const [a, b, mode] of [
    ["a02", "f02", "rail"], ["a03", "p08", "rail"], ["a04", "f01", "rail"],
    ["a03", "p08", "bus"], ["a04", "f01", "bus"],
  ]) {
    const from = meetingPlace(a), to = meetingPlace(b);
    const offer = meetingOffer({ origin: from, destination: to, mode });
    assert.deepEqual(offer, { to });
    assert.equal(meetingUrl(offer, root), root + "#route/m1/" + b);
    assert.equal(meetingUrl({ to, route: { from, mode } }, root, true), undefined);
    assert.equal(readMeeting("#route/m1/" + [mode, a, b].join("/")), undefined);
    assert.equal(readMeeting("#route/m1/car/" + a + "/" + b).to, to);
  }
  assert.equal(readMeeting("#route/m1/bus/a02/f02").route.mode, "bus");
});

test("ゆいレール全19駅の読みと英字を運賃表の停車地点で検索できる", () => {
  const english = [
    "Naha Airport", "Akamine", "Oroku", "Ōnoyama-kōen", "Tsubogawa", "Asahibashi",
    "Kenchō-mae", "Miebashi", "Makishi", "Asato", "Omoromachi", "Furujima",
    "Shiritsu-byōin-mae", "Gibo", "Shuri", "Ishimine", "Kyōzuka", "Urasoe Maeda", "Tedako-Uranishi",
  ];
  const kana = [
    "なはくうこう", "あかみね", "おろく", "おうのやまこうえん", "つぼがわ", "あさひばし",
    "けんちょうまえ", "みえばし", "まきし", "あさと", "おもろまち", "ふるじま", "しりつびょういんまえ",
    "ぎぼ", "しゅり", "いしみね", "きょうづか", "うらそえまえだ", "てだこうらにし",
  ];
  for (const [i, [name, , lon, lat]] of rail.stops.entries()) {
    const known = meetingPlace("r" + String(i + 1).padStart(2, "0"));
    assert.deepEqual(known, { name, lon, lat, kind: "駅" });
    for (const q of [english[i] + " Station", kana[i] + "えき"]) {
      assert.equal(findPlaces(q)[0], known, q);
      assert.equal(findMeetings(q)[0][1], known, q);
    }
  }
  for (const q of ["Kenchomae", "Kencho-mae Station", "ケンチョウマエ駅", "Yui Rail Kencho Mae"])
    assert.equal(findPlaces(q)[0], meetingPlace("r07"));
  assert.equal(findPlaces("Naha City Hospital Station")[0], meetingPlace("r13"));
  assert.equal(findPlaces("Prefectural Office Station")[0], meetingPlace("r07"));
  assert.deepEqual(findMeetings("Naha City Hospital"), []);
  assert.deepEqual(findMeetings("Prefectural Office"), []);
  for (const q of ["奥武山公園", "おうのやまこうえん", "Onoyama Park", "Ōnoyama-kōen"]) {
    assert.equal(findPlaces(q)[0], meetingPlace("p20"), q);
    assert.equal(findMeetings(q)[0][1], meetingPlace("p20"), q);
  }
  assert.equal(findPlaces("Naha Airport")[0], airport);
  assert.equal(findPlaces("Shuri Castle")[0], castle);
});

test("施設辞書の読込後も同名のレンタサイクル・バス停より目印を優先し、港の補足でも照合を保つ", async t => {
  const files = [];
  t.mock.method(globalThis, "fetch", async path => {
    files.push(path);
    if (!/^\.\/[a-z0-9-]+\.bin$/.test(path)) throw Error("unexpected path");
    return new Response(readFileSync("public/" + path));
  });
  const original = globalThis.window;
  globalThis.window = { setTimeout };
  t.after(() => {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const loaded = files.length;
  for (const [q, id] of [
    ["国際通り", "s04"], ["イオンモール沖縄ライカム", "s02"],
    ["浦添前田駅", "r18"], ["赤嶺駅", "r02"], ["名護バスターミナル", "b02"],
    ["本部港", "f04"], ["那覇港フェリーターミナル", "f06"],
    ["Kencho-mae Station", "r07"], ["けんちょうまええき", "r07"], ["Naha Airport Station", "r01"],
    ["Onoyama Park", "p20"], ["Onoyama Park Station", "r04"],
    ["Kumejima Airport", "a02"], ["宮古空港", "a03"], ["石垣港離島ターミナル", "f01"],
  ]) {
    const [point] = findPlaces(q);
    assert.equal(sourceLandmark(point), meetingPlace(id), q);
    const offer = meetingOffer({ ...carPlan, destination: point });
    assert.equal(meetingUrl(offer, root), root + "#route/m1/" + id);
  }
  assert.ok(findPlaces("浦添前田駅").some(p => p.kind === "レンタサイクル"));
  assert.ok(findPlaces("赤嶺駅").some(p => p.kind === "バス停"));
  assert.ok(!findPlaces("Naha City Hospital").some(p => p.kind === "駅"));
  for (const text of ["駅", "ゆいレール", "Yui Rail", "station"]) {
    const results = findPlaces(text);
    assert.equal(results.length, 19);
    assert.equal(findMeetings(text).length, 19);
    for (const [name] of rail.stops) assert.equal(results.filter(p => p.name === name && p.kind === "駅").length, 1);
  }
  assert.equal(findMeetings("牧志")[0][1], meetingPlace("r09"));
  for (const [q, kind] of [
    ["首里駅南口", "レンタサイクル"], ["首里駅北口", "レンタサイクル"],
    ["県庁前駅東口エレベーター前", "レンタサイクル"], ["旭橋駅 東口駅前広場", "レンタサイクル"],
    ["てだこ浦西駅パークアンドライド駐車場", "駐車場"], ["道の駅許田山側駐車場", "駐車場"],
  ]) {
    const [point] = findPlaces(q);
    assert.equal(point.name, q);
    assert.equal(point.kind, kind);
    assert.equal(meetingOffer({ ...carPlan, destination: point }), undefined);
  }
  assert.equal(findMeetings("北中城 ライカム")[0][1], meetingPlace("s02"));
  assert.equal(files.length, loaded);
});
