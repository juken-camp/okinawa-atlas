import type { BufferGeometry } from "three";
import { externalDeck, type Alignment } from "./bridges.ts";
import type { Details } from "./details.ts";
import { BRIDGE } from "../street-profile.ts";
import type { Link } from "./network.ts";
import type { Station } from "./openings.ts";
import type { Pickets } from "./pickets.ts";
import { raisedArch } from "./steel.ts";
import designs from "./through-arch.json" with { type: "json" };

type Design = (typeof designs)[number];
export type ArchRows = {
  seats: number[];
  design: Design;
  onRoute: boolean;
};

// The packed edge must still represent the two-lane car deck. Leave
// surveyed, grade-separated and one-way alternatives with their owner.
export function archDesign(e: Link) {
  if (
    e.kind !== 6 ||
    e.bits !== (BRIDGE | (2 << 5)) ||
    e.width !== 6 ||
    e.detail?.layer !== 1 ||
    e.structure ||
    e.fill
  )
    return;
  return designs.find(
    ({ line: [x, z, u, v] }) =>
      x === e.a.x * 128 &&
      z === e.a.z * 128 &&
      u === e.b.x * 128 &&
      v === e.b.z * 128,
  );
}

// The branch pavement is also present behind the routed ribbon. It
// gives the complete bridge in either direction, including an adjacent
// footway, without deriving elevations from the middle of a waterway.
function axis(
  g: BufferGeometry,
  { seats, design }: ArchRows,
): Alignment | undefined {
  const {
    line: [x, z, u, v],
    length,
  } = design;
  const p = g.attributes.position;
  const rows = seats.length - 1;
  if (rows < 1) return;
  const size = Math.hypot(u - x, v - z),
    nx = (v - z) / size,
    nz = -(u - x) / size;
  // The branch retains its own camber. On a six-metre road allow
  // at most 5% crossfall and 12% grade. The slab's upper face lies
  // 225 mm below the centre between each pair of pavement vertices.
  const levels: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const k = seats[i];
    const dx = (p.getX(k) + p.getX(k + 1)) * 64 - x - ((u - x) * i) / rows,
      dz = (p.getZ(k) + p.getZ(k + 1)) * 64 - z - ((v - z) * i) / rows;
    const y = p.getY(k) * 69,
      h = p.getY(k + 1) * 69;
    if (!(Math.hypot(dx, dz) < 0.6 && Math.abs(y - h) < 0.3)) return;
    const mean = (y + h) / 2;
    if (i && Math.abs(mean - levels[i - 1]) * rows > 0.12 * length) return;
    levels.push(mean);
  }
  return (m) => {
    const t = m / length,
      j = Math.min(rows - 1, Math.floor(t * rows));
    return {
      m,
      x: (x + (u - x) * t) / 128,
      z: (z + (v - z) * t) / 128,
      nx,
      nz,
      top: levels[j] + (levels[j + 1] - levels[j]) * (t * rows - j),
    };
  };
}

function clear(
  at: Alignment,
  { design: d, onRoute }: ArchRows,
  samples: Station[],
) {
  const a = at(0),
    size = Math.hypot(at(d.length).x - a.x, at(d.length).z - a.z);
  for (const s of samples) {
    const x = s.x - a.x,
      z = s.z - a.z;
    const m = ((z * a.nx - x * a.nz) * d.length) / size;
    if (m < 0 || m > d.length) continue;
    const r = Math.abs(x * a.nx + z * a.nz) * 69;
    const lip = s.width / 2 + Math.max(s.vergeL, s.vergeR);
    if (r > d.width / 2 + lip + 1.6) continue;
    if (
      r + lip > d.width / 2 - (onRoute ? 0 : 0.1) ||
      Math.abs(s.dx * a.nz - s.dz * a.nx) < 0.985
    )
      return false;
  }
  return true;
}

export function throughArches(
  b: Details,
  slats: Pickets,
  g: BufferGeometry | undefined,
  samples: Station[],
) {
  const arches: ArchRows[] | undefined = g?.userData.throughArches;
  if (!g || !arches) return;
  for (const rows of arches) {
    const d = rows.design;
    const at = axis(g, rows);
    if (!at || !clear(at, rows, samples)) continue;
    const { start, span, width, rise, bays } = d;
    // The traffic ribbon already has its own walks and parapets. A
    // parallel footpath does not. Keep the current road and path above
    // the estimated background widths on either side of the lane strip.
    const n = rows.seats.length - 1;
    const knots = Array.from({ length: n + 1 }, (_, i) => (i * d.length) / n);
    const walk = (width - 6) / 2;
    externalDeck(
      { section: [6, 0, 0, walk, walk] },
      b,
      slats,
      (m) => {
        const s = at(m);
        return { ...s, top: s.top - 0.065 };
      },
      knots,
      rows.onRoute,
    );
    const arch = {
      kind: "langer" as const,
      start,
      end: start + span,
      rise,
      bays,
    };
    // Carry the tie seats on transverse floor beams below the finished
    // pavement. Keep the exposed road, pavements and the old railing.
    for (let j = 0; j <= bays; j++) {
      const s = at(start + (span * j) / bays);
      b.post(s, s.top - 0.78, 0, 0, width, 0.45, 0.54, 0x682231, 0x9c3940);
    }
    raisedArch(b, slats, at, arch, 0, width, {
      web: [0x76201d, 0xb9412d, 0xe98361],
      flange: [0x701821, 0xad3225, 0xd9644c],
    });
  }
}
