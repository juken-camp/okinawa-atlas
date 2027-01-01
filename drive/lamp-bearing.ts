import type { WaysideRow } from "./tree-lines.ts";

// Way IDs are absent from the compact wayside pages. The ordered XY check
// binds the small heading table to *these* coordinates rather than relying
// on order alone. Never attach an old orientation to a replacement lamp.
export function lampPage(lights: readonly WaysideRow[]) {
  let stamp = 0x811c9dc5;
  for (const [, x, z] of lights) {
    stamp = Math.imul(stamp ^ Math.round(x * 10), 0x01000193);
    stamp = Math.imul(stamp ^ Math.round(z * 10), 0x01000193);
  }
  return stamp >>> 0;
}

type Way = [number, number, number, number, number];
export type Aim = { yaw: number; scale: number };

// Local +X is the overhang of road-lamp.glb, and Three rotates it
// towards -Z. Refuse to infer the normal from a remote or end-on line.
export function nearestLightFace(x: number, z: number, ways: Way[]) {
  let aim: Aim | undefined,
    cost = Infinity;
  for (const [w, u, v, a, b] of ways) {
    const dx = a - u,
      dz = b - v,
      sq = dx * dx + dz * dz;
    if (sq < 1 || !(w > 0)) continue;
    const t = ((x - u) * dx + (z - v) * dz) / sq;
    const end = Math.abs(t - Math.max(0, Math.min(1, t))) * Math.sqrt(sq);
    if (end > 2.5) continue;
    const side = (u - x) * dz - (v - z) * dx;
    const d = Math.abs(side) / Math.sqrt(sq);
    const gap = d - w * 0.5;
    if (gap < -0.35 || gap > 6 || d < 0.8) continue;
    const score = Math.abs(gap - 0.9) + end * 1.55 + (w < 3 ? 0.65 : 0);
    if (score < cost) {
      const sign = side > 0 ? 1 : -1;
      aim = {
        yaw: Math.atan2(sign * dx, sign * dz),
        scale: w < 3 ? 1 : w < 7.4 ? 2 : 3,
      };
      cost = score;
    }
  }
  return aim;
}

const digits =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
// Two base64 digits. Top two bits select a size class. The remaining
// ten bits cover the circle. Zero means there is no suitable frontage.
export function encodeAim(aim?: Aim) {
  if (!aim) return "AA";
  const n = (aim.scale << 10) | (Math.round((512 / Math.PI) * aim.yaw) & 1023);
  return digits[n >> 6] + digits[n & 63];
}

export function decodeLights(
  rows: WaysideRow[],
  record?: readonly (string | number)[],
) {
  const out = new Map<WaysideRow, Aim>();
  if (!record) return out;
  const lights = rows.filter((r) => r[0] === "light");
  const [check, chars] = record;
  if (
    typeof chars !== "string" ||
    lampPage(lights) !== check ||
    chars.length !== lights.length * 2
  )
    return out;
  for (let i = 0; i < lights.length; i++) {
    const a = digits.indexOf(chars[2 * i]),
      b = digits.indexOf(chars[2 * i + 1]);
    if (a < 0 || b < 0) {
      out.clear();
      return out;
    }
    const n = (a << 6) | b;
    if (n >= 1024)
      out.set(lights[i], { scale: n >> 10, yaw: ((n & 1023) * Math.PI) / 512 });
  }
  return out;
}

// Preserve the existing instance budget. Neither a distant row with a low
// OSM id nor the loading order of adjacent pages should consume it first.
export function nearbyLights(
  rows: readonly WaysideRow[],
  ox: number,
  oz: number,
) {
  const result: { row: WaysideRow; x: number; z: number; d: number }[] = [];
  for (const row of rows) {
    if (row[0] !== "light") continue;
    const x = row[1] - ox,
      z = row[2] - oz;
    const d = x * x + z * z;
    if (d <= 160 * 160) result.push({ row, x, z, d });
  }
  return result.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);
}

// Point, post and luminaire are different things. Only the first is mapped.
// No reliable bearing on the source page: retain the previous route-based
// normal only where the route really is close enough to light.
export function lightPose(
  aim: Aim | undefined,
  x: number,
  z: number,
  p: {
    x: number;
    z: number;
    dx: number;
    dz: number;
    d: number;
    w: number;
    under?: number;
  },
) {
  if (p.under || p.d < p.w * 0.5 + 0.28) return;
  if (aim)
    return {
      yaw: aim.yaw,
      height: aim.scale === 1 ? 5.15 : aim.scale === 3 ? 8.8 : 7.64,
    };
  const side = p.dz * (x - p.x) - p.dx * (z - p.z);
  if (p.d - p.w * 0.5 > 6 || Math.abs(side) < 0.75) return;
  return {
    yaw: Math.atan2(p.dx, p.dz) + (side > 0 ? Math.PI : 0),
    height: 7.64,
  };
}
