import { elevation } from "./elevations.ts";
import { facadeId, galleryType } from "./gallery-plan.ts";
import type { RoomShell } from "./window-wash.ts";

// A fixed-size index in local metres, not a second render of the street.
// 64 x 64 lists grow forwards, pairs of wall records from the front of
// the free space, overflow lists backwards. 256 KiB including overflow.
// Texture addresses are exact integers on WebGL 2 (RGBA32F, nearest).
export const frontageGrid = 64;
export const frontageCell = 3.25;
export const tableWidth = 256;
export const tableRows = 64;
export const listDepth = 4;
const extent = frontageGrid * frontageCell;
const half = extent / 2;
const start = frontageGrid ** 2;
const end = tableWidth * tableRows;

export type MirrorWall = RoomShell & { kind?: number };
export function wallGrid() {
  const data = new Float32Array(end * 4);
  let faces: Float32Array | undefined;
  const pitch = frontageGrid + 2;
  const gap = new Uint8Array(pitch * pitch);
  // Conservative limits of the indexed wall faces, relative to the
  // same origin as the texels. Clipping rays here is cheaper than a
  // sequence of texture reads through sky, ground or empty outskirts.
  const low: [number, number, number] = [half, 1e5, half];
  const high: [number, number, number] = [-half, -1e5, -half];
  let front = start,
    back = end,
    dropped = 0,
    overflow = 0;
  function reset() {
    // Unreferenced edge and overflow slots need not be cleared.
    data.fill(0, 0, start * 4);
    low[0] = low[2] = half;
    high[0] = high[2] = -half;
    low[1] = 1e5;
    high[1] = -1e5;
    front = start;
    back = end;
    dropped = overflow = 0;
  }

  // A positive pointer references a pair of texels. A negative one in
  // slot four continues the list. After indexing, the first slot of
  // an empty cell may contain a nonpositive empty-space radius.
  function append(index: number, ptr: number) {
    let a = index * 4;
    for (let group = 0; group < listDepth; group++) {
      for (let j = 0; j < 4; j++) {
        if (!data[a + j] || (j === 0 && data[a] < 0)) {
          data[a + j] = ptr;
          return;
        }
      }
      const last = data[a + 3];
      if (last < 0) {
        a = -last * 4;
        continue;
      }
      if (group === listDepth - 1 || back <= front) {
        dropped++;
        return;
      }
      data[a + 3] = -(--back);
      overflow++;
      a = back * 4;
      data[a] = last;
      data[a + 1] = ptr;
      data[a + 2] = data[a + 3] = 0;
      return;
    }
  }

  function add(shell: MirrorWall, level: number) {
    const { ring, seed, height, style, sign, kind, rise } = shell;
    let longest = 0,
      longest2 = 0;
    if (!kind && style.family >= 2) {
      for (let j = 0; j < ring.length; j++) {
        const p = ring[j],
          q = ring[(j + 1) % ring.length];
        const d2 = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
        if (d2 > longest2) {
          longest = j;
          longest2 = d2;
        }
      }
    }
    for (let j = 0; j < ring.length; j++) {
      const a = ring[j],
        b = ring[(j + 1) % ring.length];
      if (
        Math.min(a.x, b.x) > half ||
        Math.max(a.x, b.x) < -half ||
        Math.min(a.y, b.y) > half ||
        Math.max(a.y, b.y) < -half
      )
        continue;
      const dx = b.x - a.x,
        dz = b.y - a.y;
      const length = Math.hypot(dx, dz);
      if (length < 0.02) continue;
      if (front + 2 > back) {
        dropped++;
        continue;
      }
      const wall = elevation(style, seed, j, length, height);
      const { span, stories } = wall;
      const gallery = galleryType(
        style,
        wall,
        seed,
        j,
        longest,
        length,
        height - rise,
      );
      const ptr = front;
      front += 2;
      const k = ptr * 4;
      data[k] = a.x;
      data[k + 1] = a.y;
      data[k + 2] = dx;
      data[k + 3] = dz;
      data[k + 4] = shell.floor - level;
      data[k + 5] = Math.max(0.25, height - rise);
      data[k + 6] = sign * (stories * 256 + Math.min(span, 255));
      data[k + 7] = kind ? -kind : facadeId(wall, gallery);
      low[0] = Math.max(-half, Math.min(low[0], a.x - 0.01, b.x - 0.01));
      low[2] = Math.max(-half, Math.min(low[2], a.y - 0.01, b.y - 0.01));
      high[0] = Math.min(half, Math.max(high[0], a.x + 0.01, b.x + 0.01));
      high[2] = Math.min(half, Math.max(high[2], a.y + 0.01, b.y + 0.01));
      low[1] = Math.min(low[1], data[k + 4] - 0.23);
      high[1] = Math.max(high[1], data[k + 4] + data[k + 5] + 0.01);

      // Clip to each grid row the edge actually crosses. Keep both
      // neighbours for a wall exactly on a cell boundary, including
      // horizontal walls and vertices shared by adjacent buildings.
      const x = (a.x + half) / frontageCell,
        z = (a.y + half) / frontageCell;
      const u = dx / frontageCell,
        v = dz / frontageCell;
      const pad = 1e-5;
      const z0 = Math.max(0, Math.floor(Math.min(z, z + v) - pad));
      const z1 = Math.min(
        frontageGrid - 1,
        Math.floor(Math.max(z, z + v) + pad),
      );
      const sx = v < 0 ? 1 : 0;
      for (let row = z0; row <= z1; row++) {
        const entry = v ? (row + sx - z) / v : 0;
        const exit = v ? (row + 1 - sx - z) / v : 1;
        const lo = x + Math.max(0, Math.min(1, entry)) * u;
        const hi = x + Math.min(1, Math.max(0, exit)) * u;
        const x0 = Math.max(0, Math.floor(Math.min(lo, hi) - pad));
        const x1 = Math.min(
          frontageGrid - 1,
          Math.floor(Math.max(lo, hi) + pad),
        );
        for (let col = x0; col <= x1; col++)
          append(row * frontageGrid + col, ptr);
      }
    }
  }
  // Chessboard distance transform with one padded cell on each side.
  // A radius r certifies that the whole (2r+1)^2 square has NO edge,
  // including its corners. Only reuse slots belonging to empty cells.
  function measureGaps() {
    if (front === start) return;
    gap.fill(frontageGrid);
    const n = frontageGrid;
    for (let y = 1; y <= n; y++) {
      for (
        let x = 1, i = y * pitch + 1, k = (y - 1) * n * 4;
        x <= n;
        x++, i++, k += 4
      ) {
        gap[i] =
          data[k] > 0
            ? 0
            : 1 +
              Math.min(
                gap[i - 1],
                gap[i - pitch - 1],
                gap[i - pitch],
                gap[i - pitch + 1],
              );
      }
    }
    for (let y = n; y >= 1; y--) {
      for (
        let x = n, i = y * pitch + n, k = (y * n - 1) * 4;
        x >= 1;
        x--, i--, k -= 4
      ) {
        if (!gap[i]) continue;
        const dist = (gap[i] = Math.min(
          gap[i],
          1 +
            Math.min(
              gap[i + 1],
              gap[i + pitch - 1],
              gap[i + pitch],
              gap[i + pitch + 1],
            ),
        ));
        data[k] = 1 - dist;
      }
    }
  }
  return {
    measureGaps,
    data,
    low,
    high,
    add,
    reset,
    // Only the live face pairs. Neither the cell lists nor stale records
    // after a reset belong to the current neighbourhood. No data copy.
    faces() {
      if (faces?.length !== (front - start) * 4)
        faces = data.subarray(start * 4, front * 4);
      return faces;
    },
    stats() {
      return { walls: (front - start) / 2, overflow, dropped };
    },
  };
}
