import { BufferAttribute, MathUtils, type BufferGeometry } from "three";
import type { Graph, Link } from "./network.ts";
import type { Station } from "./openings.ts";
import type { Details, SectionPoint } from "./details.ts";
import { BRIDGE } from "../street-profile.ts";
import { channelRails, channelSection } from "./channel-edge.ts";
import { join } from "./branches.ts";
const { lerp, smoothstep } = MathUtils;
type Height = (x: number, z: number) => number;

// Indirect light is also occluded when cast shadows are disabled on a
// slow device. Keep both vertices in the terrain's fixed coordinate
// system. The cover channel belongs to the tunnel lining underground.
export function shadeBelow(
  geo: BufferGeometry,
  samples: Station[],
  beams: Link[],
) {
  const { cover, position } = geo.attributes;
  if (!(cover instanceof BufferAttribute)) return;
  const data = cover.array;
  let start = Infinity,
    end = 0;
  for (const { index, x, z, bits } of samples) {
    if (geo.userData.under[index] || bits & BRIDGE) continue;
    for (const e of beams) {
      const X = (x - e.a.x) * 69,
        Z = (z - e.a.z) * 69;
      const along = X * e.dx + Z * e.dz;
      const w = e.width / 2;
      if (
        along < -14 ||
        along > e.metres + 14 ||
        Math.abs(X * e.dz - Z * e.dx) > w + 14
      )
        continue;
      for (let i = 2 * index; i < 2 * index + 2; i++) {
        if (data[2 * i]) continue;
        const u = (position.getX(i) - e.a.x) * 69,
          v = (position.getZ(i) - e.a.z) * 69;
        const t = u * e.dx + v * e.dz;
        const b = Math.max(-t, t - e.metres, Math.abs(u * e.dz - v * e.dx) - w);
        const shade = Math.round(255 * (1 - smoothstep(b, -0.48, 3.4)));
        if (shade <= data[2 * i + 1]) continue;
        data[2 * i + 1] = shade;
        start = Math.min(start, i);
        end = Math.max(end, i);
      }
    }
  }
  if (start > end) return;
  cover.addUpdateRange(2 * start, 2 * (end + 1 - start));
  cover.needsUpdate = true;
  geo.userData.sheltered = true;
}

// A parallel carriageway may *merge* on the bridge itself. Open only
// the shared side, only where the widths meet and a real endpoint joins
// the two ways. The short upstand on the other deck is also clipped to
// the travelled clearance so its end cannot cross the pilot.
export function bridgeMouth(
  e: Link,
  route: Map<Link, Station[]>,
  samples: Station[],
) {
  const shared = [e.a, e.b].some((p) => p.links.some((q) => route.has(q)));
  const n = Math.ceil(e.metres / 7.2);
  const masks = new Uint8Array(n + 1);
  let lastSide = 0;
  for (const s of samples) {
    if (
      !(s.bits & BRIDGE) ||
      s.span ||
      !s.link ||
      (s.link.detail?.layer || 1) !== (e.detail?.layer || 1)
    )
      continue;
    const along = s.dx * e.dx + s.dz * e.dz;
    if (Math.abs(along) < 0.68) continue;
    const x = (s.x - e.a.x) * 69,
      z = (s.z - e.a.z) * 69;
    const m = x * e.dx + z * e.dz;
    if (m < -0.65 || m > e.metres + 0.65) continue;
    const d = x * e.dz - z * e.dx;
    const side = Math.abs(d) > 0.15 ? Math.sign(d) : lastSide;
    if (!side) continue;
    lastSide = side;
    const local = side * along > 0 ? -1 : 1;
    const edge = s.width * 0.5 + (local > 0 ? s.vergeL : s.vergeR);
    if (Math.abs(d) > edge + e.width * 0.5 + 0.28) continue;
    if (shared) s.bridgeOpening = (s.bridgeOpening ?? 0) | (local > 0 ? 1 : 2);
    else if (Math.abs(d) > Math.abs(s.offset) + 1.12 + e.width * 0.5) continue;
    const k = (m * n) / e.metres;
    for (let j = Math.floor(k); j <= Math.ceil(k); j++)
      if (j >= 0 && j <= n) masks[j] |= side > 0 ? 1 : 2;
  }
  return masks;
}

