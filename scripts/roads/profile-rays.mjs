// A projected point can fall behind a crest, or a single pixel at the
// skyline can cover several metres of road. This is extra classification
// for temporal.mjs, never a replacement for the raw counts.
import { Box3, Ray, Vector3 } from "three";

export function profileRays(samples) {
  // Preserve the original diagonals, with a conservative width check
  // at each hit. A shortcut across the 16.8 m ribbon would also hit the
  // transparent margin beyond the visible pavement.
  const chunks = [];
  let prev;
  for (const [i, row] of samples.entries()) {
    const a = new Vector3().fromArray(row, 1),
      b = new Vector3().fromArray(row, 4);
    const mid = a.clone().lerp(b, 0.5);
    if (prev) {
      const { left, right, center, width } = prev;
      const edge = mid.clone().sub(center);
      edge.y = 0;
      const length = edge.length();
      if (length > 1e-8) {
        const radius = Math.min(width, row[7]) * 0.5 - 0.1;
        const box = new Box3().setFromPoints([left, right, a, b]);
        if (i % 8 === 1 || !chunks.length)
          chunks.push({ box: new Box3(), cells: [] });
        const chunk = chunks.at(-1);
        chunk.box.union(box);
        chunk.cells.push({
          left,
          right,
          a,
          b,
          center,
          axis: edge.divideScalar(length),
          radius,
          box,
        });
      }
    }
    prev = { left: a, right: b, center: mid, width: row[7] };
  }
  return function forCamera(cam, [w, h]) {
    const dir = new Vector3(),
      ray = new Ray(cam.position, dir);
    const q = new Vector3(),
      target = new Vector3(),
      screen = new Vector3();
    // Signed distance to the first ray hit relative to the intended
    // depth, in scene metres. An empty tap may be sky or outside the
    // stored corridor. Neither case proves a glitch.
    function offset() {
      let first = Infinity;
      function hit(a, b, c, cell) {
        if (!ray.intersectTriangle(a, b, c, false, q)) return;
        const across = Math.abs(
          cell.axis.z * (q.x - cell.center.x) -
            cell.axis.x * (q.z - cell.center.z),
        );
        if (across * 69 > cell.radius) return;
        first = Math.min(first, q.distanceToSquared(cam.position));
      }
      for (const group of chunks) {
        if (!ray.intersectsBox(group.box)) continue;
        for (const cell of group.cells) {
          if (!ray.intersectsBox(cell.box)) continue;
          const { left, right, a, b } = cell;
          hit(left, right, a, cell);
          hit(a, right, b, cell);
        }
      }
      return (Math.sqrt(first) - target.distanceTo(cam.position)) * 69;
    }
    return (x, z, y) => {
      target.set(x, y / 69, z);
      dir.copy(target).sub(cam.position).normalize();
      const depth = offset();
      if (depth < -0.25) return "behind";
      if (depth > 0.25) return "uncertain";
      screen.copy(target).project(cam);
      const u = Math.floor((1 + screen.x) * w * 0.5 - 0.5),
        v = Math.floor((1 - screen.y) * h * 0.5 - 0.5);
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) {
          dir
            .set(((u + i + 0.5) * 2) / w - 1, 1 - ((v + j + 0.5) * 2) / h, 0)
            .unproject(cam)
            .sub(cam.position)
            .normalize();
          if (Math.abs(offset()) > 1) return "wide";
        }
      return "local";
    };
  };
}
