import type { BufferGeometry, Vector3 } from "three";
import { HISTORICAL, ROAD_CLASS } from "./width.ts";
import { BRIDGE, ONE_WAY, UNPAVED } from "../street-profile.ts";
import type { Station } from "./openings.ts";

// scenery.ts places these read-only supports, including both ends of
// every span. Do not move or clone them to make space for the player.
type Pole = { x: number; z: number; h: number };
const byFile = new WeakMap<number[][][], Map<number, Pole[]>>();
const cell = (x: number, z: number) => Math.floor(x) * 65536 + Math.floor(z);
function index(utilities: number[][][]) {
  const hit = byFile.get(utilities);
  if (hit) return hit;
  const grid = new Map<number, Pole[]>(),
    seen = new Set<string>();
  const add = (x: number, z: number, h: number) => {
    const id = x + ":" + z;
    if (seen.has(id)) return;
    seen.add(id);
    const key = cell(x, z);
    let list = grid.get(key);
    if (!list) grid.set(key, (list = []));
    list.push({ x, z, h });
  };
  for (const [x, z, u, v, h] of utilities[1]) {
    add(x, z, h);
    add(u, v, h);
  }
  for (const [x, z] of utilities[0]) add(x, z, 10);
  byFile.set(utilities, grid);
  return grid;
}
type Pass = { pole: Pole; from: number; to: number };
export function supports(
  samples: Station[],
  g: BufferGeometry,
  height: (x: number, z: number) => number,
) {
  const u = g.userData.utilities;
  const walls: number[] = [];
  g.userData.poleWalls = walls;
  g.userData.pinches = g.userData.poleStations = g.userData.hardPoles = 0;
  const passes: Pass[] = [];
  if (!u?.[0]?.length && !u?.[1]?.length) return passes;
  const grid = index(u),
    active = new Map<Pole, Pass>();
  const { position } = g.attributes;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.span || s.bits & BRIDGE || (s.link?.kind ?? 0) > 10) continue;
    const id = cell(s.x, s.z);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const set = grid.get(id + a * 65536 + b);
        if (!set) continue;
        for (const p of set) {
          if ((p.x - s.x) ** 2 + (p.z - s.z) ** 2 > (11 / 69) ** 2) continue;
          const base = (height(p.x, p.z) - position.getY(2 * s.index)) * 69;
          if (base > 1.8 || base + p.h < 0.1) continue;
          const last = active.get(p);
          if (last && last.to + 1 === i) {
            last.to = i;
            continue;
          }
          if (!last) walls.push(p.x, p.z, p.x, p.z);
          const pass = { pole: p, from: i, to: i };
          passes.push(pass);
          active.set(p, pass);
        }
      }
  }
  return passes.sort(
    (a, b) => a.from - b.from || a.pole.x - b.pole.x || a.pole.z - b.pole.z,
  );
}

