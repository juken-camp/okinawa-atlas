import type { AmenityRow } from "../amenity-data.ts";
import { seedAt } from "./canopy.ts";

export type Fixture = {
  kind: "自販機" | "ポスト" | "ベンチ";
  x: number;
  z: number;
  yaw: number;
  directed: boolean;
  features: number;
  seed: number;
};
export type PlacedFixture = Fixture & {
  width: number;
  depth: number;
  y: number;
  range: number;
  near: boolean;
  surfaceY: number;
};

export function fixtureIndex(rows: AmenityRow[]) {
  const out: Fixture[] = [];
  for (const [kind, lon, lat, , , direct, hint = -1, features = 0] of rows) {
    if (kind !== "自販機" && kind !== "ポスト" && kind !== "ベンチ") continue;
    // Don't invent a support or a wall for an attached receptacle.
    if (kind === "ポスト" && features === 1) continue;
    const x = (((lon + 180) / 360) * 4096 - 3504) * 8832;
    const z =
      ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 2048 -
        1736) *
      8832;
    // Local +Z looks out of the cabinet. North in the world is -Z.
    const bearing = direct >= 0 ? direct : hint;
    if (!Number.isFinite(x + z + bearing) || bearing < 0 || bearing >= 360)
      continue;
    out.push({
      kind,
      x,
      z,
      features,
      seed: seedAt(Math.round(x * 8), Math.round(z * 8)),
      yaw: ((180 - bearing) * Math.PI) / 180,
      directed: direct >= 0,
    });
  }
  return out;
}

export function dimensions(k: Fixture) {
  if (k.kind === "ベンチ") {
    const seats = k.features >> 5;
    return {
      width: seats ? Math.min(3.3, 0.55 * seats + 0.08) : 1.68,
      depth: 0.54,
    };
  }
  if (k.kind === "ポスト") return { width: 0.63, depth: 0.47 };
  return { width: k.seed % 4 === 0 ? 0.99 : 1.14, depth: 0.79 };
}

type Site = {
  compact: boolean;
  ground: (x: number, z: number) => number;
  surface: (x: number, z: number) => number | undefined;
  reserved: (x: number, z: number) => boolean;
  blocked: (x: number, z: number, r: number) => boolean;
  clear: (x: number, z: number, edge: number, eye: number) => boolean;
  underground: (x: number, z: number) => boolean;
  occupy: (x: number, z: number) => void;
};

export function nearbyFixtures(
  all: Fixture[],
  ox: number,
  oz: number,
  mobile: boolean,
) {
  const reach = mobile ? 88 : 118;
  return all
    .filter((p) => Math.abs(p.x - ox) <= reach && Math.abs(p.z - oz) <= reach)
    .map((p) => ({
      ...p,
      x: p.x - ox,
      z: p.z - oz,
      range: Math.hypot(p.x - ox, p.z - oz),
    }))
    .filter((p) => p.range <= reach)
    .sort((a, b) => a.range - b.range || a.seed - b.seed);
}

export function fittedFixtures(
  candidates: ReturnType<typeof nearbyFixtures>,
  site: Site,
) {
  // Stable priority within a bank of closely spaced points. Changing
  // the camera origin must not swap the visible machine for its neighbour.
  const placed: PlacedFixture[] = [];
  const limit = site.compact ? 14 : 24;
  const ordered = candidates
    .slice(0, limit * 3)
    .sort(
      (a, b) =>
        Number(b.directed) - Number(a.directed) ||
        a.seed - b.seed ||
        a.x - b.x ||
        a.z - b.z,
    );
  for (const q of ordered) {
    const { x, z, yaw, kind } = q;
    const { width, depth } = dimensions(q);
    const r = Math.hypot(width, depth) * 0.5;
    if (
      !site.clear(x, z, r + 0.08, r + 0.78) ||
      site.underground(x, z) ||
      site.blocked(x, z, r + 0.12)
    )
      continue;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    // Compare oriented rectangles in both local frames. A pair sharing
    // a kerb can be closer than the sum of their diagonal radii.
    if (
      placed.some((p) => {
        const dx = p.x - x,
          dz = p.z - z;
        if (Math.hypot(dx, dz) > r + Math.hypot(p.width, p.depth) * 0.5 + 0.05)
          return false;
        const across = Math.abs(Math.cos(yaw - p.yaw)),
          into = Math.abs(Math.sin(yaw - p.yaw));
        const ca = Math.cos(p.yaw),
          sa = Math.sin(p.yaw);
        return (
          Math.abs(dx * c - dz * s) * 2 <
            width + across * p.width + into * p.depth + 0.078 &&
          Math.abs(dx * s + dz * c) * 2 <
            depth + across * p.depth + into * p.width + 0.078 &&
          Math.abs(dx * ca - dz * sa) * 2 <
            p.width + across * width + into * depth + 0.078 &&
          Math.abs(dx * sa + dz * ca) * 2 <
            p.depth + across * depth + into * width + 0.078
        );
      })
    )
      continue;
    const h: number[] = [];
    const check = (a: number, b: number, height: boolean) => {
      const u = x + a * c + b * s,
        v = z - a * s + b * c;
      if (site.reserved(u, v) || site.blocked(u, v, 0.14)) return false;
      if (height) {
        const y = site.surface(u, v) ?? site.ground(u, v);
        if (!Number.isFinite(y)) return false;
        h.push(y);
      }
      return true;
    };
    if (!check(0, 0, true)) continue;
    // Leave room at the payment panel or mail slot. A post can block the
    // door even when the cabinet itself does not intersect its footprint.
    if (
      kind !== "ベンチ" &&
      site.blocked(
        x + s * (depth * 0.5 + 0.32),
        z + c * (depth * 0.5 + 0.32),
        Math.min(0.48, width * 0.45),
      )
    )
      continue;
    const edge = (extent: number, side: number, along: boolean) => {
      const count = Math.ceil(extent / 0.25);
      for (let j = 0; j <= count; j++) {
        const span = (j / count - 0.5) * extent;
        if (!along && (j === 0 || j === count)) continue;
        const support = j === 0 || j === count;
        if (!check(along ? span : side, along ? side : span, support))
          return false;
      }
      return true;
    };
    if (
      !edge(width, depth * 0.5, true) ||
      !edge(width, -depth * 0.5, true) ||
      !edge(depth, width * 0.5, false) ||
      !edge(depth, -width * 0.5, false)
    )
      continue;
    // The concrete rails can sink into the ground. Don't levitate a
    // machine or let a bench span a kerb, embankment or missing patch.
    const high = Math.max(...h);
    if (high - Math.min(...h) > (kind === "ベンチ" ? 0.111 : 0.084)) continue;
    placed.push({
      ...q,
      y: high,
      surfaceY: h[0],
      width,
      depth,
      near: q.range < (site.compact ? 29 : 46),
    });
  }
  const selected = placed
    .sort((a, b) => a.range - b.range || a.seed - b.seed)
    .slice(0, limit);
  for (const { x, z, width, depth, yaw } of selected) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const count = Math.ceil(width / 0.45);
    for (let j = 0; j <= count; j++) {
      const side = (j / count - 0.5) * (width - 0.24);
      for (const offset of [depth * 0.32, -depth * 0.32]) {
        site.occupy(x + c * side + s * offset, z - s * side + c * offset);
      }
    }
    site.occupy(x, z);
  }
  return selected;
}
