import { front, narrow, type Fronts } from "./side-location.ts";
import type { Link } from "./network.ts";
import type { BufferGeometry, Object3D } from "three";
import { BRIDGE, laneCount } from "../street-profile.ts";
import { AREA, WIDTH } from "./width.ts";
import type { Station } from "./openings.ts";

// Read only the wall pairs already exported by the active building
// batches for free roam. Other wall providers (rails, poles, planters)
// have no footprints. Don't load a second copy of any building tile.
export function buildingWalls(object: Object3D): number[] | undefined {
  const { footprints } = object.userData;
  if (!Array.isArray(footprints)) return;
  const { walkWalls } = object.userData;
  if (Array.isArray(walkWalls) && walkWalls.length) return walkWalls;
}

type Limits = {
  right: Float32Array;
  left: Float32Array;
};
type Section = Pick<
  Station,
  "x" | "z" | "nx" | "nz" | "m" | "link" | "span" | "bits" | "width"
>;
const eligible = (s: Section) =>
  !!s.link &&
  s.link.kind <= 9 &&
  !s.span &&
  !(s.bits & BRIDGE) &&
  !s.link.detail?.layer &&
  !s.link.detail?.foot &&
  s.width >= 2.65;

// Bin the *stations* once. The buildings are already split into local
// pages. Only the few segments within one cross section of the ribbon
// need a line test. A wall has no road identity or traffic semantics.
export function wallLimits(
  samples: Section[],
  walls: number[][],
  stride = samples[1]?.m - samples[0]?.m || 1.5,
  radius = 8.5,
): Limits | undefined {
  if (!walls.length) return;
  const right = new Float32Array(samples.length).fill(Infinity),
    left = right.slice(),
    cells = new Map<number, number[]>(),
    occupied = new Uint32Array(64);
  const cell = (n: number) => Math.floor(n * 4);
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!eligible(s)) continue;
    const key = cell(s.x) * 65536 + cell(s.z);
    // Most facade cells are empty. Hash the same key into 64 rows of
    // 32 bits. Collisions only trigger an extra exact map lookup.
    occupied[(key >> 16) & 63] |= 1 << (key & 31);
    let set = cells.get(key);
    if (!set) cells.set(key, (set = []));
    set.push(i);
  }
  if (!cells.size) return;
  const slab = stride / 69;
  const reach = Math.hypot(radius / 69, slab);
  for (const lines of walls)
    for (let k = 0; k + 3 < lines.length; k += 4) {
      const x = lines[k],
        z = lines[k + 1],
        X = lines[k + 2],
        Z = lines[k + 3];
      const dx = X - x,
        dz = Z - z;
      // Do not scan a bad ring or a non-local closing segment.
      const size = dx * dx + dz * dz;
      if (
        !(size < 64 && size >= 1e-14) ||
        Math.max(Math.abs(x), Math.abs(z)) > 1e6
      )
        continue;
      const imax = cell(Math.max(x, X) + reach),
        jmax = cell(Math.max(z, Z) + reach);
      for (let i = cell(Math.min(x, X) - reach); i <= imax; i++)
        for (let j = cell(Math.min(z, Z) - reach); j <= jmax; j++) {
          const key = i * 65536 + j;
          if (!(occupied[(key >> 16) & 63] & (1 << (key & 31)))) continue;
          const list = cells.get(key);
          if (!list) continue;
          for (const id of list) {
            const s = samples[id],
              a = x - s.x,
              b = z - s.z;
            const start = a * s.nz - b * s.nx,
              end = start + dx * s.nz - dz * s.nx;
            // A corner may fall between two rays. Bound the whole
            // adjacent interval on BOTH ends. Clip the wall to a slab
            // one step either side, then take the nearer point. Point
            // sampling can miss narrow wings and angled end walls.
            if (Math.min(start, end) > slab || Math.max(start, end) < -slab)
              continue;
            let lo = 0,
              hi = 1;
            if (Math.abs(end - start) > 1e-10) {
              const u = (-slab - start) / (end - start),
                v = (slab - start) / (end - start);
              lo = Math.max(0, Math.min(u, v));
              hi = Math.min(1, Math.max(u, v));
            }
            const intercept = (a * s.nx + b * s.nz) * 69,
              slope = (dx * s.nx + dz * s.nz) * 69;
            const p = intercept + slope * lo,
              q = intercept + slope * hi;
            if (p * q <= 0) continue;
            const gap = Math.abs(p) < Math.abs(q) ? p : q;
            if (Math.abs(gap) < 0.4) continue;
            const side = gap > 0 ? left : right;
            side[id] = Math.min(side[id], Math.abs(gap));
          }
        }
    }
  return { right, left };
}