// Only estimate a pinch on a single, straight, unmarked small street.
// Keep the exposed asphalt boundary unchanged: what the obstacle takes
// from usable carriageway is transferred to the unpainted margins. Do
// not rewrite a recorded lane count, width, footway or surface outline.
export function pinch(samples: Station[], passes: Pass[], g: BufferGeometry) {
  const source = g.userData.source;
  const valid = (s: Station) =>
    s.link &&
    s.link.kind <= 5 &&
    s.width >= 4 &&
    s.width <= 5.45 &&
    !(s.bits & (BRIDGE | ONE_WAY)) &&
    !s.pavedGap &&
    !s.median &&
    !s.paveL &&
    !s.paveR &&
    !s.sideR &&
    !s.sideL &&
    !s.link.detail?.paint &&
    !s.span &&
    (source[s.index] & ~HISTORICAL) === ROAD_CLASS;
  const step = samples[1].m - samples[0].m;
  const reach = Math.ceil(18 / step);
  const trim = new Float64Array(samples.length);
  for (const { from, to, pole } of passes) {
    if (pole.h > 13 || to <= from) continue;
    let near = Infinity,
      k = -1,
      m = 0;
    for (let i = from; i < to; i++) {
      const a = samples[i],
        b = samples[i + 1];
      const x = b.x - a.x,
        z = b.z - a.z,
        u = pole.x - a.x,
        v = pole.z - a.z;
      const r = Math.max(
        0,
        Math.min(1, (x * u + z * v) / (x * x + z * z || 1)),
      );
      const d = 69 * Math.hypot(u - r * x, v - r * z);
      if (d < near) {
        near = d;
        k = r < 0.5 ? i : i + 1;
        m = a.m + r * step;
      }
    }
    if (k < 0 || near < 0.84 || near > 2.38) continue;
    const s = samples[k];
    if (!valid(s) || near > s.width * 0.5 - 0.07) continue;
    const straight = (q: Station) => q.dx * s.dx + q.dz * s.dz > 0.978;
    if (
      samples
        .slice(from, to + 1)
        .some((q) => Math.abs(q.m - m) < 5 && !straight(q))
    )
      continue;
    const nominal = s.width;
    const free = Math.max(3.1, nominal * 0.5 + near - 0.24);
    // Stop before a change of level, material or a sharp corner.
    for (const dir of [1, -1])
      for (let n = dir > 0 ? 0 : 1; n <= reach; n++) {
        const q = samples[k + n * dir];
        if (!q || !valid(q) || !straight(q)) break;
        const f = Math.max(0, Math.min(1, (Math.abs(q.m - m) - 4) / 12));
        const next =
          free + (nominal - free) * (0.5 - 0.5 * Math.cos(Math.PI * f));
        const i = k + n * dir;
        trim[i] = Math.max(trim[i], q.width - next);
      }
  }
  // Combine obstacles before updating any station. Taper down to zero
  // on both sides of an ineligible segment, regardless of travel order.
  const rate = step * 0.205;
  for (let i = 1; i < trim.length; i++)
    trim[i] = Math.min(trim[i], trim[i - 1] + rate);
  for (let i = trim.length - 2; i >= 0; i--)
    trim[i] = Math.min(trim[i], trim[i + 1] + rate);
  for (let i = 0; i < trim.length; i++) {
    const d = trim[i];
    if (d < 0.0001) continue;
    const q = samples[i];
    q.vergeL += d * 0.5;
    q.vergeR += d * 0.5;
    q.width -= d;
    q.narrowed = true;
    g.userData.pinches++;
  }
}

