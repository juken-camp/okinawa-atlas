// Run offline with the shipped pedestrian graphs. Compare the same public
// places before/after resolving a foot access point. Unchanged destinations
// on another island must not be treated as connected.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Network } from "../foot.ts";
import { routeLocation, walkingPoint } from "../explore.ts";
import { areaOf } from "../map-state.ts";
import { findMeetings, meetingPlace } from "../meeting.ts";
import { passengerPoints } from "../passenger-access.ts";
import { railway } from "../transit.ts";
import rail from "../rail.json" with { type: "json" };

const locations = findMeetings("").map(([, p]) => p);
const walk = p => routeLocation(walkingPoint(p));
function memoize(route) {
  const cache = new Map();
  return (...args) => {
    const key = JSON.stringify(args);
    if (!cache.has(key)) cache.set(key, route(...args));
    return cache.get(key);
  };
}

function checkRail(net, noSteps) {
  // Reuse the actual graph results for repeated access/egress legs.
  const cached = { routes: memoize(net.routes.bind(net)), route: memoize(net.route.bind(net)) };
  const stations = rail.stops.map((_, i) => meetingPlace("r" + String(i + 1).padStart(2, "0")));
  let count = 0;
  for (const [i, from] of stations.entries()) {
    for (const [j, to] of stations.entries()) {
      if (i === j) continue;
      const t = railway(cached, routeLocation(from), routeLocation(to), 80, noSteps);
      assert.equal(t?.board, from.name);
      assert.equal(t.exit, to.name);
      assert.deepEqual(t.fare, rail.fares[i][j]);
      assert.equal(t.legs[0].length + t.legs[2].length, 0);
      count++;
    }
  }
  const access = passengerPoints.map(({ p }) => p);
  const paths = net.routes(walk(stations[0]), access.map(walk), noSteps);
  const missing = access.filter((_, i) => !paths[i]).map(p => p.name);
  const gaps = paths.flatMap(r => r?.gaps ?? []);
  console.log({ noSteps, stationPairs: count, gates: access.length, missing, maxGap: Math.round(Math.max(...gaps)) });
  if (!noSteps) assert.deepEqual(missing, []);
}

function checkWalking(net, origin, targets, noSteps) {
  const legs = resolve => net.routes(resolve(origin), targets.map(resolve), noSteps);
  const changed = walkingPoint(origin) !== origin || targets.some(p => walkingPoint(p) !== p);
  const current = legs(walk), old = changed ? legs(routeLocation) : current;
  const count = { connected: 0, gained: 0, shorter: 0, longer: 0, lost: 0 };
  let longest;
  for (const [i, target] of targets.entries()) {
    if (current[i]) count.connected++;
    if (!!old[i] !== !!current[i]) count[current[i] ? "gained" : "lost"]++;
    if (!old[i] || !current[i]) continue;
    const change = current[i].length - old[i].length;
    if (change <= -1) count.shorter++;
    if (change >= 1) {
      count.longer++;
      if (!longest || change > longest.change) {
        longest = { name: target.name, change, old: old[i].length, now: current[i].length };
      }
    }
  }
  const worst = longest && [longest.name, Math.round(longest.old), Math.round(longest.now)];
  console.log(origin.name, noSteps ? "avoid-steps" : "normal", targets.length, count, worst ?? "");
  assert.equal(count.lost, 0);
}

for (const area of [0, 1, 2, 3]) {
  const graph = new URL("../public/walk-" + area + ".bin", import.meta.url);
  const net = new Network(Uint8Array.from(gunzipSync(readFileSync(graph))).buffer);
  const sites = locations.filter(p => areaOf(p) === area);
  const changed = sites.filter(p => walkingPoint(p) !== p);
  const airports = sites.filter(p => p.kind === "空港");
  assert.ok(airports.length && sites.length > 1);
  for (const noSteps of [false, true]) {
    // Every changed origin against every other site in its graph. Also
    // check the reverse from the terminal, and all sites in other regions.
    for (const p of changed) checkWalking(net, p, sites.filter(s => s !== p), noSteps);
    for (const p of airports) checkWalking(net, p, changed.length ? changed : sites.filter(s => s !== p), noSteps);
    if (area === 0) checkRail(net, noSteps);
  }
}