// Apply constraints AFTER fixing the vehicle/foot trajectory. A late
// building or enabling optional infill cannot displace the camera.
// A recorded width takes precedence over a conflicting wall. Reduction
// of an estimate never consumes the travelling body or invents a lane.
export function fitFacades(
  samples: Station[],
  geo: BufferGeometry,
  step: number,
  limits?: Limits,
) {
  const data = geo.userData;
  data.facadeTapers = data.facadeClips = 0;
  if (!limits) return;
  const { left, right } = limits;
  const n = samples.length;
  const widths = new Float32Array(n);
  function ease(d: Float32Array, rate: number) {
    // Leave the setback on this block. Don't carry it around a
    // corner or past a tunnel to a street on a different level.
    function from(i: number, j: number) {
      const a = samples[i],
        b = samples[j];
      if (
        d[j] <= d[i] ||
        a.link?.kind !== b.link?.kind ||
        a.dx * b.dx + a.dz * b.dz < 0.92
      )
        return;
      if (
        !eligible(a) ||
        !eligible(b) ||
        a.median ||
        b.median ||
        a.pavedGap ||
        b.pavedGap
      )
        return;
      d[i] = Math.max(d[i], d[j] - step * rate);
    }
    for (let i = 1; i < n; i++) from(i, i - 1);
    for (let i = n - 2; i >= 0; i--) from(i, i + 1);
  }
  // A linear taper gives the painted outside line a sharp V at the
  // corner of a house. Keep the minimum over the length of a small car,
  // then return to the nominal width with a half cosine on each side.
  const room = (s: Station) => {
    if (
      !eligible(s) ||
      data.source[s.index] & (AREA | WIDTH) ||
      s.apron !== undefined ||
      s.narrowed ||
      s.median ||
      s.pavedGap
    )
      return 0;
    const minimum = Math.max(
      3,
      2.45 * laneCount(s.bits),
      0.86 * s.width,
      data.walk ? 0 : 2 * (Math.abs(s.offset) + 0.95),
    );
    return Math.max(0, s.width - minimum);
  };
  const reach = Math.ceil(20 / step);
  for (let i = 0; i < n; i++) {
    const s = samples[i],
      near = Math.min(left[i], right[i]);
    if (near >= s.width * 0.5 + 0.12) continue;
    const need = Math.min(room(s), s.width - 2 * (near - 0.16));
    if (need <= 0.001) continue;
    for (const dir of [-1, 1])
      for (let k = dir > 0 ? 0 : 1; k <= reach; k++) {
        const j = i + k * dir,
          q = samples[j];
        if (
          !q ||
          q.link?.kind !== s.link?.kind ||
          q.dx * s.dx + q.dz * s.dz < 0.87 ||
          laneCount(q.bits) !== laneCount(s.bits)
        )
          break;
        const available = room(q);
        if (available <= 0.001) break;
        const d = Math.min(1, Math.max(0, (step * k - 2) / 18));
        const amount = Math.min(
          available,
          need * 0.5 * (1 + Math.cos(Math.PI * d)),
        );
        widths[j] = Math.max(widths[j], amount);
      }
  }
  // Do not pull the correction across the edge of a surveyed area.
  for (let i = 1; i < n; i++)
    widths[i] = Math.min(widths[i], widths[i - 1] + step * 0.08);
  for (let i = n - 2; i >= 0; i--)
    widths[i] = Math.min(widths[i], widths[i + 1] + step * 0.08);
  for (let i = 0; i < n; i++) {
    const s = samples[i],
      trim = widths[i];
    if (trim < 0.001) continue;
    s.width -= trim;
    s.vergeL += 0.5 * trim;
    s.vergeR += 0.5 * trim;
    data.facadeTapers++;
  }
  // Keep the opposite edge in place. Ease *toward* a wall, never average
  // an obstruction away, and leave room for a walker already on the path.
  const cut = new Float32Array(n);
  for (const sign of [-1, 1]) {
    const key = sign > 0 ? "vergeL" : "vergeR",
      limit = sign > 0 ? left : right;
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      cut[i] = Math.max(0, s[key] + s.width * 0.5 + 0.095 - limit[i]);
    }
    ease(cut, 0.185);
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      if (cut[i] < 0.001 || !eligible(s) || s.median || s.pavedGap) continue;
      const min = Math.max(
        0.045,
        sign * s.offset + (data.walk ? 0.32 : 0.95) - s.width * 0.5,
      );
      const reduce = Math.min(s[key] - min, cut[i]);
      if (reduce <= 0.001) continue;
      s[key] -= reduce;
      data.facadeClips++;
    }
  }
}

