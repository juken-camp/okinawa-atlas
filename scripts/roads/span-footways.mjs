// node scripts/roads/span-footways.mjs > drive/roads/span-footways.json
// OSM © OpenStreetMap contributors. Candidate pairs from the same extract
// as the local network. Each footway is explicitly bridge=yes, layer=1;
// the bridge register confirms a sidewalk on this side. Do not match
// parallel paths by their distance to the road alone.
import { Network, footpath, structure } from "../../foot.ts";
import { readRoadIndex } from "../../walk-info.ts";
import { project } from "./courses.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";

// Road way, footway way, network area, vertex count, endpoints
// in millionths of a degree. Follow engineering station order.
const sources = [
  [416330687, 1137988004, 0, 4, [127880551, 26650366], [127873086, 26648740]],
  [64181932, 1060260551, 0, 27, [128021668, 26694584], [128012816, 26678710]],
  [481271028, 1123055548, 0, 3, [127956929, 26328875], [127955175, 26336797]],
  [743286959, 1196396535, 0, 2, [127917548, 26331546], [127914730, 26331554]],
  [743286960, 1196396566, 0, 2, [127914725, 26331750], [127917533, 26331740]],
  [660728463, 1196396507, 0, 2, [127940205, 26336112], [127939426, 26335529]],
  [660728468, 1196396522, 0, 2, [127939287, 26335677], [127940059, 26336258]],
  [168599927, 1135091056, 2, 2, [125270807, 24730197], [125257350, 24721155]],
];
const bridges = new Map();
for (const file of readdirSync("public/roads/b2")) {
  const page = JSON.parse(gunzipSync(readFileSync("public/roads/b2/" + file)));
  for (const b of page[3]) bridges.set(b.way, b);
}
const blob = (file) =>
  Uint8Array.from(gunzipSync(readFileSync("public/" + file + ".bin"))).buffer;
