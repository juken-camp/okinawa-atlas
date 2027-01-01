import * as T from "three";
import { simplifyRails } from "./chords.ts";
import { BRIDGE, roadSpan, SIDEWALK, UNPAVED } from "../street-profile.ts";
import type { Details } from "./details.ts";
import type { Station } from "./openings.ts";

type Section = {
  s: Station;
  inner: number;
  outer: number;
  lift: number;
  kerb: number;
  extension?: number;
  dy?: number;
};
type Height = (x: number, z: number) => number;
// A route endpoint need not be the end of a street. Extend only a
// locally observed path, on the very same edge, short of any junction.
// Do not add extended vertices to the route or to its camera profile.
function continuePath(
  g: T.BufferGeometry,
  run: Section[],
  side: number,
  ground: Height,
  dir: number,
) {
  const head = dir < 0 ? run[0] : run[run.length - 1];
  const { s } = head,
    e = s.link;
  const trace = side > 0 ? s.beyondL : s.beyondR;
  if (
    !e ||
    !trace ||
    s.span ||
    s.bits & BRIDGE ||
    Math.abs(s.nz * e.dx - s.nx * e.dz) < 0.996
  )
    return;
  const end = dir * (s.forward ? 1 : -1) > 0 ? e.b : e.a;
  const distance = dir * ((end.z - s.z) * s.nx - (end.x - s.x) * s.nz) * 69;
  const reach = Math.min(
    11.5,
    trace - 0.4,
    distance - Math.max(4, e.width * 0.75),
  );
  if (reach < 2) return;
  const initial = g.attributes.position.getY(2 * s.index);
  const n = Math.ceil(reach / 1.5);
  for (let i = 1; i <= n; i++) {
    const d = (dir * i * reach) / n;
    const x = s.x - (d * s.nz) / 69,
      z = s.z + (d * s.nx) / 69;
    const level = ground(x, z) + 0.00095;
    const dy =
      T.MathUtils.clamp((level - initial) * 69, -1, 1) *
      T.MathUtils.smoothstep(Math.abs(d), head.inner + 2.6, 22);
    const row = { ...head, s: { ...s, x, z, m: s.m + d }, extension: d, dy };
    if (dir < 0) run.unshift(row);
    else run.push(row);
  }
}

// Store only numbers in the window; a camera callback must not keep a
// complete graph and its tiles alive. Distances are metres along and left.
function elevations(geo: T.BufferGeometry, samples: Station[]) {
  const start = samples[0].index;
  const count = samples.length;
  const heights = new Float32Array(count * 6);
  const joined = new Uint8Array(count * 2);
  const last = samples[count - 1];
  const step = last.m / (last.index || 1);
  const length = step * (geo.attributes.uv.count / 2 - 1);
  geo.userData.footLift = (m: number, lateral: number) => {
    if (!(step > 0 && m >= 0 && m <= length + 1e-7 && Number.isFinite(lateral)))
      return 0;
    const u = m / step - start,
      i = Math.min(count - 2, Math.floor(u)),
      k = i * 6 + (lateral > 0 ? 3 : 0);
    if (i < 0 || u > count - 1 + 1e-7 || !joined[k / 3 + 2]) return 0;
    const at = (n: number) =>
      T.MathUtils.lerp(heights[k + n], heights[k + n + 6], u - i);
    const r = Math.abs(lateral);
    return r >= at(0) && r < at(1) ? at(2) : 0;
  };
  return (row: Section, side: number, connected: boolean) => {
    if (row.extension) return;
    const k = (row.s.index - start) * 6 + (side > 0 ? 3 : 0);
    if (connected) joined[k / 3] = 1;
    heights[k] = row.inner + 0.166;
    heights[k + 1] = row.outer - 0.024;
    heights[k + 2] = row.lift;
  };
}

// A broad margin is not sufficient evidence for a raised kerb. Leave a
// separately mapped path to its own surface unless we actually intersected
// that path in the cross-section survey. Never build across a side street.
function footway(g: T.BufferGeometry, s: Station, side: number) {
  const left = side > 0;
  const outer = s.width / 2 + (left ? s.vergeL : s.vergeR);
  const inner =
    s.width / 2 +
    (left ? Math.max(s.shoulderL ?? 0, s.fillet ?? 0) : (s.shoulderR ?? 0));
  const kind = left ? s.sideL : s.sideR;
  const mapped =
    kind === 2 || (!kind && s.bits & SIDEWALK && !s.sideL && !s.sideR);
  const i = s.index * 2;
  const half = (g.attributes.uv.getX(i + 1) - 0.5) * roadSpan;
  if (
    !mapped ||
    s.bits & UNPAVED ||
    (left ? s.paveL : s.paveR) < 1 ||
    s.width < 2.6 ||
    (left ? s.left : s.right) > 0.034 ||
    outer - inner < 0.84 ||
    outer > half - 0.015 ||
    (s.link?.kind ?? 0) > 10 ||
    s.median?.side === side ||
    s.pavedGap?.side === side
  )
    return;
  const { markM, crossingM } = g.attributes;
  // Estimate the semi-flat section independently of the kerb top.
  // MLIT ordinance 116 (2006), articles 7 to 9. No assumption that a
  // particular street actually meets that standard.
  const cut = markM.getZ(i) > 0 && Math.abs(crossingM.getX(i)) < 2.32;
  return {
    s,
    inner,
    outer,
    lift: cut ? 0.02 : s.span ? 0.12 : 0.05,
    kerb: cut ? 0.02 : s.span ? 0.128 : 0.15,
  };
}