type Section = [number, number, number][];
// This is a visual approximation of a beam deck, not a survey of
// individual piers. Follow the same mitres as the road mesh above.
function section(w: number, count: number) {
  const sides: Section = [
    [-w + 0.2, 0.01, 0xa4a6a0],
    [-w + 0.23, 0.71, 0xb2b7b0],
    [-w + 0.18, 0.78, 0xe0e3de],
    [-w, 0.78, 0xd4d6d2],
    [-w, 0.04, 0xb8b9b1],
    [-w - 0.055, 0.01, 0x838985],
    [-w - 0.055, -0.1, 0x919893],
    [-w, -0.12, 0x666c69],
    [-w, -0.39, 0x8f9996],
    [-w + 0.46, -0.39, 0x737d7a],
  ];
  const spacing = (2 * w - 1.04) / count;
  const profile: Section = [...sides];
  for (let i = 0; i < count; i++) {
    const x = -w + 0.52 + spacing * (i + 0.5);
    // Deep ribs, shaded web, bevel and exposed lower flange.
    profile.push(
      [x - 0.39, -0.39, 0x505854],
      [x - 0.16, -0.57, 0x818781],
      [x - 0.16, -0.97, 0x9da49e],
      [x - 0.31, -1.05, 0xb5bab4],
      [x - 0.31, -1.19, 0xcbd1cb],
      [x + 0.31, -1.19, 0xcbd1cb],
      [x + 0.31, -1.05, 0xb5bab4],
      [x + 0.16, -0.97, 0x9da49e],
      [x + 0.16, -0.57, 0x818781],
      [x + 0.39, -0.39, 0x505854],
    );
  }
  for (const [x, h, c] of sides.reverse()) profile.push([-x, h, c]);
  return profile;
}

// A solid end across both upstands closes the travelled lane at a
// merge. Cap each side and each I-beam at its own width, and span only
// the concrete slab below the asphalt.
export function beamEnd(batch: Details, first: number, ribs: number) {
  const last = first + 19 + ribs * 10;
  for (let i = 1; i < 6; i++) {
    batch.faces.push(
      first,
      first + i,
      first + i + 1,
      last,
      last - i - 1,
      last - i,
    );
  }
  // Sections 6..8 and their mirror run along the slab at -10..-39 cm.
  for (let i = 6; i < 8; i++) {
    const a = first + i,
      b = last - i;
    batch.faces.push(a, a + 1, b, b, a + 1, b - 1);
  }
  for (let i = 0; i < ribs; i++) batch.cap(first + 10 + i * 10, 10);
}

function connectBeams(batch: Details, previous: number, id: number, n: number) {
  batch.strip(previous, id, n);
  const left = 6,
    right = n - 7;
  batch.faces.push(
    previous + left,
    id + left,
    previous + right,
    previous + right,
    id + left,
    id + right,
  );
}

function channelEnd(batch: Details, first: number) {
  beamEnd(batch, first, 0);
  // Close the four vertices of the continuous tapered soffit.
  batch.cap(first + 8, 4);
}

// The island DEM may put an entire channel at street level. A second
// height sample would either erase this beam or cut through the asphalt.
// Loft against both vertices of the finished strip, including crossfall
// and skew at the landings. No assumed intermediate piers.
export function channelSoffits(batch: Details, branches?: BufferGeometry) {
  const rows: number[][] | undefined = branches?.userData.channelRows;
  if (!branches || !rows) return 0;
  const { position: p, carriage } = branches.attributes;
  let spans = 0;
  for (const strip of rows) {
    let low = Infinity;
    for (const id of strip) {
      const k = id < 0 ? ~id : id;
      low = Math.min(low, p.getY(k) * 69, p.getY(k + 1) * 69);
    }
    if (strip.length < 2 || low < 0.5) continue;
    const sections: number[] = [];
    let previous = -1;
    for (const row of strip) {
      const k = row < 0 ? ~row : row,
        i = row < 0 ? k + 1 : k,
        j = row < 0 ? k : k + 1;
      const half = carriage.getZ(i);
      const profile = channelSection(half + 0.16);
      const id = batch.position.length / 3;
      sections.push(id);
      for (const [d, y, color] of profile) {
        const f = 0.5 + (0.5 * d) / half;
        batch.vertex(
          (lerp(p.getX(i), p.getX(j), f) - batch.ox) * 69,
          lerp(p.getY(i), p.getY(j), f) * 69 + y,
          (lerp(p.getZ(i), p.getZ(j), f) - batch.oz) * 69,
          color,
        );
      }
      if (previous >= 0) connectBeams(batch, previous, id, profile.length);
      else channelEnd(batch, id);
      previous = id;
    }
    channelEnd(batch, previous);
    channelRails(batch, sections);
    spans++;
  }
  return spans;
}