const fixed = (v) => Math.round(v * 1000) / 1000;
const point = ([x, z]) => ({ lon: x / 1e6, lat: z / 1e6 });
function align(bridge, p) {
  let low = Infinity,
    position;
  const line = bridge.line;
  for (let j = 1; j < line.length; j++) {
    const [a, b, start] = line[j - 1],
      [x, z, end] = line[j];
    const u = x - a,
      v = z - b,
      n = u * u + v * v;
    const dx = p[0] - a,
      dz = p[1] - b;
    const t = (dx * u + dz * v) / n;
    const f = Math.max(0, Math.min(1, t));
    const d = Math.hypot(dx - u * f, dz - v * f);
    if (d >= low) continue;
    const side = ((dx * v - dz * u) * 69) / (128 * Math.sqrt(n));
    const k = (t < 0 && j === 1) || (t > 1 && j + 1 === line.length) ? t : f;
    position = [start + k * (end - start), side];
    low = d;
  }
  return position;
}
let net, notes, last;
const walks = [];
// Terminal trips also need the verified, dry approach of this walking
// edge. Stop at the first junction. These knots identify a route and
// never extend the deck, the legal footway or the road graph.
function approach(pair, origin, m, extended) {
  // Keep a second observation on the very same footway while
  // it is still a unique, ordinary dry link. Stop at the first fork.
  const reach = extended ? 64 : 30;
  let a = -1;
  for (let i = 0; i < net.n; i++) {
    if (net.xy[2 * i] !== pair[0] || net.xy[2 * i + 1] !== pair[1]) continue;
    assert.equal(a, -1);
    a = i;
  }
  assert.ok(a >= 0);
  const chain = [];
  if (m > 0) chain.push([origin[0], origin[1], 0]);
  const p = project(net.coord(a));
  chain.push([fixed(p.x * 128), fixed(p.z * 128), fixed(m)]);
  let prev = -1;
  for (let j = 0; j < (extended ? 12 : 5) && m < reach; j++) {
    if (net.offsets[a + 1] - net.offsets[a] !== 2) break;
    let k = net.offsets[a];
    const behind = (i) =>
      prev === -1
        ? net.attributes[i] === (footpath | structure)
        : net.edges[i] === prev;
    if (behind(k) === behind(k + 1)) break;
    if (behind(k)) k++;
    if (net.attributes[k] !== footpath) break;
    const b = net.edges[k],
      q = project(net.coord(b));
    const from = project(net.coord(a)),
      length = q.distanceTo(from) * 69;
    if (length < 0.1) break;
    const d = Math.min(length, reach - m);
    // Preserve the original cut for shorter approaches.
    if (extended && m < 48 && m + d > 48) {
      const cut = from.clone().lerp(q, (48 - m) / length);
      chain.push([fixed(cut.x * 128), fixed(cut.z * 128), 48]);
    }
    const r = from.lerp(q, d / length);
    chain.push([fixed(r.x * 128), fixed(r.z * 128), fixed((m += d))]);
    prev = a;
    a = b;
  }
  return chain;
}
for (const [road, way, area, count, first, lastPoint] of sources) {
  if (last !== area) {
    last = area;
    net = new Network(blob("walk-" + area));
    notes = await readRoadIndex(blob("walk-info-" + area), net);
  }
  const route = net.route(point(first), point(lastPoint));
  const attrs = notes(route.refs);
  const points = [];
  for (let i = 0; i < route.path.length; i++) {
    const { x, z } = project(route.path[i]);
    const q = [fixed(x * 128), fixed(z * 128)];
    const p = points.at(-1);
    if (p && Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.8) continue;
    if (p) {
      assert.equal(attrs[i - 1].flags & 15, 1);
      assert.equal(net.attributes[route.refs[i - 1]], footpath | structure);
    }
    points.push(q);
  }
  assert.equal(points.length, count, JSON.stringify({ road, points }));
  const span = bridges.get(road);
  const [width, l, r, L, R] = span.section,
    total = span.line.at(-1)[2];
  const side = L ? 1 : -1;
  assert.ok(!span.bearings && !!L !== !!R);
  const inner = width / 2 + (L ? l : r),
    outer = inner + (L || R);
  const line = [];
  let gap = 1e6,
    m0,
    m1;
  for (const q of points) {
    const [station] = align(span, q);
    line.push([...q, fixed(station)]);
  }
  assert.ok(Math.abs(line[0][2]) < 10 && Math.abs(line.at(-1)[2] - total) < 10);
  for (let i = 1; i < line.length; i++) {
    const [x, z, a] = line[i - 1],
      [u, v, b] = line[i],
      run = (Math.hypot(u - x, v - z) * 69) / 128;
    assert.ok(
      Math.abs((b - a) / run - 1) < 0.1,
      JSON.stringify({ road, a, b, run }),
    );
    for (let k = 0; k <= Math.ceil(run); k++) {
      const t = k / Math.ceil(run);
      const [m, d] = align(span, [x + (u - x) * t, z + (v - z) * t]);
      const offset = side * d;
      gap = Math.min(gap, offset - inner, outer - offset);
      m0 = Math.min(m0 ?? 1e8, offset);
      m1 = Math.max(m1 ?? -1e8, offset);
    }
  }
  console.error(
    road,
    "m",
    line[0][2],
    line.at(-1)[2],
    "range",
    fixed(m0),
    fixed(m1),
    "gap",
    fixed(gap),
  );
  assert.ok(gap > 0.2, JSON.stringify({ road, gap }));
  const low = -line[0][2],
    high = line.at(-1)[2] - total;
  // Clip to the registered roadway. The land-side extension is an
  // ordinary approach, not part of the measured span.
  for (const [i, k, t] of [
    [0, 1, 0],
    [count - 1, count - 2, total],
  ]) {
    const [x, z, a] = line[i],
      [u, v, b] = line[k];
    const f = (t - a) / (b - a);
    if (f <= 0) continue;
    assert.ok(f < 1);
    line[i] = [fixed(x + f * (u - x)), fixed(z + f * (v - z)), t];
  }
  const ends = [
    approach(first, line[0], low),
    approach(lastPoint, line.at(-1), high),
  ];
  // Keep the original cuts byte-for-byte. Using a longer last
  // segment for a landing would change its interpolated grade.
  const wings = [
    approach(first, line[0], low, true),
    approach(lastPoint, line.at(-1), high, true),
  ];
  walks.push({
    road,
    way,
    axis: span.line,
    section: span.section,
    line,
    ends,
    wings,
  });
}
assert.equal(walks.length, sources.length);
console.log(JSON.stringify(walks));
