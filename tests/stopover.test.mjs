import test from "node:test";
import assert from "node:assert/strict";
import { legPins, setTripPoint, swapTrip } from "../trip-pins.ts";
import { canStop, outingLeg, selectStopLeg, stopRoutes, stopTotal } from "../stopover.ts";
import { outingPage } from "../outing.ts";
import { miniRoute, travelResult } from "../route-view.ts";
import { meetingOffer, meetingPlace, meetingUrl } from "../meeting.ts";
import { createClock } from "../arrival.ts";
import { landmarkPoints, routeLocation, walkingPoint } from "../explore.ts";

const point = (name, lon, kind = "ピン") => ({ lon, lat: 26.21, name, kind });
const origin = point("旅の宿", 127.664),
  destination = point("噴水前", 127.683),
  stop = point("市場", 127.671),
  stopLot = { ...stop, kind: "駐車場", carExit: { lon: 127.6717, lat: 26.2103 } };
const plan = (motor = false) => ({
  daily: true, reverse: true, motor, mode: "walk", origin, destination,
  pace: 80, kph: 40, noSteps: true, clock: createClock(), trips: [], tripIndex: 0,
});
const road = ({ from, to }, length, gaps = [2, 3]) =>
  ({ route: { length, gaps, path: [from, to] } });

test("立ち寄りの入口は２地点が決まった徒歩・車だけ。直接経路と駐車場比較を維持", () => {
  const direct = plan(true);
  assert.ok(canStop(direct));
  const html = p => outingPage(p, undefined, "", "");
  assert.match(html(direct), /立ち寄り先を追加/);
  for (const p of [
    { ...direct, origin: undefined }, { ...direct, destination: undefined },
    { ...direct, via: stop }, { ...plan(), mode: "bus" }, { ...plan(), mode: "rail" },
  ]) {
    assert.equal(canStop(p), false);
    assert.doesNotMatch(html(p), /立ち寄り先を追加/);
    setTripPoint(p, "stop", stop);
    assert.equal(p.stop, undefined);
  }
  assert.match(travelResult(direct), /park-trigger/);
  setTripPoint(direct, "stop", stop);
  assert.match(html(direct), /旅の宿.*市場.*噴水前/s);
  assert.match(html(direct), /data-act="dropStop"/);
  assert.doesNotMatch(html(direct), /data-key="bus"|data-key="rail"|park-transfer/);
  assert.doesNotMatch(travelResult(direct), /park-trigger/);
  assert.match(html({ ...direct, stop: point("<test>", 127.67) }), /&lt;test&gt;/);
});

test("同じ場所に戻る立ち寄りも区間を別々に計算。車は駐車場を出るときだけ出口を使う", async () => {
  const p = { ...plan(true), destination: origin };
  setTripPoint(p, "stop", stopLot);
  const queries = [];
  p.stopRoutes = await stopRoutes(p, async request => {
    queries.push(request);
    return road(request, request.from.lon === origin.lon ? 1133 : 4728);
  });
  assert.equal(queries.length, 2);
  assert.equal(queries[0].mode, "car");
  assert.deepEqual(queries.map(q => [q.from, q.to]), [
    [routeLocation(origin), routeLocation(stopLot)],
    [routeLocation({ ...stopLot, ...stopLot.carExit }), routeLocation(origin)],
  ]);
  assert.ok(selectStopLeg(p, 0));
  assert.strictEqual(p.car, p.stopRoutes[0].route);
  assert.equal(p.walk, undefined);
  assert.deepEqual(legPins(p), ["from", "stop"]);
  assert.match(miniRoute(p), /市場/);
  assert.equal(stopTotal(p).length, 5861);
  assert.equal(stopTotal(p).minutes, 9); // Round once, not 2 + 8.
  assert.match(travelResult(p), /出口付近/);
  assert.match(travelResult(p), /この区間を地図で見る/);
  assert.ok(selectStopLeg(p, 1));
  assert.strictEqual(p.car, p.stopRoutes[1].route);
  assert.deepEqual(legPins(p), ["stop", "to"]);
  assert.match(miniRoute(p), /旅の宿/);
  assert.equal(outingLeg(p).from.lon, stopLot.carExit.lon);
  p.kph = 20;
  assert.equal(stopTotal(p).minutes, 18);
  p.busy = true;
  assert.equal(selectStopLeg(p, 0), false);
  assert.equal(p.stopIndex, 1);
});

