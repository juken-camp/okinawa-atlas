import * as T from "three";
import { sections, traceLimits, sweepBasis } from "./sections.ts";
import { deck } from "../profile.ts";
import { roadSpan } from "../street-profile.ts";

// Walking on a distant island, rounding one world coordinate to a
// float can remove the last centimetre of guide. Round just the two
// end vertices on each end. Keep the exact path and distance function.
function coverEnd(
  position: T.BufferAttribute,
  raw: number[],
  i: number,
  p: T.Vector3,
  other: T.Vector3,
  local: T.Vector3,
  half: number,
) {
  const sign = i ? 1 : -1;
  const dx = p.x - other.x,
    dz = p.z - other.z;
  const sx = p.x - local.x,
    sz = p.z - local.z;
  const length = Math.hypot(dx, dz);
  if (!length || !half) return;
  // Narrow paths allow a 32 cm offset, 27 cm half-width and head sway.
  const radius = Math.min(half, 0.65) / (69 * length);
  // Newer players use a 1.56 m lane tangent. Preserve the existing
  // playback direction too. The path is shared between both hosts.
  const reach = Math.min(half, 0.65) / (69 * (Math.hypot(sx, sz) || 1));
  const covers = (a: number, b: number, u: number, v: number) => {
    const nx = sign * (b - v),
      nz = sign * (u - a);
    const room = ((a + u - 2 * p.x) * nx + (b + v - 2 * p.z) * nz) / 2;
    if (room < radius * Math.abs(nx * dz - nz * dx)) return 0;
    return room >= reach * Math.abs(nx * sz - nz * sx) ? 2 : 1;
  };
  const j = 2 * i;
  const x = position.getX(j),
    z = position.getZ(j),
    l = position.getX(j + 1),
    r = position.getZ(j + 1);
  const original = covers(x, z, l, r);
  if (original === 2) return;
  // Keep the old rounding if dual coverage is not possible locally.
  // A third float, one unit on the other side of nearest, may recover
  // a millimetre at a bend. Never alter the section to follow a turn.
  const options = (value: number, nearest: number, both: boolean) => {
    if (value === nearest) return [nearest];
    const step = 2 ** (Math.floor(Math.log2(Math.abs(value))) - 23);
    const delta = Math.sign(value - nearest) * step;
    const pair = [nearest, Math.fround(nearest + delta)];
    if (both) pair.push(Math.fround(nearest - delta));
    return pair;
  };
  const k = 3 * j;
  const adjacent = j - sign * 2;
  const ax = position.getX(adjacent),
    az = position.getZ(adjacent),
    bx = position.getX(adjacent + 1),
    bz = position.getZ(adjacent + 1);
  const safe = (a: number, b: number, u: number, v: number) => {
    const w = u - a,
      h = v - b;
    if (
      Math.hypot(a + u - 2 * p.x, b + v - 2 * p.z) * 34.5 > 0.019 ||
      Math.hypot(a - raw[k], b - raw[k + 2]) * 69 > 0.02 ||
      Math.hypot(u - raw[k + 3], v - raw[k + 5]) * 69 > 0.02 ||
      Math.abs(Math.hypot(w, h) * 69 - 2 * half) > 0.02 ||
      Math.abs(w * (raw[k + 5] - raw[k + 2]) - h * (raw[k + 3] - raw[k])) >
        0.002 * (w * w + h * h)
    )
      return false;
    // Both triangles must keep their original winding.
    const near = i ? w * (b - bz) - h * (a - bx) : w * (az - b) - h * (ax - a);
    const far = i
      ? (bx - ax) * (b - az) - (bz - az) * (a - ax)
      : (u - ax) * (bz - az) - (v - az) * (bx - ax);
    return near > 1e-7 && far > 1e-7;
  };
  // First retain the former best pair unchanged whenever possible.
  // Only retry where the short and long tangents genuinely differ.
  for (const both of [false, true]) {
    if (!both && original) continue;
    if (
      both &&
      (Math.abs(dx * sz - dz * sx) <= length * Math.hypot(sx, sz) * 1e-6 ||
        covers(
          position.getX(j),
          position.getZ(j),
          position.getX(j + 1),
          position.getZ(j + 1),
        ) === 2)
    )
      return;
    const A = options(raw[k], x, both),
      B = options(raw[k + 2], z, both),
      U = options(raw[k + 3], l, both),
      V = options(raw[k + 5], r, both);
    let best = Infinity;
    for (const a of A)
      for (const b of B)
        for (const u of U)
          for (const v of V) {
            const fit = covers(a, b, u, v);
            if (!fit || (both && (fit !== 2 || !safe(a, b, u, v)))) continue;
            const cost =
              (a + u - 2 * p.x) ** 2 +
              (b + v - 2 * p.z) ** 2 +
              0.25 *
                ((a - x) ** 2 + (u - l) ** 2 + (b - z) ** 2 + (v - r) ** 2);
            if (cost >= best) continue;
            best = cost;
            position.setX(j, a);
            position.setZ(j, b);
            position.setX(j + 1, u);
            position.setZ(j + 1, v);
          }
  }
}

