import type { BufferAttribute, InterleavedBufferAttribute } from "three";
import { laneReach } from "./journey-camera.ts";

type Plan = { x: number; z: number };
type Path = {
  at: (t: number) => Plan;
  length: number;
  meanYaw?: (center: number, radius: number) => number;
};
type Offset = BufferAttribute | InterleavedBufferAttribute;
type Link = { a: number; b: number; score: number };
const metres = 69;
// Quarter-metre samples. Blend speeds over 6 m either side. Include the
// full reach of competing links so a patch boundary cannot move a corner.
const span = 24, loop = 46, pad = span + 2 * loop + 3, block = 96;

function build(path: Path, offsets: Offset, n: number, k: number, drive: boolean) {
  const padding = drive ? pad + 4 : pad;
  const start = Math.max(0, k - padding), end = Math.min(n, k + block + padding);
  const count = end - start + 1, sections = offsets.count / 2 - 1;
  const x = new Float64Array(count), z = new Float64Array(count);
  const cx = new Float64Array(count), cz = new Float64Array(count);
  const travel = new Float64Array(count), reverse = new Float64Array(count);
  const strength = new Float64Array(count), bias = new Float64Array(count);
  const ds = path.length / n, delta = laneReach / path.length;
  let active = false;

  // Reconstruct the observer's line before gait sway. A normal offset
  // alone reverses direction on the inside of a tight street corner.
  for (let j = 0; j < count; j++) {
    const t = (start + j) / n, p = path.at(t);
    const a = path.at(Math.max(0, t - delta)), b = path.at(Math.min(1, t + delta));
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const station = t * sections, i = Math.floor(station);
    const u = offsets.getX(2 * i), v = offsets.getX(2 * Math.ceil(station));
    const side = u + (v - u) * (station - i);
    if (!(len > 1e-7 && Math.abs(side) <= 10 && Number.isFinite(p.x + p.z + len)))
      return;
    cx[j] = p.x * metres;
    cz[j] = p.z * metres;
    x[j] = cx[j] + dz * side / len;
    z[j] = cz[j] - dx * side / len;
    if (!j) continue;
    const vx = (x[j] - x[j - 1]) / ds, vz = (z[j] - z[j - 1]) / ds;
    const speed = Math.hypot(vx, vz), along = (vx * dx + vz * dz) / len;
    travel[j] = travel[j - 1] + speed * ds;
    bias[j] = Math.max(0, 0.15 - along) * ds;
    reverse[j] = reverse[j - 1] + bias[j];
    const amount = Math.max(speed - 1, 1 - along);
    if (amount < 0.78) continue;
    strength[j] = Math.min(1, (amount - 0.78) / 0.21);
    active = true;
  }
  if (!active && !drive) return;

  // Some inner loops stop just short of crossing when the sidewalk
  // changes width. Prefer short, forward links where the eye stalls
  // or reverses but the centre line itself makes substantial progress.
  const rawX = active ? x.slice() : x, rawZ = active ? z.slice() : z;
  if (reverse[count - 1] > 0.008) {
    const pairs = new Array<Link>(count);
    for (let a = 0; a + 2 < count; a++) {
      const max = Math.min(a + loop, count - 1);
      if (reverse[max] - reverse[a] < 0.008) continue;
      for (let b = a + 2; b <= max; b++) {
        if (reverse[b] - reverse[a] < 0.008) continue;
        const ux = x[b] - x[a], uz = z[b] - z[a];
        const gap = Math.hypot(ux, uz), len = travel[b] - travel[a];
        if (gap > 1.65 || gap > len * 0.53) continue;
        const dx = cx[b] - cx[a], dz = cz[b] - cz[a], chord = Math.hypot(dx, dz);
        if (chord < 0.36 * (b - a) * ds) continue;
        const dot = (ux * dx + uz * dz) / chord;
        if (dot < -0.18) continue;
        // A footpath can narrow before it turns. Even a very short kink
        // may retrace part of the previous step as the offset disappears.
        const retreat = Math.min(1, reverse[b] - reverse[a]);
        const score = len - 2.12 * gap + 0.25 * dot + retreat;
        if (score <= 0.08) continue;
        const pair = { a, b, score };
        for (let j = a + 1; j < b; j++) {
          if (!pairs[j] || pairs[j].score < score) pairs[j] = pair;
        }
      }
    }
    // Do not splice together fractions of two competing links.
    for (let i = 1; i + 1 < count; i++) {
      const pair = pairs[i];
      if (!pair || i !== pair.a + 1) continue;
      const { a, b } = pair;
      let j = i;
      while (j < b && pairs[j] === pair) j++;
      if (j < b) continue;
      for (j = i; j < b; j++) {
        const f = (j - a) / (b - a);
        x[j] = x[a] + (x[b] - x[a]) * f;
        z[j] = z[a] + (z[b] - z[a]) * f;
        strength[j] = 1;
      }
      bias.fill(0, a + 1, b + 1);
      i = b - 1;
    }
  }

  // If a lane ends just as the walk turns, let the eye finish the
  // lateral move before looking into the turn. Re-time the existing
  // path. Use a symmetric two-metre window for the change in offset.
  for (let j = 1; j < count; j++) {
    if (!bias[j]) continue;
    const a = Math.max(0, j - 8), b = Math.min(count - 1, j + 8);
    const change = Math.hypot(cx[a] - rawX[a], cz[a] - rawZ[a]) -
      Math.hypot(cx[b] - rawX[b], cz[b] - rawZ[b]);
    bias[j] *= Math.max(-1, Math.min(1, change / 2));
  }

  // Average travelled distance instead of coordinates to stay on the
  // same line around outer turns. Mirror distances about each terminal.
  const s = active ? new Float64Array(count) : travel;
  for (let j = 1; active && j < count; j++)
    s[j] = s[j - 1] + Math.hypot(x[j] - x[j - 1], z[j] - z[j - 1]);
  const at = (j: number) => j < 0 ? -s[-j] :
    j >= count ? 2 * s[count - 1] - s[2 * count - 2 - j] : s[j];
  const point = (where: number) => {
    if (!active) return;
    const m = where - start, i = Math.floor(m), t = m - i;
    let target = 0, weight = 0, lead = 0;
    for (let j = i - span; j <= i + span; j++) {
      target += at(j);
      if (j >= 0 && j < count) {
        if (bias[j])
          lead += bias[j] * Math.max(0, 1 - ((j - m) / span) ** 2) ** 2;
        const fade = Math.min(1, Math.max(0, (span - Math.abs(j - m)) / 10));
        weight = Math.max(weight, strength[j] * fade);
      }
    }
    if (!weight) return;
    target = (target + t * (at(i + span + 1) - at(i - span))) / (2 * span + 1);
    if (lead) {
      // Leave room to enter and exit the bend, even near a terminal.
      const room = Math.min(2, target / 3, (s[count - 1] - target) / 3);
      target += room * Math.tanh(lead);
    }
    let j = i;
    while (j > 0 && s[j] > target) j--;
    while (j + 2 < count && s[j + 1] <= target) j++;
    const f = (target - s[j]) / (s[j + 1] - s[j] || 1);
    const w = weight * weight * (3 - 2 * weight);
    const coord = (p: Float64Array, raw: Float64Array) =>
      ((raw[i] + t * (raw[i + 1] - raw[i])) * (1 - w) +
        (p[j] + f * (p[j + 1] - p[j])) * w) / metres;
    return { x: coord(x, rawX), z: coord(z, rawZ) };
  };
  const { meanYaw } = path;
  if (!drive || !meanYaw) return point;
  // A camera can run forward along both streets but snap between them
  // in one frame. Average the travelled lane, not the road centre. Stay
  // inside a small envelope around the original eye even at a sharp turn.
  // Sample the same path in either direction. Linear weights across the
  // eight samples (a metre each way) sum to 16 at every station.
  return (where: number, base?: Plan) => {
    const view = point(where), edge = Math.min(where, n - where);
    if (!base || edge <= 3) return view;
    const origin = view ?? base;
    const s = where - start, i = Math.floor(s);
    let dx = 0, dz = 0;
    for (let j = i - 3; j <= i + 4; j++) {
      const weight = 4 - Math.abs(s - j);
      const next = j > 0 && j + 1 < count ? point(j + start) : undefined;
      dx += weight * ((next ? next.x * metres : rawX[j]) - origin.x * metres);
      dz += weight * ((next ? next.z * metres : rawZ[j]) - origin.z * metres);
    }
    const shift = Math.hypot(dx, dz) / 16;
    if (!(shift > 1e-7)) return view;
    // A short hairpin can bring the opposite carriageway into the
    // averaging window. Keep the original track through a reversal.
    const bend = Math.abs(meanYaw((where + 20) / n, 8 / n) -
      meanYaw((where - 20) / n, 8 / n));
    const f = Math.max(0, Math.min(1, (edge - 3) / 3, (2.32 - bend) / 0.3));
    const gain = Math.min(1, 0.26 / shift) * f * f * (3 - 2 * f) / (16 * metres);
    return { x: origin.x + gain * dx, z: origin.z + gain * dz };
  };
}

type Cache = { drive: boolean; offsets: Offset; version: number; k: number; pathAt: ReturnType<typeof build> };
const tracks = new WeakMap<Path, Cache>();

// A single bounded patch per route. Late lane data and a seek in either
// direction have the same result as opening that station directly.
export function viewerPoint(path: Path, offsets: Offset, fraction: number, base?: Plan) {
  const drive = !!base;
  if (!(fraction > 0 && fraction < 1 && path.length >= 9 &&
      Number.isFinite(path.length)) || offsets.itemSize !== 1 ||
      offsets.count < 4 || offsets.count % 2) return;
  const n = Math.ceil(path.length * 4), where = fraction * n;
  if (where >= n) return;
  const k = Math.floor(where / block) * block;
  const version = "data" in offsets ? offsets.data.version : offsets.version;
  let cached = tracks.get(path);
  if (!cached || cached.drive !== drive || cached.k !== k || cached.offsets !== offsets || cached.version !== version) {
    cached = { drive, k, offsets, version, pathAt: build(path, offsets, n, k, drive) };
    tracks.set(path, cached);
  }
  return cached.pathAt?.(where, base);
}
