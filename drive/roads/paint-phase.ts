import { laneCount, UNPAVED } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import type { Link, Segment } from "./network.ts";
import joins from "./paint-index.json" with { type: "json" };

const phases = new WeakMap<Segment, number>();
const slot = (i: number) => 2 * (Math.abs(i) - 1) + Number(i < 0);
const key = (x: number, z: number) =>
  Math.round(x * 128) * 2097152 + Math.round(z * 128);

// Work on the full source tile, before optional details arrive. These
// relations are for paint only. They never connect roads or transfer tags.
// Signed, 1-based indices point away from the endpoint being compared.
export function paintStrokes(rows: Segment[]) {
  const first = new Map<number, number>();
  const peer = new Int32Array(2 * rows.length);
  const candidates: number[] = [];
  const rowAt = (i: number) => rows[Math.abs(i) - 1];
  function pair(i: number, id: number) {
    const last = first.get(id);
    if (last === undefined) {
      first.set(id, i);
      return;
    }
    if (!last) return;
    const prior = peer[slot(last)];
    if (prior) {
      // A third arm invalidates the provisional pair.
      peer[slot(prior)] = 0;
      peer[slot(last)] = 0;
      first.set(id, 0);
      return;
    }
    const a = rowAt(i),
      b = rowAt(last);
    const dx = a[3] - a[1],
      dz = a[4] - a[2],
      ex = b[3] - b[1],
      ez = b[4] - b[2];
    const dot = (dx * ex + dz * ez) * Math.sign(i * last);
    if (
      laneCount(a[5]) !== laneCount(b[5]) ||
      dot > -0.89 * Math.hypot(dx, dz) * Math.hypot(ex, ez)
    ) {
      first.set(id, 0);
      return;
    }
    peer[slot(last)] = i;
    peer[slot(i)] = last;
  }
  function repeated(i: number, q: Segment) {
    if (!i) return false;
    const r = rowAt(i);
    return (
      r[0] === q[0] &&
      r[5] === q[5] &&
      (i > 0 ? r[3] === q[3] && r[4] === q[4] : r[1] === q[3] && r[2] === q[4])
    );
  }
  for (let j = 0; j < rows.length; j++) {
    const q = rows[j];
    if (
      q[0] < 0 ||
      q[5] & UNPAVED ||
      laneCount(q[5]) < 2 ||
      (q[1] === q[3] && q[2] === q[4])
    )
      continue;
    const a = key(q[1], q[2]),
      previous = first.get(a);
    if (
      previous &&
      (repeated(previous, q) || repeated(peer[slot(previous)], q))
    )
      continue;
    candidates.push(j + 1);
    pair(j + 1, a);
    pair(-j - 1, key(q[3], q[4]));
  }
  const rim = (d: number) => Math.abs(d - 128 * Math.round(d / 128));
  function score(i: number) {
    const row = rowAt(i);
    const x = i > 0 ? row[1] : row[3],
      z = i > 0 ? row[2] : row[4];
    return Math.min(rim(x), rim(z));
  }
  const visited = new Uint8Array(rows.length);
  const runs: number[][] = [];
  function walk(k: number) {
    const run: number[] = [];
    while (k && !visited[Math.abs(k) - 1]) {
      visited[Math.abs(k) - 1] = 1;
      run.push(k);
      k = peer[slot(-k)];
    }
    runs.push(run);
  }
  // At a tile edge a centred stroke is symmetric in either direction.
  // Start there if possible. A closed loop has no terminal.
  for (const i of candidates) {
    if (visited[i - 1]) continue;
    const x = peer[slot(i)],
      y = peer[slot(-i)];
    if (x && y) continue;
    const start = x ? -i : i;
    let end = -start;
    while (peer[slot(end)]) end = -peer[slot(end)];
    walk(score(start) <= score(end) ? start : end);
  }
  for (const i of candidates) if (!visited[i - 1]) walk(i);
  return runs;
}

// Reject stale seam offsets if an ordered stroke changes in the source.
export function runSignature(rows: Segment[], run: number[]) {
  let rev = 17;
  for (const k of run) {
    const r = rows[Math.abs(k) - 1];
    for (const value of [r[0], r[1], r[2], r[3], r[4], r[5]])
      rev = (Math.imul(rev, 31) + value * 128) | 0;
    rev = (Math.imul(rev, 31) + Math.sign(k)) | 0;
  }
  return rev >>> 0;
}

export function tracePaint(rows: Segment[], tile: string) {
  const index: Record<string, number[][]> = joins;
  const seeds = new Map(index[tile]?.map((s) => [s[0], s]));
  for (const run of paintStrokes(rows)) {
    const seed = seeds.get(run[0]);
    let s = seed && runSignature(rows, run) === seed[1] ? seed[2] / 1024 : 0;
    for (const k of run) {
      const e = rows[Math.abs(k) - 1];
      const length = Math.hypot(e[3] - e[1], e[4] - e[2]) * 69;
      phases.set(e, (k > 0 ? s : -s - length) % 8);
      s += length;
    }
  }
}
export function tilePhase(row: Segment) {
  return phases.get(row);
}

// Return the phase in the forward direction of the original segment.
// A standalone stroke still has a stable coordinate without tile data.
export function paintStart(e: Link) {
  return e.dash ?? ((e.a.x * e.dx + e.a.z * e.dz) * 69) % 8;
}

// The phase difference is constant along each 1.5 m ribbon interval.
// Carry it with the flat directional count. Integer multiples of 32
// keep [-8,8] exact in Float32 and avoid an extra mobile attribute.
export function paintCode(s: Station, direction: number, scale = 1) {
  const e = s.link;
  if (!e) return direction;
  const at = paintStart(e) + ((s.x - e.a.x) * e.dx + (s.z - e.a.z) * e.dz) * 69;
  const delta = (s.forward ? at : -at) - s.m * scale;
  return direction + 32 * Math.round((delta % 8) * 1024);
}
