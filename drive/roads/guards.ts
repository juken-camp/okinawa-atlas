import type * as T from "three";
import type { Details, SectionPoint } from "./details.ts";
import type { Segment } from "./network.ts";
import type { Station } from "./openings.ts";
import { BRIDGE } from "../street-profile.ts";

// wayside already supplies two rectangular strips and capped posts near
// the player. The road mesh adds the folded face, footings, and a physical
// boundary at those *same* supports. No assumed rails on other streets.
type Piece = SectionPoint & {
  y: number;
  side: number;
  step: number;
};
type Height = (x: number, z: number) => number;
type Stats = {
  records: number;
  metres: number;
  posts: number;
  returns: number;
  triangles: number;
};
const face: [number, number, number][] = [
  [0.015, 0.454, 0x636965],
  [0.068, 0.455, 0x71777b],
  [0.137, 0.513, 0x90999c],
  [0.137, 0.565, 0xc3c8c3],
  [0.068, 0.628, 0xbec2bd],
  [0.068, 0.683, 0x909798],
  [0.137, 0.747, 0x899294],
  [0.137, 0.802, 0xd2d6cf],
  [0.068, 0.861, 0xe3e3d7],
  [-0.041, 0.861, 0xb4b9b7],
];
// Swaged head over the central fold. Six bevel triangles and a raised
// centre retain the highlight at walking distance without two full boxes.
function head(b: Details, p: Piece) {
  const i = b.position.length / 3,
    h = p.y + 0.655;
  const center = (r: number, w: number, y: number, col: number) =>
    b.vertex(
      (p.x - b.ox) * 69 + p.side * p.nx * r - p.nz * w,
      h + y,
      (p.z - b.oz) * 69 + p.side * p.nz * r + p.nx * w,
      col,
    );
  center(0.093, 0, 0, 0xb6b8b0);
  for (let j = 0; j < 6; j++) {
    const t = (Math.PI * j) / 3;
    center(
      0.066,
      0.034 * Math.cos(t),
      0.034 * Math.sin(t),
      j <= 2 ? 0x797f7b : 0x595d5b,
    );
    b.faces.push(i, i + 1 + j, i + 1 + ((j + 1) % 6));
  }
}
function draw(
  b: Details,
  walls: number[],
  piece: Piece[],
  a: boolean,
  c: boolean,
  stats: Stats,
) {
  if (!piece.length) return;
  const side = piece[0].side;
  const section = face.map(([r, h, col]): [number, number, number] => [
    r * side,
    h,
    col,
  ]);
  let last = -1;
  let endX = 0,
    endZ = 0;
  const add = (p: Piece, y: number, d: number, outward = 0, delta = 0) => {
    // Each old back plate is horizontal. On a hill, let the top and
    // bottom hems span the step while the web follows the mean grade.
    const shell =
      delta > 0
        ? section.map(([r, h, c]): [number, number, number] => [
            r,
            h + (delta * (h - 0.657)) / 0.2,
            c,
          ])
        : section;
    const r = side * (0.137 - outward);
    const x = p.x + (r * p.nx - d * p.nz) / 69,
      z = p.z + (r * p.nz + d * p.nx) / 69;
    const row = b.row(
      {
        ...p,
        x: p.x - (side * outward * p.nx) / 69,
        z: p.z - (side * outward * p.nz) / 69,
      },
      y,
      shell,
      d,
    );
    if (last >= 0) {
      b.strip(last, row, section.length);
      walls.push(endX, endZ, x, z);
    }
    endX = x;
    endZ = z;
    last = row;
  };
  for (let i = 0; i < piece.length; i++) {
    const p = piece[i],
      d = p.step * 0.5;
    let h = p.y;
    if (i === 0 && a) {
      // A returned terminal folds away from traffic within the mapped
      // length. Only a physical endpoint may turn; never a tile cut.
      add(p, h, -d, 0.17);
      add(p, h, -d + Math.min(0.25, d * 0.55), 0.045);
      add(p, h, -d + Math.min(0.44, d * 0.86));
      stats.returns++;
    } else {
      if (i > 0) h = (h + piece[i - 1].y) / 2;
      add(p, h, -d, 0, Math.abs(h - p.y));
    }
    // Post sleeve below the legacy upright, down to the cut ground.
    b.post(
      p,
      p.y - 0.45,
      -side * 0.017,
      0,
      0.144,
      0.146,
      0.94,
      0x535552,
      0x929a9a,
    );
    head(b, p);
    stats.metres += p.step;
    stats.posts++;
    if (i === piece.length - 1) {
      if (c) {
        add(p, p.y, d - Math.min(0.44, d * 0.86));
        add(p, p.y, d - Math.min(0.25, d * 0.55), 0.045);
        stats.returns++;
      }
      add(p, p.y, d, c ? 0.17 : 0);
    }
  }
}

