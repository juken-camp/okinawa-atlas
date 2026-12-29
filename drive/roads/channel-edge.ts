import type { Details } from "./details.ts";

type Section = [number, number, number][];

// A visual envelope when neither a structural page nor a grade-separated
// crossing is recorded. Ten vertices per side match the slab end caps.
// Keep the existing seat, drip edge and clearance. A single dark soffit
// leaves the vertex budget for the visible rail instead of internal ribs.
export function channelSection(w: number): Section {
  const left: Section = [
    [-w + 0.2, 0.01, 0x525a5d],
    [-w + 0.2, 0.194, 0x969890],
    [-w + 0.164, 0.245, 0xbabdb4],
    [-w, 0.245, 0xbcc1bc],
    [-w, 0.032, 0x939790],
    [-w - 0.055, 0.01, 0x777c79],
    [-w - 0.055, -0.1, 0x424b4b],
    [-w, -0.39, 0x8e9691],
    [-w * 0.73, -0.39, 0x434c4d],
    [-w * 0.67, -1.19, 0x77827d],
  ];
  return left.concat(
    left
      .slice()
      .reverse()
      .map(([x, y, c]) => [-x, y, c] as [number, number, number]),
  );
}
type Point = { x: number; y: number; z: number; m: number };

// Four faces between successive rings of a rectangular tube.
function join(b: Details, a: number, c: number) {
  b.strip(a, c, 4);
  b.faces.push(a, c, a + 3, a + 3, c, c + 3);
}

// Follow the finished top bevel on each side, even through a change
// of camber or a reversed OSM way. Do not resample the DEM at the rail.
export function channelRails(b: Details, rows: number[]) {
  const p = b.position;
  // The kerb top spans vertices 2..3 and 17..16 of each 20-point row.
  for (const sign of [1, -1]) {
    const path: Point[] = [];
    let m = 0,
      last = -1;
    for (const row of rows) {
      const a = 3 * (row + (sign > 0 ? 2 : 17)),
        c = a + 3 * sign;
      const x = (p[a] + p[c]) * 0.5,
        y = (p[a + 1] + p[c + 1]) * 0.5,
        z = (p[a + 2] + p[c + 2]) * 0.5;
      const prev = path[path.length - 1];
      if (prev) m += Math.hypot(x - prev.x, z - prev.z);
      path.push({ x, y, z, m });
      const dx = (p[c] - p[a]) * 0.34,
        dz = (p[c + 2] - p[a + 2]) * 0.34;
      const id = p.length / 3;
      for (const h of [0.292, 0.714]) {
        const k = p.length / 3;
        b.vertex(x - dx, y + h - 0.055, z - dz, 0x4f5d60);
        b.vertex(x - dx, y + h + 0.055, z - dz, 0x989f9d);
        b.vertex(x + dx, y + h + 0.055, z + dz, 0xa6afae);
        b.vertex(x + dx, y + h - 0.055, z + dz, 0x515f63);
        if (last < 0) b.cap(k, 4);
        else join(b, last + k - id, k);
      }
      last = id;
    }
    b.cap(last, 4);
    b.cap(last + 4, 4);
    posts(b, path, m);
  }
}

// Space the uprights along the actual edge. A sample boundary, a tile
// reload or a change of view cannot add a second post at the joint.
function posts(b: Details, path: Point[], length: number) {
  if (length < 0.18) return;
  const count = Math.ceil((length - 0.16) / 2.5);
  let j = 1;
  for (let i = 0; i <= count; i++) {
    const m = 0.08 + ((length - 0.16) * i) / count;
    while (j < path.length - 1 && path[j].m < m) j++;
    const a = path[j - 1],
      c = path[j],
      run = c.m - a.m;
    if (run < 0.001) continue;
    const f = (m - a.m) / run;
    const x = a.x + (c.x - a.x) * f,
      y = a.y + (c.y - a.y) * f,
      z = a.z + (c.z - a.z) * f;
    const dx = (c.x - a.x) / run,
      dz = (c.z - a.z) / run;
    const u = 0.0585 * dx,
      v = 0.0585 * dz,
      r = 0.0495 * dz,
      t = -0.0495 * dx;
    const k = b.position.length / 3;
    // Both ends are buried in solid geometry. Closing them would
    // submit four invisible triangles per post to each pass.
    for (const foot of [true, false]) {
      const h = y + (foot ? -0.061 : 0.711),
        color = foot ? 0x505b5d : 0x8c9795;
      b.vertex(x - u - r, h, z - v - t, color);
      b.vertex(x + u - r, h, z + v - t, color);
      b.vertex(x + u + r, h, z + v + t, color);
      b.vertex(x - u + r, h, z - v + t, color);
    }
    join(b, k, k + 4);
  }
}