// A strip of constant half-width cuts diagonally across a right-angle
// bend. Restore part of the mitre on a confirmed junction, using the
// unpainted edge of the road only. Keep a recorded road outline or
// pavement exactly where it was. The shoulder does not imply a new lane.
export function turnMargins(
  samples: Station[],
  source: Uint8Array,
  step: number,
) {
  const span = Math.ceil(6 / step);
  const room = new Float32Array(samples.length);
  const narrow = (s: Station) =>
    s.link?.kind === 3 &&
    !s.link.detail?.layer &&
    !(s.bits & UNPAVED) &&
    s.width <= 3.6 &&
    !s.sideR &&
    !s.paveR &&
    edgeRoom(s, source[s.index]);
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    // A chicane can shorten a diagonal section even without a junction.
    // Restore the projected margin of a narrow unmarked street. Keep
    // the same taper as the junction shoulders and the same exclusions.
    if (s.link && narrow(s)) {
      const cosine = Math.abs(s.link.dx * s.nz - s.link.dz * s.nx);
      if (cosine < 0.92) {
        const half = s.width * 0.5 + Math.min(s.vergeL, s.vergeR);
        const extra = Math.min(0.75, half * (1 / Math.max(0.5, cosine) - 1));
        const reach = Math.floor(extra / (step * 0.19));
        for (
          let k = Math.max(0, i - reach);
          k <= Math.min(samples.length - 1, i + reach);
          k++
        )
          if (narrow(samples[k]))
            room[k] = Math.max(room[k], extra - 0.19 * step * Math.abs(k - i));
      }
    }
    if (Math.max(s.left, s.right) < 0.6 || !edgeRoom(s, source[s.index]))
      continue;
    const a = samples[Math.max(i - span, 0)],
      b = samples[Math.min(i + span, samples.length - 1)];
    const dot = a.dx * b.dx + a.dz * b.dz;
    if (dot > 0.76 || dot < -0.58) continue;
    const extra = Math.min(
      0.63,
      0.5 * s.width * (1 - Math.sqrt(0.5 + 0.5 * dot)),
    );
    for (
      let j = Math.max(0, i - 2 * span);
      j <= Math.min(samples.length - 1, i + 2 * span);
      j++
    ) {
      const f = Math.min(1, Math.max(0, (Math.abs(j - i) * step - 2) / 8));
      room[j] = Math.max(room[j], extra * (0.5 + 0.5 * Math.cos(Math.PI * f)));
    }
  }
  for (let i = 0; i < room.length; i++) {
    const s = samples[i];
    if (
      !edgeRoom(s, source[s.index]) ||
      s.sideR ||
      s.paveR ||
      s.link?.detail?.paint
    )
      room[i] = 0;
  }
  for (let i = 1; i < room.length; i++)
    room[i] = Math.min(room[i], room[i - 1] + 0.19 * step);
  for (let i = room.length - 2; i >= 0; i--)
    room[i] = Math.min(room[i], room[i + 1] + 0.19 * step);
  for (let i = 0; i < room.length; i++) {
    const s = samples[i];
    s.vergeL += room[i];
    s.vergeR += room[i];
  }
}

// On a small unmarked street the final few decimetres of the
// modelled asphalt may be needed to leave a support on the right.
// Never borrow a footway, divider, opposite lane or measured margin.
function edgeRoom(s: Station, source: number) {
  if (
    !s.link ||
    s.span ||
    s.bits & (BRIDGE | ONE_WAY) ||
    s.link.detail?.paint ||
    s.link.kind > 10 ||
    s.median ||
    s.pavedGap ||
    s.paveL ||
    s.sideL ||
    s.width > 5.8 ||
    s.width < 3 ||
    (source & ~HISTORICAL) !== ROAD_CLASS
  )
    return 0;
  return Math.max(0, s.vergeL - 0.035);
}

function sweepLeft(
  samples: Station[],
  first: number,
  last: number,
  target: number,
  g: BufferGeometry,
) {
  const source = g.userData.source;
  const space = (s: Station) => edgeRoom(s, source[s.index]);
  for (let i = first; i <= last; i++) {
    const s = samples[i];
    if (s.offset <= 0 || s.width * 0.5 + space(s) - 0.85 < target) return false;
  }
  const start = samples[first].m,
    end = samples[last].m;
  // At 1.5 m samples this is at most 8 stations each side.
  const step = samples[1].m - samples[0].m,
    reach = Math.ceil(12 / step);
  for (
    let i = Math.max(0, first - reach);
    i <= Math.min(samples.length - 1, last + reach);
    i++
  ) {
    const s = samples[i];
    if (s.offset <= 0 || s.span) continue;
    const d = Math.max(start - s.m, 0, s.m - end);
    const f = 0.5 + 0.5 * Math.cos(Math.min(1, d / 12) * Math.PI);
    // Reserve outer space over the actual body. Keep the approach
    // low enough to return from the preceding obstacle on that side.
    const reserve = 0.235 - 0.32 * Math.min(1, d / 1.5);
    const next = s.offset + f * (target + reserve - s.offset);
    if (next <= s.offset) continue;
    s.apron = space(s);
    s.offset = next;
    g.userData.poleStations++;
  }
  return true;
}

