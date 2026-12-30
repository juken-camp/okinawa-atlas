import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { todayJST } from "../calendar.ts";
import { serviceKey } from "../arrival.ts";
import { separation } from "../commute.ts";
import { Network } from "../foot.ts";
import { routeLocation } from "../explore.ts";
import { meetingOffer, meetingPlace } from "../meeting.ts";
import { direct } from "../transit.ts";
import { busCalendar, busEdition } from "../bus-days.ts";
import { busChoice, busNotice, busSource } from "../bus-days-view.ts";
import { busJourney } from "../bus-journey.ts";
import files from "../bus-editions.json" with { type: "json" };
import registry from "../scripts/bus-providers.json" with { type: "json" };

// All calendar checks use explicit dates. Never make an automated release
// test depend on today's timetable, the CI host's time zone or a live API.
const today = "2026-12-30";
const first = "2027-01-01";
const unzip = name => gunzipSync(readFileSync("public/" + name + ".bin"));
const read = name => JSON.parse(unzip(name));
const path = area => `bus-days/${area}-${files.files[area].key}`;
const get = busCalendar(async name => read(name));
const status = async (area, day) => get(area, day, today);
const graph = area => new Network(Uint8Array.from(unzip("walk-" + area)).buffer);
const point = id => routeLocation(meetingPlace(id));
const stop = (line, i) => ({ lon: line.stops.at(i)[2], lat: line.stops.at(i)[3] });

test("4地域の配布物を検査。採用事業者・系統、停車順、形状、利用可否、日付と出典の対応を保持", async () => {
  assert.equal(busEdition, today);
  const credit = readFileSync("public/bus-days/NOTICE.txt", "utf8");
  assert.match(credit, /OTTOP/);
  assert.match(credit, /creativecommons\.org\/licenses\/by\/4\.0/);
  assert.match(credit, /改変/);
  const stats = [], agencies = new Set();
  for (const area of [0, 1, 2, 3]) {
    const { key, ...src } = read(path(area));
    const actual = createHash("sha256").update(JSON.stringify(src)).digest("hex").slice(0, 16);
    assert.equal(actual, key);
    assert.equal(key, files.files[area].key);
    const routes = new Set();
    let marks = 0;
    for (const p of src.providers) {
      agencies.add(p.id);
      const reference = registry.providers.find(s => s.id === p.id);
      assert.ok(reference && reference.area === area);
      assert.equal(p.url, reference.url);
      assert.ok(credit.includes(p.name) && credit.includes(p.url));
      assert.ok(p.end <= files.files[area].end);
    }
    for (const [i, route, label, p, d, stops] of src.lines) {
      const provider = src.providers[i];
      const record = registry.providers.find(s => s.id === provider.id);
      assert.ok(record.routes.split(",").includes(route));
      assert.doesNotMatch(label, /予約|デマンド|登校便|下校便|リムジン|\d+:\d\d/);
      routes.add(provider.id + "/" + route);
      const mask = src.days[d];
      assert.ok(mask.includes("1"));
      assert.equal(mask.length, 1 + (Date.parse(provider.end) - Date.parse(today)) / 86400000);
      const coords = [];
      let x = 0, y = 0;
      for (let j = 0; j < src.paths[p].length; j += 2) {
        x += src.paths[p][j]; y += src.paths[p][j + 1];
        if (j) assert.ok(src.paths[p][j] || src.paths[p][j + 1]);
        coords.push([x / 1e6, y / 1e6]);
      }
      let before = -1;
      for (const [name, j, lon, lat, rule] of stops) {
        assert.ok(name.length && j > before && j < coords.length);
        assert.ok(Math.hypot((coords[j][0] - lon) * 1e5, (coords[j][1] - lat) * 111000) < 45.1);
        if (rule != null) {
          assert.ok(rule === 1 || rule === 2);
          marks++;
        }
        before = j;
      }
    }
    const served = (await status(area, today)).lines;
    stats.push([routes.size, src.providers.reduce((n, p) => n + p.stops, 0), src.lines.length, served.length, marks]);
  }
  assert.equal(agencies.size, 11);
  assert.deepEqual(stats.map(r => r.slice(0, 4)), [
    [73, 1601, 130, 99], [2, 15, 3, 3], [6, 121, 24, 13], [4, 127, 11, 11],
  ]);
  assert.equal(stats.reduce((n, row) => n + row[4], 0), 128);
});

