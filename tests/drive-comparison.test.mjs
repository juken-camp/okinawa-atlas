import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { placeTimes } from "../nearby-view.ts";
import { ridePoints } from "../drive/ride-access.ts";
import { landmarkPoints, routeLocation, schoolPoint, walkingPoint } from "../explore.ts";
import { parkIndex } from "../parking-search.ts";
import { disposeWorker } from "../session.ts";

// Keep the actual search / route coordinate conversion and worker protocol.
// Reply by hand to verify a delayed response cannot reorder a newer query.
function picker(t, anchor, reverse, mode, section) {
  const saved = { document: globalThis.document, Worker: globalThis.Worker };
  const jobs = [];
  globalThis.Worker = class {
    postMessage(msg) {
      jobs.push({ msg, reply: nearby => this.onmessage({ data: { ticket: msg.ticket, nearby } }) });
    }
    terminate() {}
  };
  const classes = { add() {}, remove() {} };
  globalThis.document = { createElement: () => ({
    append() {}, classList: classes, remove() { this.removed = true; },
  }) };
  t.after(() => {
    disposeWorker();
    for (const [key, original] of Object.entries(saved)) {
      if (original === undefined) delete globalThis[key];
      else globalThis[key] = original;
    }
  });
  const rows = [];
  const field = { value: "駐車場", isConnected: true, closest() {}, addEventListener() {} };
  const list = {
    classList: classes, querySelectorAll: () => rows,
    append(r) { rows.splice(rows.indexOf(r), 1); rows.push(r); },
  };
  const button = {
    querySelector: () => ({}),
    getAttribute(k) { return this[k]; },
    setAttribute(k, v) { this[k] = v; },
  };
  const notice = {};
  const panel = {
    hidden: true, isConnected: true, closest: () => ({ open: true }),
    querySelector: q => q === "button" ? button : notice,
  };
  const show = placeTimes(field, list, panel, anchor, reverse,
    { mode, pace: 70, kph: 40, noSteps: true }, section);
  function fill(points) {
    rows.length = 0;
    points.forEach((_, i) => rows.push({
      i, children: [{}, { append() {} }],
      querySelector(q) { if (q === ".near-time") return this.badge; },
      insertBefore(el) { this.badge = el; },
    }));
    show(points);
  }
  return { show, fill, field, rows, panel, button, jobs, notice };
}

for (const mode of ["walk", "car"]) {
  for (const reverse of [false, true]) {
    test("ドライブの候補比較と決定時の発着点が一致 " + mode + (reverse ? " 出発地" : " 目的地"), async t => {
      const station = landmarkPoints.find(p => p.name === "那覇空港駅");
      const parking = JSON.parse(gunzipSync(readFileSync("public/parking-access.bin")));
      const lot = parkIndex([], parking).sites.find(s => s.label === "那覇空港P1駐車場").point;
      assert.notEqual(walkingPoint(station), station);
      assert.ok(lot.carExit);
      const [origin, destination] = mode === "walk" ? [station, lot] : [lot, station];
      const fixed = reverse ? destination : origin;
      const other = reverse ? origin : destination;
      const { fill, field, rows, panel, button, jobs } = picker(t, fixed, reverse, mode);
      const points = [other, schoolPoint(0)];
      fill(points);
      assert.equal(panel.hidden, false);
      assert.equal(jobs.length, 0);
      assert.equal(button["aria-label"],
        (mode === "car" ? "車の時間で比較" : "徒歩時間で比較") +
        "（" + fixed.name + (reverse ? "まで" : "から") + "）");
      button.onclick();
      button.onclick();
      assert.equal(jobs.length, 1);
      const { msg } = jobs[0];
      assert.equal(msg.mode, "nearby");
      assert.equal(msg.motor, mode === "car");
      assert.equal(msg.noSteps, true);
      assert.equal(msg.reverse, reverse);
      for (const [i, p] of points.entries()) {
        const { from, to } = ridePoints(mode, reverse ? [p, fixed] : [fixed, p], {});
        assert.deepEqual(msg.from, routeLocation(reverse ? to : from));
        assert.deepEqual(msg.targets[i], routeLocation(reverse ? from : to));
      }
      const values = [{ length: 1200, gaps: [0, 0] }, { length: 600, gaps: [0, 0] }];
      jobs[0].reply(values);
      await Promise.resolve();
      assert.deepEqual(rows.map(r => r.i), [1, 0]);
      assert.ok(rows[0].badge.innerHTML.includes(mode === "car" ? "車 約1分" : "徒歩 約9分"));
      button.onclick();
      assert.deepEqual(rows.map(r => r.i), [0, 1]);
      assert.ok(rows.every(r => r.badge.removed));
      field.value = "地域の施設";
      fill(points);
      button.onclick();
      field.value = "高校";
      fill(points.slice(1));
      jobs[1].reply(values);
      await Promise.resolve();
      assert.deepEqual(rows.map(r => r.i), [0]);
      assert.equal(rows[0].badge, undefined);
      assert.equal(button["aria-pressed"], "false");
    });
  }
}

test("反対側の未設定、バス、同じ駅出入口に比較を出さない", t => {
  const station = landmarkPoints.find(p => p.name === "那覇空港駅");
  assert.equal(placeTimes(null, null, null, undefined, false, { mode: "car" }), undefined);
  assert.equal(placeTimes(null, null, null, station, false, { mode: "bus" }), undefined);
  const { fill, panel } = picker(t, walkingPoint(station), false, "walk");
  fill([station]);
  assert.equal(panel.hidden, true);
});

for (const mode of ["car", "walk"]) {
  for (const reverse of [false, true]) {
    test(`立ち寄り先と同じ地点に入出庫や通路の移動時間を付けない ${mode} ${reverse ? "まで" : "から"}`, async t => {
      const stop = mode === "walk"
        ? landmarkPoints.find(p => p.name === "旭橋駅" && p.kind === "駅")
        : { name: "駐車場", kind: "駐車場", lon: 127.651852, lat: 26.206846,
            carExit: { lon: 127.651599, lat: 26.206837 } };
      const same = mode === "car" ? stop : { ...stop, name: "保存ピン", kind: "ピン" };
      const other = schoolPoint(1);
      const { panel, fill, button, jobs, rows } = picker(t, stop, reverse, mode, "立ち寄り先");
      fill([same, other]);
      button.onclick();
      assert.equal(jobs.length, 1);
      assert.deepEqual(jobs[0].msg.targets, [routeLocation(other)]);
      jobs[0].reply([{ length: 600, gaps: [0, 0] }]);
      await Promise.resolve();
      assert.deepEqual(rows.map(r => r.i), [1, 0]);
      assert.match(rows[0].badge.innerHTML, /600 m/);
      assert.equal(rows[1].badge.textContent, "同じ地点");
      fill([same]);
      assert.equal(panel.hidden, true);
      assert.equal(jobs.length, 1);
    });
  }
}