// Never put the *inferred* raised portion of a kerb across the walking
// line where the route steps on or off a pavement. Use a flush transition
// to the existing footway top. This is not evidence of a marked crossing.
// The line has been fitted for the entire window, not the current eye.
function entries(run: Section[], side: number) {
  const lo = -0.38,
    hi = 0.54;
  for (const r of run) {
    if (r.s.span) continue;
    const gap = side * r.s.offset - r.inner;
    if (gap >= lo && gap <= hi) r.kerb = r.lift;
  }
  for (const dir of [-1, 1]) {
    for (
      let i = dir > 0 ? 1 : run.length - 2;
      i >= 0 && i < run.length;
      i += dir
    ) {
      const r = run[i],
        p = run[i - dir];
      if (r.s.span) continue;
      // The path enters the flush band between sample rows. Start the
      // slope at the actual crossing of the interpolated gap.
      let ramp = Math.abs(r.s.m - p.s.m) * 0.045;
      const gap = side * r.s.offset - r.inner;
      if (!p.s.span && (gap < lo || gap > hi)) {
        const old = side * p.s.offset - p.inner;
        const boundary = gap < lo ? lo : hi;
        const f = gap === old ? 1 : (gap - boundary) / (gap - old);
        if (f > 0 && f < 1) ramp *= f;
      }
      r.kerb = Math.max(r.lift, Math.min(r.kerb, p.kerb + ramp));
    }
  }
}

function runs(
  g: T.BufferGeometry,
  samples: Station[],
  station: number,
  side: number,
  ground: Height,
) {
  const out: Section[][] = [];
  let run: Section[] = [];
  function end() {
    if (run.length >= 4) {
      // Taper at the ends of the *evidence*, not at the camera. Bridge
      // footways can meet the head of the route at full height.
      if (run[0].s.index === 0) continuePath(g, run, side, ground, -1);
      if (run[run.length - 1].s.index === g.attributes.position.count / 2 - 1)
        continuePath(g, run, side, ground, 1);
      const first = run[0].s.m,
        last = run[run.length - 1].s.m;
      const a = run[0].s.index === 0 && !run[0].extension,
        b =
          run[run.length - 1].s.index === g.attributes.position.count / 2 - 1 &&
          !run[run.length - 1].extension;
      for (const row of run) {
        const m = row.s.m;
        const d = Math.min(a ? 4 : m - first, b ? 4 : last - m);
        row.lift = Math.min(row.lift, 0.009 + 0.044 * d);
        row.kerb = Math.min(row.kerb, 0.012 + 0.079 * d);
      }
      if (g.userData.walk) entries(run, side);
      out.push(run);
    }
    run = [];
  }
  for (const s of samples) {
    const row =
      s.m >= station - 473 && s.m <= station + 623
        ? footway(g, s, side)
        : undefined;
    const q = run[run.length - 1];
    if (
      !row ||
      (q &&
        (s.nx * q.s.nx + s.nz * q.s.nz < 0.91 ||
          Math.abs(q.inner - row.inner) > 0.62 ||
          Math.abs(q.outer - row.outer) > 0.93))
    )
      end();
    if (row) run.push(row);
  }
  end();
  return out;
}

// Identical kerb and joint dimensions on a raised path continuing
// past the end of the live travel ribbon.
export function kerbProfile(
  side: number,
  inner: number,
  top: number,
  lift: number,
): [number, number, number][] {
  return [
    [side * inner, -0.14, 0x52514d],
    [side * inner, 0.001, 0x494741],
    [side * (inner + 0.012), top * 0.74, 0x8e8c82],
    [side * (inner + 0.035), top, 0xacaa9f],
    [side * (inner + 0.144), top, 0x9f9c90],
    [side * (inner + 0.166), lift - 0.012, 0x77786e],
  ];
}