test("年末年始の公式案内。資料と合わない南城市は12月31日のみ除外し日別の理由を表示", async () => {
  const city = l => l.service.brand === "南城市 Nバス";
  const okinawa = l => l.service.brand === "沖縄バス";
  const toyo = l => l.service.brand === "東陽バス";
  const yomitan = l => l.service.brand === "読谷村";
  const oldYear = await status(0, "2026-12-31");
  assert.ok(oldYear.check.yearEnd);
  assert.ok(busNotice(oldYear.check).includes("南城市 Nバス　土日祝日ダイヤ"));
  assert.equal(oldYear.lines.filter(city).length, 0);
  const published = read(path(0));
  for (const [i,,,,d] of published.lines)
    if (published.providers[i].brand === "南城市 Nバス") assert.equal(published.days[d][1], "0");
  assert.deepEqual([okinawa,toyo,yomitan].map(f => oldYear.lines.filter(f).length), [45,7,1]);
  assert.match(oldYear.lines.find(yomitan).line, /休日南北/);
  const message = (batch, filter) => busNotice(batch.check, batch.lines.find(filter));
  assert.match(message(oldYear, okinawa), /祝日ダイヤ.*okinawabus\.com/s);
  assert.match(message(oldYear, toyo), /日祝ダイヤ.*toyo-bus\.com/s);
  const newYear = await status(0, first);
  assert.equal(newYear.lines.filter(city).length, 10);
  assert.match(message(newYear, city), /知念方面.*遅延や欠便.*nbus-nanjo\.jp/s);
  assert.match(busNotice(newYear.check), /沖縄市循環バス.*運休/);
  assert.match(message(await status(0, "2027-01-03"), okinawa), /日曜ダイヤ/);
  const regular = await status(0, "2027-01-04");
  assert.equal(regular.lines.filter(city).length, 17);
  assert.equal(regular.check.yearEnd, false);
  assert.doesNotMatch(message(regular, city), /年末年始|知念方面|運休/);
  assert.equal(regular.check.notices.length, 0);
});

test("日本時間の切り替わりと例外日。キャッシュが残っても期限後・未設定日・不正日には表示しない", async () => {
  assert.equal(todayJST(Date.parse("2026-12-29T14:59:59Z")), "2026-12-29");
  assert.equal(todayJST(Date.parse("2026-12-29T15:00:00Z")), today);
  let requests = 0;
  const cached = busCalendar(async f => { requests++; return read(f); });
  assert.equal((await cached(1, today, today)).lines.length, 3);
  for (const [day, now, state] of [
    [first, today, "none"],
    ["2027-02-01", today, "expired"],
    ["2027-02-01", "2027-02-01", "expired"],
    ["2026-12-30", first, "invalid"],
    ["2027-02-30", today, "invalid"],
    ["", today, "invalid"],
    ["2026-12-29", "2026-12-29", "invalid"],
  ]) {
    const { check, lines } = await cached(1, day, now);
    assert.equal(check.state, state);
    assert.deepEqual(lines, []);
  }
  assert.equal((await cached(1, "2027-01-31", first)).lines.length, 3);
  assert.equal(requests, 1);
  const city = line => line.service.brand === "沖縄市循環バス";
  assert.ok((await status(0, today)).lines.some(city));
  assert.equal((await status(0, first)).lines.some(city), false);
  const after = (await status(0, "2027-04-01")).lines;
  assert.ok(after.length > 0 && after.every(line => line.service.brand === "読谷村"));
  for (const area of [0, 1, 2, 3])
    assert.deepEqual((await status(area, "2027-10-01")).lines, []);
});

test("地域・版・制限の不一致に失敗した後も再取得でき、照会先は地域別の固定パスだけ", async () => {
  let requests = 0;
  const readOnce = busCalendar(async name => {
    assert.equal(name, path(1));
    const src = read(name);
    switch (requests++) {
      case 0: throw Error("offline");
      case 1: return read(path(0));
      case 2: src.edition = "2025-01-01"; break;
      case 3: src.key = "outdated"; break;
      case 4: src.lines[0][5][0][4] = 9; break;
      case 5: src.providers[0].url = "javascript:alert(1)"; break;
      case 6: src.providers[0].notices[0].url = "javascript:alert(1)"; break;
      case 7: src.days[0] = "1"; break;
    }
    return src;
  });
  for (let i = 0; i < 8; i++) {
    const { lines, check } = await readOnce(1, today, today);
    assert.equal(check.state, "unavailable");
    assert.equal(lines.length, 0);
    assert.match(busNotice(check), /資料を再取得/);
  }
  assert.equal((await readOnce(1, today, today)).check.state, "current");
  assert.equal(requests, 9);
});

test("那覇と屋慶名の両方向で事業者と系統を識別。公開場所だけの共有に日付・停留所は含めない", async () => {
  const { lines } = await status(0, today);
  const net = graph(0);
  for (const [a,b] of [["b01","b04"],["b04","b01"]]) {
    const trips = direct(lines, net, point(a), point(b));
    assert.ok(trips.length > 1);
    assert.equal(new Set(trips.map(t => t.service.key)).size, trips.length);
    const t = trips[0];
    assert.equal(t.board, meetingPlace(a).name);
    assert.equal(t.exit, meetingPlace(b).name);
    assert.ok(t.legs[0].length < 150 && t.legs[2].length < 150);
    assert.match(t.line, /沖縄バス/);
    assert.ok(t.stopProgress.every(v => v.distance > 0 && v.distance < t.legs[1].length));
    assert.match(busSource(t.service), /okinawabus\.com.*OTTOP.*CC BY 4.0/s);
  }
  const plan = { mode: "bus", origin: meetingPlace("b01"), destination: meetingPlace("b04") };
  assert.ok(meetingOffer(plan).route);
  assert.deepEqual(meetingOffer({ ...plan, busDay: first }), { to: plan.destination });
  assert.equal(meetingOffer({ ...plan, origin: meetingPlace("a04"), destination: meetingPlace("f01") }).route, undefined);
});