export function soffits(
  batch: Details,
  graph: Graph,
  e: Link,
  samples: Station[],
  height: Height,
  deck: Height,
  masks: Uint8Array,
) {
  const a = join(e, e.a),
    b = join(e, e.b);
  const count = Math.max(1, Math.round((e.width - 0.6) / 2.2));
  const n = Math.ceil(e.metres / 7.2);
  // Check every terrain station, even if the beam below it can share
  // one plane with its neighbours. Never bridge a cut or an opening.
  const profileAt = (i: number) => {
    const m = (i / n) * (e.metres + a.extend + b.extend) - a.extend;
    const x = e.a.x + (e.dx * m) / 69,
      z = e.a.z + (e.dz * m) / 69;
    const y = deck(x, z);
    return { x, z, y, gap: y - height(x, z) * 69 };
  };
  const rows = Array.from({ length: n + 1 }, (_, i) => {
    const p = profileAt(i);
    return p.gap < 0.32 ? undefined : p;
  });

  // At a true landing the final beam can end one full bay before
  // the asphalt touches ground. Run only its shallow slab into dry
  // grade. Reject internal cuts, steep drops and crossing paths.
  function landing(i: number, step: number) {
    for (let k = i + step; k >= 0 && k <= n; k += step) if (rows[k]) return;
    const strip: (SectionPoint & { y: number; half: number })[] = [];
    let width = 0,
      skew = 1;
    for (let j = 0; j <= 2; j++) {
      const k = i + j * step;
      if (k < 0 || k > n || masks[k]) return;
      const { x, z, y, gap } = rows[k] ?? profileAt(k);
      if (gap > 1.4 || gap < 0.035 || y - gap < 0.12) return;
      const t = k / n,
        half = lerp(a.w, b.w, t),
        nx = lerp(a.x, b.x, t) / half,
        nz = lerp(a.z, b.z, t) / half;
      // The centre can already touch a cross slope where the outer
      // edge is still airborne or the opposite edge has risen above it.
      for (const d of [-half, half]) {
        const u = x + (nx * d) / 69,
          v = z + (nz * d) / 69;
        const soil = height(u, v) * 69;
        if (
          soil < 0.12 ||
          Math.abs(y - deck(u, v)) > 0.06 ||
          (gap <= 0.1 && y - soil > 0.14)
        )
          return;
      }
      width = Math.max(width, half);
      skew = Math.max(skew, Math.abs(nx * e.dx + nz * e.dz) * half);
      strip.push({ x, z, y, nx, nz, half });
      if (gap <= 0.1) break;
      if (j === 2) return;
    }
    // Bound the full swept width between samples, including the
    // skew of both mitres. Test shorter steps to leave parallel
    // ramps clear without missing a road crossing between rows.
    const r = Math.hypot(width + 0.12, skew);
    for (let j = 1; j < strip.length; j++) {
      const p = strip[j - 1],
        q = strip[j];
      for (let k = j === 1 ? 0 : 1; k <= 4; k++) {
        const x = lerp(p.x, q.x, k / 4),
          z = lerp(p.z, q.z, k / 4);
        if (
          graph.nearLane(x, z, r, (v) => v !== e) ||
          samples.some(
            (v) =>
              ((x - v.x) * 69) ** 2 + ((z - v.z) * 69) ** 2 <
              (r + v.width * 0.5) ** 2,
          )
        )
          return;
      }
    }
    if (step < 0) strip.reverse();
    let end = -1;
    for (const p of strip) {
      const w = p.half;
      const id = batch.row(p, p.y, [
        [-w, -0.1, 0x919893],
        [-w, -0.39, 0x666c69],
        [w, -0.39, 0x666c69],
        [w, -0.1, 0x919893],
      ]);
      if (end >= 0) {
        batch.strip(end, id, 4);
        batch.faces.push(end, id, end + 3, end + 3, id, id + 3);
      }
      end = id;
    }
  }
  let previous = -1;
  for (let i = 0; i <= n; i++) {
    const row = rows[i];
    if (!row) {
      if (previous >= 0) beamEnd(batch, previous, count);
      previous = -1;
      continue;
    }
    const { x, z, y } = row,
      open = masks[i],
      left = rows[i - 1],
      right = rows[i + 1];
    if (!left && right && i > 0) landing(i, -1);
    if (!right && left && i < n) landing(i, 1);
    // Equal-width mitres differ only along the link: a level sweep
    // stays planar. On a grade require a pure translation as well.
    if (
      left &&
      right &&
      a.w === b.w &&
      open === masks[i - 1] &&
      open === masks[i + 1] &&
      ((left.y === y && right.y === y) ||
        (a.x === b.x &&
          a.z === b.z &&
          Math.abs(left.y + right.y - 2 * y) < 1e-9))
    )
      continue;
    const t = i / n,
      half = lerp(a.w, b.w, t),
      nx = lerp(a.x, b.x, t) / half,
      nz = lerp(a.z, b.z, t) / half;
    const profile = section(half + 0.16, count);
    if (open)
      for (const point of profile) {
        if ((point[0] > 0 ? 1 : 2) & open) point[1] = Math.min(point[1], -0.13);
      }
    const id = batch.row({ x, z, nx, nz }, y, profile);
    if (previous >= 0) connectBeams(batch, previous, id, profile.length);
    else beamEnd(batch, id, count);
    previous = id;
    if (i === n) beamEnd(batch, id, count);
  }

  // Reject a support over any mapped street, or inside the travelled
  // cross-section even where a source link is missing. Use a regular
  // spacing anchored to the bridge link, independent of the eye.
  if (e.metres < 18) return;
  const spans = Math.ceil(e.metres / 31);
  for (let i = 0; i <= spans; i++) {
    const m = 4 + ((e.metres - 8) * i) / spans;
    const x = e.a.x + (e.dx * m) / 69,
      z = e.a.z + (e.dz * m) / 69;
    const y = deck(x, z),
      ground = height(x, z) * 69;
    if (
      y - ground < 3.5 ||
      graph.nearLane(
        x,
        z,
        4.25,
        (q) => q !== e && (q.detail?.layer ?? 0) < (e.detail?.layer || 1),
      )
    )
      continue;
    if (
      samples.some(
        (q) =>
          ((q.x - x) * 69) ** 2 + ((q.z - z) * 69) ** 2 <
          (q.width * 0.5 + 5.5) ** 2,
      )
    )
      continue;
    const frame = { x, z, nx: e.dz, nz: -e.dx };
    const top = y - 2.32;
    const width = Math.min(e.width * 0.55, 2.16);
    batch.post(
      frame,
      ground - 1.8,
      0,
      0,
      width,
      1.36,
      top - ground + 1.86,
      0x747669,
      0xbabbb2,
    );
    batch.post(frame, top, 0, 0, e.width * 0.8, 1.51, 0.78, 0x95998e, 0xc3cac1);
    for (let k = 0; k < count; k++) {
      const r = ((k + 0.5) / count - 0.5) * (e.width - 0.72);
      batch.post(frame, y - 1.54, r, 0, 0.67, 0.64, 0.37, 0x656761, 0x3d4547);
    }
  }
}