// Secondary links have no ribbon stations. Clip a façade against
// the *segment*, including corners between sections. Only shorten an
// estimated, unlayered side street. Do not touch a link currently
// carrying the route or one with explicit width / multiple lanes.
export function branchMargins(
  segments: Iterable<Link>,
  samples: Station[],
  walls: number[][],
  fronts?: Fronts,
) {
  const widths = new Map<Link, number>();
  if (!walls.length) return widths;
  const active = new Set(samples.map((s) => s.link));
  const cells = new Map<number, Link[]>();
  const cell = (x: number) => Math.floor(x * 3);
  for (const e of segments) {
    const alley = fronts && narrow(e);
    if (
      (!alley && (e.kind < 4 || e.kind > 6 || e.metres > 52)) ||
      e.bits & BRIDGE ||
      e.structure ||
      laneCount(e.bits) > 1 ||
      e.detail?.layer ||
      e.detail?.dm ||
      e.detail?.foot ||
      active.has(e)
    )
      continue;
    const r = (alley ? 4.7 : e.width * 0.5 + 0.46) / 69;
    const xmin = cell(Math.min(e.a.x, e.b.x) - r),
      xmax = cell(Math.max(e.a.x, e.b.x) + r);
    const zmin = cell(Math.min(e.a.z, e.b.z) - r),
      zmax = cell(Math.max(e.a.z, e.b.z) + r);
    for (let i = xmin; i <= xmax; i++)
      for (let j = zmin; j <= zmax; j++) {
        const key = 65536 * i + j;
        const batch = cells.get(key);
        if (batch) batch.push(e);
        else cells.set(key, [e]);
      }
  }
  if (!cells.size) return widths;
  for (const lines of walls) {
    for (let k = 0; k + 3 < lines.length; k += 4) {
      const x = lines[k],
        z = lines[k + 1],
        X = lines[k + 2],
        Z = lines[k + 3];
      const dx = (X - x) * 69,
        dz = (Z - z) * 69;
      if (!(Math.abs(dx) < 552 && Math.abs(dz) < 552)) continue;
      const xmin = cell(Math.min(x, X)),
        xmax = cell(Math.max(x, X)),
        zmin = cell(Math.min(z, Z)),
        zmax = cell(Math.max(z, Z));
      for (let i = xmin; i <= xmax; i++)
        for (let j = zmin; j <= zmax; j++) {
          const list = cells.get(65536 * i + j);
          if (!list) continue;
          for (const e of list) {
            const a = (x - e.a.x) * 69,
              b = (z - e.a.z) * 69;
            const s = a * e.dx + b * e.dz,
              t = dx * e.dx + dz * e.dz;
            if (
              Math.max(s, s + t) < -0.35 ||
              Math.min(s, s + t) > e.metres + 0.35
            )
              continue;
            let lo = 0,
              hi = 1;
            if (Math.abs(t) > 1e-6) {
              const p = (-0.35 - s) / t,
                q = (e.metres + 0.35 - s) / t;
              lo = Math.max(0, Math.min(p, q));
              hi = Math.min(1, Math.max(p, q));
            }
            const u = a * e.dz - b * e.dx,
              v = dx * e.dz - dz * e.dx;
            if (fronts && narrow(e)) {
              front(fronts, e, s, t, u, v);
              if (e.kind === 3) continue;
            }
            const l = u + lo * v,
              r = u + hi * v;
            if (l * r <= 0) continue;
            const gap = Math.min(Math.abs(l), Math.abs(r));
            if (gap < 0.72) continue;
            if (e.metres > 52) continue;
            const width = Math.max(2.92, 2 * (gap - 0.41));
            if (width < (widths.get(e) ?? e.width)) widths.set(e, width);
          }
        }
    }
  }
  return widths;
}