test("久米島空港と兼城港は快速で往復。元日の運休を反映し、日付未確認の従来資料は区別", async () => {
  const net = graph(1);
  const { lines } = await status(1, today);
  for (const [from, to] of [["a02","f02"],["f02","a02"]]) {
    const [t] = direct(lines, net, point(from), point(to));
    assert.match(t.line, /久米島町営バス 空港線快速/);
    assert.deepEqual(t.stops, ["サイプレスホテル久米島"]);
    assert.equal(t.service.end, "2027-01-31");
  }
  const { lines: closed, check } = await status(1, first);
  assert.match(busNotice(check), /元日は全便運休.*town\.kumejima/s);
  assert.deepEqual(direct(closed, net, point("a02"), point("f02")), []);
  const [old] = direct(read("bus"), net, point("a02"), point("f02"));
  assert.ok(old && !old.service);
  assert.match(busChoice(old), /地図資料/);
  assert.match(busNotice(check, old), /地図資料.*日付・運行・乗降制限は未確認/s);
});

test("同一路線で約16km離れた同名の平田原。途中乗車の次の停留所と距離は乗り場ごとに扱う", async () => {
  const { lines } = await status(0, today);
  const line = lines.find(l => l.service.key.endsWith("/840") && l.stops.length === 100);
  const net = graph(0);
  assert.ok(separation(stop(line, 41), stop(line, 91)) > 15000);
  for (const [i, next] of [[41, "伊芸"], [91, "東屋慶名"]]) {
    const [trip] = direct([line], net, stop(line,i), stop(line,i+4));
    assert.equal(trip.board, "平田原");
    assert.equal(trip.exit, line.stops[i+4][0]);
    assert.equal(trip.stops[0], next);
    assert.deepEqual(trip.stops, line.stops.slice(i+1, i+4).map(s => s[0]));
    assert.ok(busJourney(trip, 80).includes("次の停留所　" + next));
    const leg = trip.legs[1];
    const start = line.stops[i][1];
    assert.deepEqual(leg.path[0], { lon: line.path[start][0], lat: line.path[start][1] });
    const offset = line.stops[i+1][1] - start;
    const distance = leg.path.slice(1,offset+1).reduce((a,p,j) => a + separation(p,leg.path[j]), 0);
    assert.ok(Math.abs(trip.stopProgress[0].distance - distance) < .01);
    for (const change of [{ day: first },{ pattern: 999 },{ key: "different" }])
      assert.notEqual(serviceKey(trip), serviceKey({ ...trip, service: { ...trip.service, ...change } }));
  }
});

test("下地島行きで途中下車、空港発で途中乗車を提案しない。市街地からの乗車と逆方向の降車は可能", async () => {
  const net = graph(2);
  const { lines } = await status(2, today);
  const central = lines.filter(l => l.service.brand === "中央交通");
  assert.equal(central.length, 2);
  const outbound = central.find(l => l.stops[0][0] === "宮古空港");
  const from = point("a03"), port = point("f03"), to = stop(outbound, -1);
  const find = (a, b) => direct(central, net, a, b);
  assert.deepEqual(find(from, port), []);
  assert.deepEqual(find(port, from), []);
  assert.match(find(port, to)[0].board, /平良港/);
  assert.match(find(to, port)[0].exit, /平良港/);
  assert.deepEqual(find(port, to)[0].stops, outbound.stops.slice(4,-1).map(s => s[0]));
  assert.deepEqual(find(port, to)[0].stopProgress.map(s => s.restriction), [2,2]);
  for (const [a, b, rule] of [[from, to, "乗車のみ"], [to, from, "降車のみ"]]) {
    const [t] = find(a, b);
    assert.equal(t.stops.length, 5);
    assert.equal((busJourney(t, 80).match(/class="stop-rule"/g) ?? []).length, 5);
    assert.ok(busJourney(t, 80).includes(`class="stop-rule">${rule}`));
    assert.doesNotMatch(busJourney(t, 80), /[0-9]+:[0-9]+|乗車時間|data-act="drive"/);
  }
  // The large aerodrome's map reference is not a walkable boarding point.
  assert.deepEqual(find(from, { lon: 125.146841, lat: 24.824533, facility: true }), []);
});

test("新石垣空港・離島ターミナル間で経由便と途中停留所のない直行が選べる", async () => {
  const net = graph(3);
  const { lines } = await status(3, today);
  for (const [a, b] of [["a04","f01"], ["f01","a04"]]) {
    for (const noSteps of [false, true]) {
      const trips = direct(lines, net, point(a), point(b), noSteps);
      const express = trips.find(t => t.service.brand === "カリー観光");
      assert.ok(express && express.stops.length === 0);
      assert.ok(trips.some(t => t.service.brand === "東バス" && t.stops.length));
      for (const t of trips) {
        assert.ok(t.legs[0].gaps[1] <= 50 && t.legs[2].gaps[0] <= 50);
        assert.equal(t.fare, undefined);
      }
    }
  }
});