// The marked bridge ends before the road reaches natural grade. Give
// the estimated fill a continuous cap, following the very same junction
// mitres and vertical curve. Never extend a solid wall across a lower way.
export function abutment(
  batch: Details,
  graph: Graph,
  e: Link,
  samples: Station[],
  height: Height,
  deck: Height,
) {
  const a = join(e, e.a),
    b = join(e, e.b);
  const n = Math.ceil(e.metres / 7.2);
  let previous = -1;
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      m = t * (e.metres + a.extend + b.extend) - a.extend;
    const x = e.a.x + (e.dx * m) / 69,
      z = e.a.z + (e.dz * m) / 69;
    const y = deck(x, z),
      gap = y - height(x, z) * 69;
    if (gap < 0.21 && previous < 0) continue;
    const w = lerp(a.w, b.w, t);
    const nx = lerp(a.x, b.x, t) / w,
      nz = lerp(a.z, b.z, t) / w;
    const adjacent =
      graph.nearLane(
        x,
        z,
        w + 4.1,
        (q) =>
          q !== e && q.kind <= 10 && Math.abs(q.dx * e.dz - q.dz * e.dx) > 0.18,
      ) ||
      samples.some(
        (s) =>
          ((s.x - x) * 69) ** 2 + ((s.z - z) * 69) ** 2 <
            (w + s.width / 2 + 3.9) ** 2 &&
          Math.abs(s.dx * e.dz - s.dz * e.dx) > 0.18,
      );
    const ground = (side: number) =>
      height(x + (side * w * nx) / 69, z + (side * w * nz) / 69) * 69;
    const bottom = adjacent
      ? 0.31
      : Math.max(0.33, y - Math.min(ground(-1), ground(1)) + 0.39);
    const id = batch.row({ x, z, nx, nz }, y, [
      [-w + 0.11, -bottom, 0x474d4d],
      [-w + 0.11, -0.29, 0x93948e],
      [-w - 0.035, -0.24, 0x626760],
      [-w - 0.035, -0.13, 0x9b9d98],
      [-w + 0.018, -0.079, 0x838682],
      [-w + 0.27, -0.079, 0x5a5b58],
      [w - 0.27, -0.079, 0x5a5b58],
      [w - 0.018, -0.079, 0x838682],
      [w + 0.035, -0.13, 0x9b9d98],
      [w + 0.035, -0.24, 0x626760],
      [w - 0.11, -0.29, 0x93948e],
      [w - 0.11, -bottom, 0x474d4d],
    ]);
    if (previous >= 0) batch.strip(previous, id, 12);
    else batch.cap(id, 12);
    previous = id;
    if (gap < 0.21 || i === n) {
      batch.cap(id, 12);
      previous = -1;
    }
  }
}
