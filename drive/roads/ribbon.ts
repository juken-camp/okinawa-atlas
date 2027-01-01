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
  half: number,
) {
  const sign = i ? 1 : -1;
  const dx = p.x - other.x,
    dz = p.z - other.z;
  const length = Math.hypot(dx, dz);
  if (!length || !half) return;
  // Narrow paths allow a 32 cm offset, 27 cm half-width and head sway.
  const radius = Math.min(half, 0.65) / (69 * length);
  const covers = (a: number, b: number, u: number, v: number) => {
    const nx = sign * (b - v),
      nz = sign * (u - a);
    // The two body edges must both be on the inside of the end plane.
    return (
      (a + u - 2 * p.x) * nx + (b + v - 2 * p.z) * nz >=
      2 * radius * Math.abs(nx * dz - nz * dx)
    );
  };
  const j = 2 * i;
  const x = position.getX(j),
    z = position.getZ(j),
    l = position.getX(j + 1),
    r = position.getZ(j + 1);
  if (covers(x, z, l, r)) return;
  // Each edge coordinate has two bracketing floats. Search their
  // sixteen combinations in total. Never stretch through a tight turn.
  const options = (value: number, nearest: number) => {
    if (value === nearest) return [nearest];
    const step = 2 ** (Math.floor(Math.log2(Math.abs(value))) - 23);
    return [nearest, nearest + Math.sign(value - nearest) * step];
  };
  const k = 3 * j;
  const A = options(raw[k], x),
    B = options(raw[k + 2], z);
  const U = options(raw[k + 3], l),
    V = options(raw[k + 5], r);
  let best = Infinity;
  for (const a of A)
    for (const b of B)
      for (const u of U)
        for (const v of V) {
          if (!covers(a, b, u, v)) continue;
          // Prefer the original centre, then the least change to the pair.
          const cost =
            (a + u - 2 * p.x) ** 2 +
            (b + v - 2 * p.z) ** 2 +
            0.25 * ((a - x) ** 2 + (u - l) ** 2 + (b - z) ** 2 + (v - r) ** 2);
          if (cost >= best) continue;
          best = cost;
          position.setX(j, a);
          position.setZ(j, b);
          position.setX(j + 1, u);
          position.setZ(j + 1, v);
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
    coverEnd(position, vertices, 0, at(0), at(Math.min(1, look)), half[0]);
    coverEnd(
      position,
      vertices,
      count,
      at(1),
      at(Math.max(0, 1 - 0.55 * look)),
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
