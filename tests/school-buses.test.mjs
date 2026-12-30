import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { busCalendar } from "../bus-days.ts";
import { busNotice } from "../bus-days-view.ts";
import { createClock, resetBusTimes, serviceKey } from "../arrival.ts";
import { SchoolBuses, schoolBusIndex } from "../school-bus.ts";
import { canCompareTransit, supportsTransit } from "../compare-travel.ts";
import { blankFilter, catalog } from "../catalog.ts";
import { comparePage } from "../school-view.ts";
import { Network } from "../foot.ts";
import { direct } from "../transit.ts";
import { landmarkPoints, routeLocation, schoolPoint } from "../explore.ts";
import { meetingPlace } from "../meeting.ts";

const today = "2026-12-30", next = "2026-12-31", schoolDay = "2027-01-12";
const raw = file => gunzipSync(readFileSync("public/" + file + ".bin"));
const calendar = busCalendar(async name => JSON.parse(raw(name)));
const map = JSON.parse(raw("bus"));
const graph = area => new Network(Uint8Array.from(raw("walk-" + area)).buffer);
const school = name => catalog.find(s => s.short === name);
const from = id => routeLocation(meetingPlace(id));
const to = s => routeLocation(schoolPoint(s.index));
const table = (buses, s, mode = "travel") => comparePage(
  [s.courses[0].id], blankFilter(),
  { buses, routes: { bus: buses.routes, rail: new Map() }, walks: new Map(), pending: new Set(),
    pace: 80, noSteps: false, origin: "非公開の家", area: s.island, status: "" },
  mode,
);

test("通学・比較は4地域を対象にし、共有できるバス経路の地域は拡張しない", () => {
  assert.deepEqual([0,1,2,3].map(a => canCompareTransit("bus",a)), [true,true,true,true]);
  assert.deepEqual([0,1,2,3].map(a => supportsTransit("bus",a)), [true,true,false,false]);
  assert.deepEqual([0,1,2,3].map(a => canCompareTransit("rail",a)), [true,false,false,false]);
  for (const area of [undefined, -1, 4]) assert.equal(canCompareTransit("bus", area), false);
});

test("通学の個別と比較は乗る日ごとに再計算。前の日・別の日の遅い応答を使わない", async () => {
  const s = school("与勝"), a = from("b01"), b = to(s), net = graph(0);
  const ordinary = await calendar(0, today, today);
  const holiday = await calendar(0, next, today);
  const first = direct(ordinary.lines, net, a, b);
  const second = direct(holiday.lines, net, a, b);
  assert.match(first[0].line, /沖縄バス 777/);
  assert.match(second[0].line, /沖縄バス 27/);
  assert.equal(second.some(t => /沖縄バス 777/.test(t.line)), false);
  const buses = new SchoolBuses(next, today);
  assert.equal(buses.save(s.index, second, holiday.check), true);
  assert.equal(buses.save(s.index, first, ordinary.check), false);
  assert.equal(buses.save(s.index, first, holiday.check), false);
  assert.match(table(buses,s), /事業者資料.*沖縄バス 27.*平安名/s);
  assert.match(table(buses,s), /祝日ダイヤ/);
  // The public school address itself contains the word 平安名.
  assert.doesNotMatch(table(buses,s,"study"), /非公開の家|沖縄バス 777|compareBusDay|平安名</);
  const paper = table(buses,s,"paper");
  assert.match(paper, /バス前後の徒歩.*事業者資料.*2026-12-31.*CC BY 4.0/s);
  assert.doesNotMatch(paper, /非公開の家|那覇バスターミナル|平安名<|沖縄バス 27|compareBusDay|compareRoute/);
  assert.equal(buses.matches(next, today), true);
  assert.equal(buses.matches(next, next), false);
  assert.equal(new SchoolBuses(next, schoolDay).requested, undefined);
  assert.equal(new SchoolBuses(undefined, today).matches(undefined, next), false);
  const returnTrip = direct(ordinary.lines, net, b, a);
  assert.equal(returnTrip[0].board, "平安名");
});

