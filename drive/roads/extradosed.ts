import { Vector3, type BufferGeometry } from "three";
import { BRIDGE } from "../street-profile.ts";
import type { Details, SectionPoint } from "./details.ts";
import type { Link } from "./network.ts";
import type { Station } from "./openings.ts";
import type { Pickets } from "./pickets.ts";
import { member } from "./steel.ts";
import designs from "./extradosed.json" with { type: "json" };

type Design = (typeof designs)[number];
type Seat = SectionPoint & { top: number; apron: boolean };

// Only straight, single-edge bridges with a known pair of side masts.
// Follow the actual ribbon, not the loaded station slice. A sliding window
// can end halfway along a fan. Never emit an incomplete set of anchorages.
function seats(s: Station, e: Link, geo: BufferGeometry, d: Design) {
  const p = geo.attributes.position;
  const dir = s.forward ? 2 : -2;
  const middle = d.mast - d.lead;
  const reach = d.reach + (d.anchors - 1) * d.pitch;
  function sample(j: number) {
    const x = ((p.getX(j) + p.getX(j + 1)) / 2 - e.a.x) * 69;
    const z = ((p.getZ(j) + p.getZ(j + 1)) / 2 - e.a.z) * 69;
    return {
      m: x * e.dx + z * e.dz - middle,
      r: x * e.dz - z * e.dx,
      h: p.getY(j) * 69,
    };
  }
  let k = 2 * s.index;
  while (k - dir >= 0 && k - dir < p.count && sample(k).m > -reach) k -= dir;
  let a = sample(k);
  const row: Seat[] = [];
  for (let i = -d.anchors; i <= d.anchors; i++) {
    const m = Math.sign(i) * (d.reach + (Math.abs(i) - 1) * d.pitch);
    let b;
    for (;;) {
      if (k + dir < 0 || k + dir >= p.count) return;
      b = sample(k + dir);
      if (
        !(
          b.m > a.m &&
          b.m - a.m < 3 &&
          Math.max(Math.abs(a.r), Math.abs(b.r)) < 0.6
        )
      )
        return;
      if (b.m >= m) break;
      k += dir;
      a = b;
    }
    // A trip may end at the OSM node before the last two stays.
    // Only the verified, straight approach in the same verified lane
    // page can carry them. Continue the tangent for the short return
    // instead of depending on a culled or newly streamed side batch.
    const apron = m + middle < 0;
    const t = (m - a.m) / (b.m - a.m);
    if (
      t < 0 &&
      !(apron && Math.abs(a.m + middle) < 0.4 && m + middle >= -d.lead)
    )
      return;
    const r = a.r + Math.max(0, t) * (b.r - a.r);
    const top = a.h + t * (b.h - a.h);
    if (!Number.isFinite(top) || Math.abs(top - a.h) > 0.6) return;
    row.push({
      x: e.a.x + ((middle + m) * e.dx + r * e.dz) / 69,
      z: e.a.z + ((middle + m) * e.dz - r * e.dx) / 69,
      nx: e.dz,
      nz: -e.dx,
      top,
      apron,
    });
  }
  return row;
}

function fans(
  b: Details,
  slab: Details,
  slats: Pickets,
  row: Seat[],
  d: Design,
) {
  const centre = row[d.anchors],
    h = centre.top;
  const inner = d.inside / 2,
    outer = inner + d.leg,
    edge = d.width / 2;
  const point = (s: Seat, r: number, y: number, m = 0) =>
    new Vector3(
      (s.x - b.ox) * 69 + s.nx * r - s.nz * m,
      s.top + y,
      (s.z - b.oz) * 69 + s.nz * r + s.nx * m,
    );
  b.post(centre, h - 1.24, 0, 0, outer * 2, d.depth, 0.9, 0x747673, 0xa5a499);
  for (const side of [-1, 1]) {
    // Recess the foot around the host parapet. The full inside width
    // applies above the rail. The end chamfer and finish are estimates.
    const ring = (m: number) =>
      b.row(
        centre,
        h,
        [
          [side * (inner + 0.27), -0.69, 0x7f837e],
          [side * (inner + 0.27), 1.4, 0xb6b5ac],
          [side * inner, 2.4, 0xd0cec3],
          [side * inner, d.rise, 0xe4e1d6],
          [side * (inner + 0.56), d.rise, 0xd7d4c9],
          [side * outer, d.rise - 1.5, 0xb5b8b2],
          [side * outer, -0.69, 0x92958d],
        ],
        m,
      );
    const a = ring(-d.depth / 2),
      c = ring(d.depth / 2);
    b.strip(a, c, 7);
    b.cap(a, 7);
    b.cap(c, 7);
    for (const dir of [-1, 1]) {
      for (let j = 0; j < d.anchors; j++) {
        const seat = row[d.anchors + dir * (j + 1)];
        const r = side * (edge - 0.43);
        const foot = point(seat, r, 0.25);
        const head = point(
          centre,
          side * (inner + 0.94),
          d.low + d.step * j,
          dir * d.depth * 0.48,
        );
        // Closed brackets overlap the existing slab beneath the rail.
        const w = seat.apron ? edge - 2.46 : 1.7;
        const lip = seat.apron ? 0.35 : 0.15;
        slab.post(
          seat,
          seat.top - lip - 0.42,
          side * (edge - w / 2),
          0,
          w,
          1.12,
          0.42,
          0x777976,
          0xb4b3aa,
        );
        slab.post(
          seat,
          seat.top - lip - 0.05,
          r,
          0,
          0.65,
          0.96,
          0.38 + lip,
          0x8e908b,
          0xc0beb4,
        );
        slats.wire(foot, head);
        member(
          slab,
          [foot, foot.clone().lerp(head, 1.34 / head.distanceTo(foot))],
          0.19,
          0.19,
          [0x434849, 0x7d807d, 0xb0b2ae],
        );
      }
    }
  }
}

export function extradosed(
  b: Details,
  slab: Details,
  slats: Pickets,
  samples: Station[],
  geo: BufferGeometry,
) {
  let prior: Link | undefined;
  let built: Set<Design> | undefined;
  for (const s of samples) {
    const e = s.link;
    if (!e || e === prior) continue;
    prior = e;
    if (
      e.bits !== BRIDGE ||
      e.kind !== 6 ||
      e.detail?.layer !== 1 ||
      e.width !== 6 ||
      e.structure ||
      e.fill ||
      s.span ||
      s.opposite
    )
      continue;
    const design = designs.find(
      ({ line: [x, z, u, v] }) =>
        e.a.x * 128 === x &&
        e.a.z * 128 === z &&
        e.b.x * 128 === u &&
        e.b.z * 128 === v,
    );
    if (!design || built?.has(design)) continue;
    const row = seats(s, e, geo, design);
    if (!row) continue;
    (built ??= new Set()).add(design);
    fans(b, slab, slats, row, design);
  }
}