test("徒歩の立ち寄りに駅の通路と階段回避を引き継ぎ、逆方向は必ず再検索", async () => {
  const station = landmarkPoints.find(p => p.name === "旭橋駅" && p.kind === "駅");
  const p = { ...plan(), stop: station };
  assert.notDeepEqual(walkingPoint(station), station);
  const requests = [];
  const query = async q => {
    requests.push(q);
    return road(q, 1121, [3, 85]);
  };
  p.stopRoutes = await stopRoutes(p, query);
  assert.ok(requests.every(q => q.mode === "walk" && q.noSteps && q.pace === 80));
  assert.deepEqual(requests[0].to, routeLocation(walkingPoint(station)));
  assert.deepEqual(requests[1].from, requests[0].to);
  assert.ok(selectStopLeg(p, 1));
  assert.equal(p.car, undefined);
  assert.strictEqual(p.walk, p.stopRoutes[1].route);
  assert.equal(stopTotal(p).minutes, 29);
  const html = travelResult(p);
  assert.match(html, /未計算分/);
  assert.match(html, /85 m/);
  assert.doesNotMatch(html, /出発時刻を逆算/);
  swapTrip(p);
  assert.strictEqual(p.stop, station);
  assert.equal(p.stopIndex, 0);
  p.stopRoutes = await stopRoutes(p, query);
  assert.equal(requests.length, 4);
  assert.deepEqual(requests[2].from, routeLocation(destination));
  assert.deepEqual(requests[3].to, routeLocation(origin));
});

test("片方の未接続・取得失敗・共通道路点・別地域・隣り合う同地点を成功扱いにしない", async () => {
  const p = { ...plan(), stop };
  for (const failed of [() => ({}), () => ({ error: true }), () => Promise.reject(),
    q => ({ route: { length: 0, gaps: [4, 9], path: [q.from] } })]) {
    p.stopRoutes = await stopRoutes(p, async q => q.from.lon === origin.lon ? road(q, 481) : failed(q));
    assert.equal(stopTotal(p), undefined);
    assert.ok(selectStopLeg(p, 0) && p.walk.length === 481);
    assert.match(travelResult(p), /合計を計算できません/);
    assert.ok(selectStopLeg(p, 1));
    const html = travelResult(p);
    assert.doesNotMatch(html, /route-drive/);
    assert.doesNotMatch(html, /adjustPoint" data-key="from"/);
    if (!p.error) assert.match(html, /adjustPoint" data-key="stop"/);
    else assert.match(html, /再試行/);
  }
  const remote = { ...stop, lon: 125.3, lat: 24.8 };
  const noCrossings = await stopRoutes({ ...p, stop: remote }, () => assert.fail("別地域を取得しない"));
  assert.ok(noCrossings.every(leg => leg.error.includes("同じ島")));
  const same = await stopRoutes({ ...plan(true), origin: stopLot, stop: stopLot },
    async q => road(q, 345));
  assert.match(same[0].error, /出発地と立ち寄り先/);
  assert.ok(same[1].route);
});

test("立ち寄りのときに共有できるのは公認の目的地だけ。出発地・経由地・自宅を含めない", () => {
  const a = meetingPlace("a01"), b = meetingPlace("v02");
  const base = "https://example.test/app/";
  for (const stop of [a, origin, point("秘密の住所", 127.671,"住所"), point("自宅", 127.669,"自宅")]) {
    const p = { ...plan(), origin: a, stop, destination: b };
    const offer = meetingOffer(p);
    assert.deepEqual(offer, { to: b });
    assert.equal(meetingUrl(offer, base), base + "#route/m1/v02");
    assert.equal(meetingUrl(offer, base, true), undefined);
    assert.equal(meetingOffer({ ...p, destination }), undefined);
  }
});