test("首里高校への地図資料を維持。先の日は明示的な照会で、比較・印刷に日付未確認の経路を混ぜない", async () => {
  const s = school("首里");
  const a = routeLocation(landmarkPoints.find(p => p.name === "県庁前駅"));
  const list = direct(map, graph(0), a, to(s));
  assert.equal(list.length, 4);
  const current = new SchoolBuses(undefined, today);
  const { check } = await calendar(0, today, today);
  assert.equal(schoolBusIndex(undefined, list, check), 0);
  assert.ok(current.save(s.index, list, check));
  assert.match(busNotice(check,list[0],true), /事業者資料の候補も選べます/);
  const clock = createClock();
  const rail = serviceKey({ ...list[0], kind: "rail" });
  const bus = serviceKey(list[0]);
  for (const k of [rail,bus]) clock.services.set(k,{depart:"07:15",arrive:"07:42"});
  resetBusTimes(clock);
  assert.equal(clock.services.has(bus),false);
  assert.equal(clock.services.get(rail).depart,"07:15");
  const spring = await calendar(0, "2027-04-01", today);
  assert.match(busNotice(spring.check), /この日を含む資料は読谷村だけ/);
  assert.match(table(current,s), /地図・日付未確認.*沖銀本店前.*首里城公園入口/s);
  assert.match(table(current,s,"paper"), /バス前後の徒歩.*地図・日付未確認/s);
  assert.doesNotMatch(table(current,s,"paper"), /非公開の家|沖銀本店前|首里城公園入口|2026-12-30/);
  const future = new SchoolBuses(schoolDay,today);
  const later = await calendar(0, schoolDay, today);
  assert.equal(schoolBusIndex(schoolDay, list, later.check), -1);
  assert.ok(future.save(s.index, list, later.check));
  assert.match(table(future,s), /地図資料.*日付未確認/s);
  assert.doesNotMatch(table(future,s,"paper"), /バス前後の徒歩/);
  for (const failure of [{ state: "unavailable" }, { mapMissing: true }]) {
    assert.ok(current.save(s.index, list, { ...check, ...failure }));
    assert.equal(current.retry(s.index), true);
    assert.match(table(current,s), /直通バスを再取得/);
  }
  assert.ok(current.save(s.index, list, check));
  assert.equal(current.retry(s.index), false);
});

test("離島の通学も対象。宮古・石垣で事業者候補の往復、久米島で元日の運休と失効を区別", async () => {
  for (const [area, name, id, expected] of [
    [2,"宮古総合実業","a03",/宮古協栄バス/],
    [3,"八重山","f01",/東バス/],
  ]) {
    const s = school(name), a = from(id), b = to(s), net = graph(area);
    const { lines, check } = await calendar(area, schoolDay, today);
    const buses = new SchoolBuses(schoolDay, today);
    assert.ok(buses.save(s.index, direct(lines, net, a, b), check));
    assert.match(table(buses,s), expected);
    assert.match(table(buses,s), /事業者資料/);
    assert.match(direct(lines,net,b,a)[0].line, expected);
    const expired = await calendar(area, "2027-04-01", "2027-04-01");
    const after = new SchoolBuses(undefined,"2027-04-01");
    assert.equal(after.save(s.index, [buses.routes.get(s.index)], check), false);
    after.save(s.index, [], expired.check);
    assert.match(table(after,s), /資料の対象外/);
    assert.doesNotMatch(table(after,s,"paper"), /バス前後の徒歩/);
  }
  const s = school("久米島");
  const old = direct(map, graph(1), from("a02"), to(s));
  assert.ok(old.length);
  for (const date of ["2027-01-01","2027-02-01"]) {
    const { check } = await calendar(1, date, date);
    assert.equal(schoolBusIndex(undefined, old, check), -1);
    const buses = new SchoolBuses(undefined,date);
    buses.save(s.index, old, check);
    assert.match(table(buses,s), date === "2027-01-01" ? /元日は全便運休/ : /2027-01-31 まで/);
    assert.doesNotMatch(table(buses,s,"paper"), /バス前後の徒歩/);
  }
});