const tenth = (x: number) => Math.round(x * 690) / 10;
const key = (x: number, z: number) => tenth(x) + "," + tenth(z);
export function guardFaces(
  b: Details,
  geo: T.BufferGeometry,
  samples: Station[],
  station: number,
  height: Height,
  walls: number[],
  point: (t: number) => T.Vector3,
  lengthM: number,
) {
  const rails: Segment[] = geo.userData.guardRails ?? [];
  const stats: Stats = {
    records: rails.length,
    metres: 0,
    posts: 0,
    returns: 0,
    triangles: 0,
  };
  if (!rails.length) return stats;
  const degree = new Map<string, number>();
  for (const [, x, z, u, v] of rails) {
    for (const k of [key(x, z), key(u, v)])
      degree.set(k, (degree.get(k) ?? 0) + 1);
  }
  const { position, markM, crossingM } = geo.attributes;
  const local = samples.filter((s) => Math.abs(s.m - station) < 274);
  // The backing strips use a 3 m grid anchored to the start of the
  // public route. Reconstruct it once per moving window, only when a
  // guard is present. A 1.5 m grid can select a different elevation.
  const supports: { x: number; z: number; y: number; edge: number }[] = [];
  const n = position.count / 2 - 1;
  for (
    let m = Math.max(0, Math.floor((station - 280) / 3) * 3);
    m <= Math.min(lengthM, station + 280);
    m += 3
  ) {
    const t = m / lengthM,
      { x, z } = point(t);
    supports.push({
      x,
      z,
      y: 69 * geo.userData.deck(t),
      edge: geo.attributes.roadWidth.getX(2 * Math.round(t * n)) / 2,
    });
  }
  const occupied = geo.userData.nearLane;
  function at(x: number, z: number, nx: number, nz: number, step: number) {
    let close: Station | undefined,
      best = 8.6 ** 2;
    for (const s of local) {
      const e = ((s.x - x) ** 2 + (s.z - z) ** 2) * 69 ** 2;
      if (e < best) {
        close = s;
        best = e;
      }
    }
    const s = close;
    if (
      !s?.link ||
      s.width < 2.6 ||
      s.link.kind > 10 ||
      s.bits & BRIDGE ||
      s.span
    )
      return;
    const dx = (s.x - x) * 69,
      dz = (s.z - z) * 69;
    const lateral = -(dx * s.nx + dz * s.nz);
    const along = nx * s.nx + nz * s.nz;
    const j = 2 * s.index;
    if (
      Math.abs(along) < 0.69 ||
      Math.abs(lateral) < s.width / 2 + 0.5 ||
      Math.abs(lateral - s.offset) < 0.89 ||
      (lateral > 0 ? s.left : s.right) > 0.12 ||
      (markM.getZ(j) > 0 && Math.abs(crossingM.getX(j)) < 2.15) ||
      s.median?.side === Math.sign(lateral) ||
      s.pavedGap?.side === Math.sign(lateral)
    )
      return;
    // Test the full length of each panel, including the part which
    // projects beyond the nearest station. This also catches side roads.
    for (const t of [-0.5, 0, 0.5]) {
      if (occupied?.(x - (nz * step * t) / 69, z + (nx * step * t) / 69, 0.275))
        return;
    }
    const pavement = position.getY(j) * 69,
      ground = height(x, z) * 69;
    if (Math.abs(pavement - ground) > 0.65) return;
    const side = Math.sign(nx * dx + nz * dz);
    if (!side) return;
    let closest,
      limit = Infinity;
    for (const q of supports) {
      const r = (x - q.x) ** 2 + (z - q.z) ** 2;
      if (r < limit) {
        limit = r;
        closest = q;
      }
    }
    if (!closest) return;
    const d = Math.sqrt(limit) * 69;
    if (d < closest.edge + 0.55) return;
    const y = d < closest.edge + 2 ? closest.y : ground;
    return { x, z, nx, nz, step, y, side };
  }
  const first = b.faces.length;
  for (const [, x, z, u, v] of rails) {
    const a = tenth(x),
      c = tenth(z);
    const dx = tenth(u) - a,
      dz = tenth(v) - c;
    const length = Math.hypot(dx, dz);
    if (length < 0.45 || length > 260) continue;
    const count = Math.ceil(length / 2.25),
      step = length / count;
    const nx = dz / length,
      nz = -dx / length;
    let piece: Piece[] = [];
    function end(index: number) {
      if (!piece.length) return;
      draw(
        b,
        walls,
        piece,
        index === piece.length && degree.get(key(x, z)) === 1,
        index === count && degree.get(key(u, v)) === 1,
        stats,
      );
      piece = [];
    }
    for (let i = 0; i < count; i++) {
      const p = at(
        (a + (dx * (i + 0.5)) / count) / 69,
        (c + (dz * (i + 0.5)) / count) / 69,
        nx,
        nz,
        step,
      );
      const q = piece[piece.length - 1];
      if (!p || (q && (p.side !== q.side || Math.abs(p.y - q.y) > 0.32)))
        end(i);
      if (p) piece.push(p);
    }
    end(count);
  }
  stats.triangles = (b.faces.length - first) / 3;
  return stats;
}