// The road renderer owns this geometry. The player supplies the existing
// route, height field and travel mode, then binds material, scene and clock.
// Stations are left/right vertex pairs. Keep positions, deck and station
// attributes aligned for the camera, junctions, terrain and route guidance.
export function roadGeometry(
  at: (fraction: number) => T.Vector3,
  length: number,
  walking: boolean,
  height: (x: number, z: number) => number,
) {
  const vertices: number[] = [],
    uv: number[] = [];
  const count = Math.min(100000, Math.max(2, Math.ceil(length / 1.5)));
  const centres = new Float64Array((count + 1) * 2);
  let longest = 0;
  for (let i = 0; i <= count; i++) {
    const { x, z } = at(i / count);
    centres[2 * i] = x;
    centres[2 * i + 1] = z;
    if (i)
      longest = Math.max(
        longest,
        Math.hypot(x - centres[2 * i - 2], z - centres[2 * i - 1]),
      );
  }
  const { angle, half } = sections(centres, length / count, walking);
  for (let i = 0; i <= count; i++) {
    const x = centres[2 * i],
      z = centres[2 * i + 1];
    const dx = (Math.sin(angle[i]) * half[i]) / 69,
      dz = (-Math.cos(angle[i]) * half[i]) / 69;
    const y = height(x, z) + 0.002;
    const u = half[i] / roadSpan,
      m = (i * length) / count;
    uv.push(0.5 - u, m, 0.5 + u, m);
    vertices.push(x - dx, y, z - dz, x + dx, y, z + dz);
  }
  const g = new T.BufferGeometry(),
    idx: number[] = [];
  for (let i = 0; i < count * 2; i += 2)
    idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  // Use the middle of the path for both directions, even if there
  // are an odd number of intervals. The snapped origin never follows
  // the camera as it drives through a tile boundary.
  const a = count - (count % 2),
    b = count + (count % 2);
  g.userData.asphaltOrigin = new T.Vector2(
    Math.round((centres[a] + centres[b]) / 10) * 5,
    Math.round((centres[a + 1] + centres[b + 1]) / 10) * 5,
  );
  const { axes, change } = sweepBasis(centres, angle, length / count);
  g.setAttribute("crossAxis", new T.BufferAttribute(axes, 2));
  g.setAttribute("sweepChange", new T.BufferAttribute(change, 4));
  // at() is proportional to cumulative projected distance. A chord on
  // any straight section recovers the player's look-ahead in fractions.
  g.userData.look = 0.095 / (longest * count || 1);
  // A route metre is measured by the graph. Its length on the projected
  // map differs with latitude. Match the side mesh between stations too.
  const ratio = (longest * count * 69) / length;
  g.userData.paintScale = ratio > 0.8 && ratio < 1.2 ? ratio : 1;
  g.userData.traceLimits = traceLimits(centres, length / count, half);
  if (walking)
    g.userData.rightLimits = traceLimits(centres, length / count, half, -1);
  // Walking paths carry a signed station and rate. Driving routes
  // need one extra float for the return around a tight left turn.
  const components = walking ? 4 : 3;
  const lips = new Float32Array((count + 1) * components * 2);
  for (let j = 0; j < lips.length; j += components)
    lips[j] = lips[j + 1] = walking ? 0.16 : 0.56;
  g.setAttribute("vergeM", new T.BufferAttribute(lips, components));
  // Per side (right, left) material, paint evidence and surface type.
  g.setAttribute(
    "paving",
    new T.BufferAttribute(new Uint8Array((count + 1) * 8), 4),
  );
  // Stop positions on both approaches, crossing style and orientation.
  g.setAttribute(
    "crossPaint",
    new T.BufferAttribute(new Float32Array((count + 1) * 8), 4),
  );
  g.setAttribute(
    "markM",
    new T.BufferAttribute(new Float32Array((count + 1) * 8), 4),
  );
  // Per-metre derivatives of the four interpolated lateral values.
  // They are bounded by the transition slope limits in describe().
  g.setAttribute(
    "stationChange",
    new T.BufferAttribute(new Int16Array((count + 1) * 8), 4, true),
  );
  // Keep the unfiltered samples. Otherwise a surface ridge may already
  // have lifted the approaches to a tunnel by tens of metres.
  const relief = new Float32Array(count + 1);
  for (let i = 0; i <= count; i++) relief[i] = vertices[6 * i + 1];
  g.userData.relief = relief;
  const initial = deck(vertices, length);
  const position = new T.Float32BufferAttribute(vertices, 3);
  if (walking) {
    const look = g.userData.look;
    const local = Math.min(1, 1.56 / length);
    coverEnd(
      position,
      vertices,
      0,
      at(0),
      at(Math.min(1, look)),
      at(local),
      half[0],
    );
    coverEnd(
      position,
      vertices,
      count,
      at(1),
      at(Math.max(0, 1 - 0.55 * look)),
      at(1 - local),
      half[count],
    );
  }
  g.setAttribute("position", position);
  g.userData.initialDeck = initial;
  // The player keeps a reference to this callback across refreshes.
  // Read the exact same pair and interpolation as its eye and look-ahead.
  g.userData.deck = (t: number) => {
    if (!g.userData.graded) return initial(t);
    const i = T.MathUtils.clamp(t, 0, 1) * count;
    const a = Math.floor(i);
    return T.MathUtils.lerp(
      position.getY(a * 2),
      position.getY(Math.min(count, a + 1) * 2),
      i - a,
    );
  };
  g.setIndex(idx);
  g.userData.walk = walking;
  g.setAttribute(
    "offsetM",
    new T.BufferAttribute(
      new Float32Array((count + 1) * 2).fill(walking ? 0 : 1.17),
      1,
    ),
  );
  g.setAttribute(
    "crossingM",
    new T.BufferAttribute(new Float32Array((count + 1) * 2).fill(20), 1),
  );
  g.userData.source = new Uint8Array(count + 1);
  g.userData.under = new Uint8Array(count + 1);
  // Shelter and residual daylight. Keep both in a single normalized
  // attribute. This is the last available slot at WebGL 2's minimum.
  g.setAttribute(
    "cover",
    new T.BufferAttribute(new Uint8Array((count + 1) * 4), 2, true),
  );
  g.userData.tags = new Uint16Array(count + 1);
  g.setAttribute(
    "streetInfo",
    new T.BufferAttribute(new Uint8Array((count + 1) * 8), 4),
  );
  g.userData.fallback = walking ? 2 : 5.8;
  g.setAttribute(
    "roadWidth",
    new T.BufferAttribute(
      new Float32Array((count + 1) * 2).fill(g.userData.fallback),
      1,
    ),
  );
  g.setAttribute(
    "junction",
    new T.BufferAttribute(new Float32Array((count + 1) * 4), 2),
  );
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
