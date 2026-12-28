import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { mappedStops, stopSites } from "../drive/stop-placements.ts";
import { BRIDGE, NO_WALK } from "../drive/street-profile.ts";

const ox = -29530,
  oz = 23812;
const path = Array.from({ length: 31 }, (_, i) => ({
  x: i * 3,
  z: 0,
  m: i * 3,
}));
const row = (x, left, name = "松山") => ({ name, x: ox + x, z: oz - left });
const sites = (rows, changes = {}, obstructed = () => false, segment = path) =>
  stopSites(
    rows,
    ox,
    oz,
    segment,
    (m) => ({
      x: m,
      z: 0,
      dx: 1,
      dz: 0,
      w: 7,
      under: 0,
      tags: 0,
      offset: 1.6,
      junction: 0,
      crossing: 20,
      ...(typeof changes === "function" ? changes(m) : changes),
    }),
    obstructed,
  );

test("use name-bearing local OSM points, not bus line shapes, labels or history", () => {
  const rows = JSON.parse(gunzipSync(readFileSync("public/places.bin")));
  const points = rows.map(([name, lon, lat, kind]) => ({
    name,
    lon,
    lat,
    kind,
  }));
  points.push(
    { kind: "地名", name: "停留所", lon: 127.7, lat: 26.2 },
    { name: "", kind: "バス停", lon: 127.7, lat: 26.2 },
  );
  const stops = mappedStops(points);
  assert.equal(
    stops.length,
    rows.filter((r) => r[3] === "バス停" && r[0].trim()).length,
  );
  assert.ok(
    stops.some(
      (p) =>
        p.name === "久米孔子廟前" &&
        Math.abs(p.x + 29491) < 3 &&
        Math.abs(p.z - 23821) < 4,
    ),
  );
  assert.ok(stops.some((p) => p.name === "久米島高校前"));
});
test("project stably in local metres, preserve boarding side and lateral error budget", () => {
  const marker = row(21.1, 4.81);
  const [same, opposite] = sites([marker, row(25, -4.875), row(25.4, -4.6)]);
  assert.ok(Math.abs(same.station - 21.1) < 0.001 && same.moved < 0.001);
  assert.ok(Math.abs(same.left - 4.81) < 1e-6);
  assert.equal(opposite.left, -4.875);
  const reversed = sites(
    [marker],
    (m) => ({ x: 90 - m, dx: -1 }),
    () => false,
    path.map((p) => ({ ...p, x: 90 - p.x })),
  )[0];
  assert.ok(Math.abs(reversed.left + same.left) < 1e-6);
  assert.equal(reversed.z, same.z);
  for (const x of [-1, 0, 0.9, 1.2, -2, 6.8, 9])
    assert.equal(sites([row(21, x)]).length, 0);
  for (const x of [-3.4, 3.3, 4, 5.8, -6.3]) {
    const p = sites([row(21, x)])[0];
    assert.ok(
      p.moved <= 1.45 &&
        Math.sign(p.left) === Math.sign(x) &&
        Math.abs(p.left) >= 4.73,
    );
  }
});
test("avoid bridges, tunnels, crossings, narrow bends, obstacles and endpoints", () => {
  const r = [row(42, 4.4)];
  assert.equal(sites(r).length, 1);
  for (const options of [
    { tags: BRIDGE },
    { tags: NO_WALK },
    { under: 1 },
    { junction: 1 },
    { crossing: -2 },
    (m) => (m < 41 ? { junction: 1 } : {}),
    (m) => (m > 43 ? { dx: 0.7, dz: 0.7 } : {}),
  ])
    assert.equal(sites(r, options).length, 0);
  assert.equal(sites(r, {}, () => true).length, 0);
  assert.equal(
    sites([row(1, 4.4), row(89, 4.4), row(38, 9), row(222, 4.4)]).length,
    0,
  );
  assert.equal(sites(r, {}, () => false, []).length, 0);
});
test("footpath centreline differs from road centreline and leaves the camera a clear path", () => {
  const [a] = sites([row(41, -1.58)], { w: 2, offset: 0 });
  assert.ok(a.moved < 0.01);
  const [b] = sites([row(41, 4.38)], { offset: 4.33 });
  assert.ok(Math.abs(b.left - 4.33) >= 0.83);
  assert.equal(sites([row(41, -1.58)], { w: 8, offset: 4.83 }).length, 0);
  const many = Array.from({ length: 10 }, (_, i) =>
    row(32 + i * 5, -4.58, "同名"),
  );
  const list = sites(many);
  assert.equal(list.length, 6);
  assert.equal(list.at(-1).station, 57);
});

test("the base of a stop must not occupy the tactile strip", () => {
  for (const side of [-1, 1]) {
    const [p] = sites([row(35, side * 4.23)], { w: 8 });
    assert.ok(Math.abs(p.left) - 0.28 - 4 > 0.84);
    assert.ok(p.moved <= 1.45);
  }
});