// Only the front chamfer and the outside edge need a separate material.
// The walk itself inherits the entire road shader, including the live
// guide, wetness, contact map, crossing frame, weather and shadow pass.
function faces(b: Details, g: T.BufferGeometry, run: Section[], side: number) {
  let previous = -1;
  const base = (r: Section) =>
    g.attributes.position.getY(r.s.index * 2) * 69 + (r.dy ?? 0);
  // Keep the shader's full-resolution station pairs for the horizontal
  // sheet. Only the exposed vertical faces may share a longer chord.
  const knots = simplifyRails(
    run.map((r) => r.s),
    0,
    run.length - 1,
    (_, i) => {
      const r = run[i];
      return [r.inner * side, r.outer * side, base(r) + r.kerb];
    },
    0.009,
    0.0035,
  );
  for (const j of knots) {
    const { s, inner, outer, lift, kerb: top } = run[j];
    const y = base(run[j]);
    const k = b.row(s, y, [
      ...kerbProfile(side, inner, top, lift),
      [side * (outer - 0.16), lift - 0.022, 0x898676],
      [side * (outer - 0.03), lift - 0.009, 0x949184],
      [side * outer, lift - 0.036, 0x898574],
      [side * outer, -0.32, 0x5c5b50],
    ]);
    b.kerbs.push(k, s.m);
    if (previous >= 0) {
      b.strip(previous, k, 6);
      b.strip(previous + 6, k + 6, 4);
    } else b.cap(k, 10);
    previous = k;
  }
  b.cap(previous, 10);
}

function build(
  b: Details,
  g: T.BufferGeometry,
  samples: Station[],
  station: number,
  ground: Height,
) {
  const remember = elevations(g, samples);
  const source: number[] = [],
    distance: number[] = [],
    extra: number[] = [],
    heights: number[] = [],
    indices: number[] = [];
  const { position, uv } = g.attributes;
  let lengthM = 0;
  for (const side of [-1, 1]) {
    for (const run of runs(g, samples, station, side, ground)) {
      faces(b, g, run, side);
      lengthM += run[run.length - 1].s.m - run[0].s.m;
      let first = true;
      for (const row of run) {
        const { s, inner, outer, lift } = row;
        remember(row, side, !first);
        const i = source.length;
        if (!first) indices.push(i - 2, i - 1, i, i, i - 1, i + 1);
        first = false;
        const a = inner + 0.114,
          c = outer - 0.024;
        for (const d of side > 0 ? [a, c] : [-c, -a]) {
          source.push(s.index * 2);
          distance.push(d);
          heights.push(lift + (row.dy ?? 0));
          extra.push(row.extension ?? 0);
        }
      }
    }
  }
  g.userData.raisedM = lengthM;
  if (!indices.length) return;
  const top = new T.BufferGeometry();
  for (const [name, base] of Object.entries(g.attributes)) {
    const { itemSize, normalized } = base;
    const Storage = base.array.constructor as T.TypedArrayConstructor;
    const dst = new T.BufferAttribute(
      new Storage(source.length * itemSize),
      itemSize,
      normalized,
    );
    for (let j = 0; j < source.length; j++) {
      const i = source[j];
      if (name === "position") {
        const f =
          0.5 + distance[j] / (roadSpan * (uv.getX(i + 1) - uv.getX(i)));
        dst.setXYZ(
          j,
          T.MathUtils.lerp(position.getX(i), position.getX(i + 1), f),
          position.getY(i) + heights[j] / 69,
          T.MathUtils.lerp(position.getZ(i), position.getZ(i + 1), f),
        );
        if (extra[j]) {
          const axis = g.attributes.crossAxis;
          dst.setX(j, dst.getX(j) - (extra[j] * axis.getY(i)) / 69);
          dst.setZ(j, dst.getZ(j) + (extra[j] * axis.getX(i)) / 69);
        }
      } else if (name === "uv")
        dst.setXY(j, 0.5 + distance[j] / roadSpan, uv.getY(i) + extra[j]);
      else {
        dst.copyAt(j, base as T.BufferAttribute, i);
        if (extra[j]) {
          if (name === "paving") dst.setW(j, base.getW(i) + 64);
          if (name === "markM") dst.setXYZ(j, -1000, -1000, 0);
          if (name === "stationChange") dst.setXYZW(j, 0, 0, 0, 0);
        }
      }
    }
    top.setAttribute(name, dst);
  }
  top.userData.asphaltOrigin = g.userData.asphaltOrigin;
  top.userData.paintScale = g.userData.paintScale;
  top.setIndex(indices);
  return top;
}

export function pavements(scene: T.Scene, ground: Height) {
  let owner: T.BufferGeometry | undefined;
  let sheet: T.Mesh | undefined;
  function dispose() {
    if (owner) {
      delete owner.userData.footLift;
      owner = undefined;
    }
    if (!sheet) return;
    sheet.removeFromParent();
    sheet.geometry.dispose();
    // ribbon.material is owned by the player.
    sheet = undefined;
  }
  return {
    dispose,
    update(
      b: Details,
      geo: T.BufferGeometry,
      samples: Station[],
      station: number,
    ) {
      dispose();
      geo.userData.raisedM = 0;
      const ribbon = scene.children.find(
        (m): m is T.Mesh => m instanceof T.Mesh && m.geometry === geo,
      );
      if (!ribbon) return;
      owner = geo;
      const top = build(b, geo, samples, station, ground);
      if (!top) return;
      sheet = new T.Mesh(top, ribbon.material);
      sheet.name = "road-pavement";
      sheet.receiveShadow = true;
      sheet.renderOrder = ribbon.renderOrder + 1;
      ribbon.add(sheet);
    },
  };
}
