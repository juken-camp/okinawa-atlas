// Optional host sampler only. The small decimetre runs are derived from
// GSI elevation tiles. Do not include them in ordinary road rendering.
import { approachGuide } from "./pass-deck.ts";
import { MathUtils } from "three";
import packed from "./passes.json" with { type: "json" };
import tiles from "./tiles.json" with { type: "json" };
import type { Bore } from "./bores.ts";

type Height = (x: number, z: number) => number;
const { lerp, smoothstep } = MathUtils;
const groups = packed.groups as [number[][], number[][]][];
const tile = (x: number, z: number) =>
  7008 + Math.floor(x / 8192) + "-" + (3472 + Math.floor(z / 8192));
export function passGround(
  base: Height,
  terrain: Height,
  pages: ReadonlyMap<string, unknown>,
) {
  if (!globalThis.crypto?.subtle) return;
  const nearby = groups.filter(
    ([ends]) =>
      ends.some(([x, z]) => pages.has(tile(x, z))) &&
      ends.every(([x, z, h]) => Math.abs(base(x / 128, z / 128) * 690 - h) < 5),
  );
  if (!nearby.length) return;
  // Never activate the valley without its corresponding local t1.
  // Check the manifest and both endpoints before the lane page arrives.
  // The lane digest and segment by segment comparison still run later.
  const profiles = new Map<string, unknown[]>();
  const valid = new Set<Bore>();
  for (const [id, packet] of Object.entries(packed.profiles)) {
    if (
      !tiles.t1.includes(id) ||
      packet.length !== 4 ||
      packet[0] !== 1 ||
      typeof packet[1] !== "string" ||
      !/^[0-9a-f]{64}$/.test(packet[1]) ||
      !Array.isArray(packet[3])
    )
      return;
    for (const b of packet[3] as Bore[]) {
      if (!Array.isArray(b.line) || b.line.length < 2) return;
      if (nearby.some(([ends]) => pair(ends, b))) {
        profiles.set(id, packet);
        valid.add(b);
      }
    }
  }
  if (!nearby.every(([ends]) => Array.from(valid).some((b) => pair(ends, b))))
    return;
  const values = new Map<number, number>();
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const [, rows] of nearby)
    for (const [key, ...line] of rows) {
      const i = Math.round(key / 65536),
        j = key - i * 65536;
      left = Math.min(left, i - 1);
      right = Math.max(right, i + line.length);
      top = Math.min(top, j - 1);
      bottom = Math.max(bottom, j + 1);
      for (let k = 0; k < line.length; k++)
        values.set(key + k * 65536, line[k] / 690);
    }
  const cut = (id: number) => values.get(id) ?? 0;
  function height(x: number, z: number) {
    const h = terrain(x, z),
      a = x * 4,
      b = z * 4;
    if (h <= 0 || a <= left || a >= right || b <= top || b >= bottom) return h;
    const u = Math.floor(a),
      v = Math.floor(b),
      id = u * 65536 + v;
    const d = lerp(
      lerp(cut(id), cut(id + 65536), a - u),
      lerp(cut(id + 1), cut(id + 65537), a - u),
      b - v,
    );
    if (d <= 0) return h;
    // Existing h1 cuts already pay part (occasionally all) of the
    // discrepancy. Keep its positive local relief and protect sea level.
    const raw = base(x, z);
    return Math.min(h, Math.max(0.2 * raw, raw - d) + Math.max(0, h - raw));
  }
  function pair([a, c]: number[][], b: Bore) {
    const p = b.line[0],
      q = b.line[b.line.length - 1];
    return a[0] === p[0] && a[1] === p[1] && c[0] === q[0] && c[1] === q[1];
  }
  function matches(b: Bore) {
    if (valid.has(b)) return true;
    // Offline geometry sweeps deserialize the same packet separately.
    for (const p of valid)
      if (
        p.line[0][0] === b.line[0][0] &&
        p.line[0][1] === b.line[0][1] &&
        JSON.stringify(p.line) === JSON.stringify(b.line) &&
        JSON.stringify(p.terrain) === JSON.stringify(b.terrain)
      )
        return true;
    return false;
  }
  function weight(x: number, z: number) {
    let d = 550;
    for (const [ends] of nearby)
      for (const [u, v] of ends)
        d = Math.min(d, Math.hypot(x - u / 128, z - v / 128) * 69);
    return 1 - smoothstep(d, 425, 550);
  }
  return {
    height,
    matches,
    weight,
    profiles,
    guide: approachGuide(profiles, valid, height),
  };
}