// Use the actual viewing tangent and the front/rear of the vehicle,
// not only the centre at the closest sample. On a bend a single support
// can otherwise be on the safe side of the centre but inside the bonnet.
export function avoidSupports(
  samples: Station[],
  passes: Pass[],
  g: BufferGeometry,
  at: (t: number) => Vector3,
  length: number,
) {
  const { look, walk } = g.userData;
  const pad = (walk ? 0.27 : 0.84) + 0.19 + (walk ? 0.13 : 0.125);
  const caps: [number, number, number, number][] = [];
  for (const { pole: p, from, to } of passes) {
    let lo = Infinity,
      hi = -Infinity,
      min = Infinity,
      max = -Infinity;
    let first = Infinity,
      last = -Infinity;
    for (let i = from; i < to; i++) {
      const s = samples[i],
        q = samples[i + 1];
      const count = Math.ceil((q.m - s.m) * 4);
      for (let j = 0; j <= count; j++) {
        const t = (s.m + ((q.m - s.m) * j) / count) / length;
        const point = at(t),
          v = at(t + look)
            .sub(at(t - 0.55 * look))
            .normalize();
        const x = (p.x - point.x) * 69,
          z = (p.z - point.z) * 69;
        const along = x * v.x + z * v.z;
        if (Math.abs(along) > (walk ? 0.62 : 2.465)) continue;
        const offset = s.offset + ((q.offset - s.offset) * j) / count;
        const d = (x * v.z - z * v.x) * (offset < 0 ? -1 : 1);
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
        min = Math.min(min, Math.abs(offset));
        max = Math.max(max, Math.abs(offset));
        first = Math.min(first, walk ? i : Math.round(i + j / count));
        last = Math.max(last, walk ? i + 1 : Math.round(i + j / count));
      }
    }
    if (first > last) continue;
    if (walk) {
      if (lo >= pad - 0.08 && lo < 8.5)
        caps.push([first, last, Math.max(0.02, lo - pad), hi + pad]);
      else if (min < hi + pad && max > lo - pad) g.userData.hardPoles++;
      continue;
    }
    if (min >= hi + pad || max <= lo - pad) continue;
    // If the unobstructed part of an unmarked street is less than
    // one ordinary lane pair, keep left of the *available* midpoint.
    // Never use the other lane of a marked or dimensioned road.
    const single =
      lo >= 0.84 &&
      hi - lo < 0.12 &&
      samples.slice(first, last + 1).every((s) => s.narrowed && s.width < 4.35);
    if (lo < pad - 0.08 && !single) {
      if (!sweepLeft(samples, first, last, hi + pad, g)) g.userData.hardPoles++;
      continue;
    }
    caps.push([
      first,
      last,
      single ? lo - pad : Math.max(0.02, lo - pad),
      Infinity,
    ]);
  }
  // Apply the upper bounds last. The continuous edge fit and the
  // lateral speed/curvature limiter follow, both only trim offsets.
  const trim = () => {
    let changed = false;
    for (const [first, last, cap, outside] of caps) {
      if (
        walk &&
        samples
          .slice(first, last + 1)
          .every((s) => Math.abs(s.offset) >= outside)
      )
        continue;
      for (let i = first; i <= last; i++) {
        const s = samples[i];
        // Between closely spaced obstacles on opposite sides a flat
        // minimum forces the speed limiter to brake too early. Permit
        // a shallow valley, dipping as the front passes the obstacle.
        const limit =
          !walk && s.apron !== undefined && cap > 0.25
            ? cap +
              0.07 -
              Math.min(
                cap,
                0.5 *
                  0.041 *
                  (samples[i].m - samples[first].m) *
                  (samples[last].m - samples[i].m),
              )
            : cap;
        if (Math.abs(s.offset) <= limit) continue;
        s.offset = walk ? Math.sign(s.offset) * limit : limit;
        changed = true;
        g.userData.poleStations++;
      }
    }
    return changed;
  };
  trim();
  // Easing around one column can pull the path toward a second column.
  return walk && caps.length ? trim : undefined;
}
