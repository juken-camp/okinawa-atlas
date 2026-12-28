import * as T from "three";
import { deck } from "../profile.ts";
import { roadSpan } from "../street-profile.ts";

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
  for (let i = 0; i <= count; i++) {
    const p = at(i / count),
      v = at((i + 1) / count)
        .sub(at((i - 1) / count))
        .normalize()
        .multiplyScalar(roadSpan / 138);
    // Cut a level road cross-section through sloping terrain.
    const y = height(p.x, p.z) + 0.002;
    uv.push(0, (i * length) / count, 1, (i * length) / count);
    vertices.push(p.x - v.z, y, p.z + v.x, p.x + v.z, y, p.z - v.x);
  }
  const g = new T.BufferGeometry(),
    idx: number[] = [];
  for (let i = 0; i < count * 2; i += 2)
    idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  g.userData.deck = deck(vertices, length);
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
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
  g.userData.under = new Uint8Array(count + 1);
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
