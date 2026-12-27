import {
  Color,
  Vector3,
  Vector4,
  Matrix4,
  type Camera,
  type Scene,
} from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import {
  bandColors,
  forWalkBands,
  type ReachDisplay,
  type WalkingArea,
} from "./reach.ts";

type Project = (lon: number, lat: number) => Vector3;
type Height = (x: number, z: number) => number;

// Two GPU draws per view, irrespective of the number of highlighted streets.
// Geometry is cached in terrain coordinates while the user orbits the map.
export function reachLayer(scene: Scene, project: Project, height: Height) {
  const fill = new LineMaterial({
    vertexColors: true,
    linewidth: 3,
    depthWrite: false,
    depthTest: false,
  });
  const halo = new LineMaterial({
    color: 0xffffff,
    linewidth: 5,
    depthWrite: false,
    depthTest: false,
  });
  const colors = bandColors.map((c) => new Color(c));
  let lines: LineSegments2[] = [];
  let data: WalkingArea | undefined;
  let last = "";
  let xyz = new Float32Array(0);
  let coords = new Float64Array(0);
  const clear = () => {
    if (lines.length) {
      scene.remove(...lines);
      lines[0].geometry.dispose();
      lines = [];
    }
    data = undefined;
    xyz = new Float32Array(0);
    coords = new Float64Array(0);
  };
  function update(
    view: ReachDisplay | undefined,
    version: number,
    mpp: number,
  ) {
    if (!view?.area) {
      if (data) clear();
      return 0;
    }
    fill.linewidth = Math.max(1.9, Math.min(5.4, 4.5 - mpp * 0.34));
    halo.linewidth =
      fill.linewidth + Math.max(1, Math.min(2.35, 2.2 - mpp * 0.14));
    const key = [view.pace, view.minutes, version].join("/");
    if (view.area === data && key === last) return xyz.length / 6;
    clear();
    last = key;
    data = view.area;
    const vertices: number[] = [],
      tints: number[] = [],
      fields: number[] = [];
    forWalkBands(
      data,
      view.pace,
      view.minutes,
      (band, x0, y0, x1, y1, c0, c1) => {
        const color = colors[band];
        // Sample long edges too, so the highlight follows slopes between nodes.
        const cuts = Math.max(1, Math.ceil((c1 - c0) / 32));
        let a = project(x0, y0);
        a.y = height(a.x, a.z);
        let x = x0,
          y = y0,
          c = c0;
        for (let j = 1; j <= cuts; j++) {
          const xx = x0 + ((x1 - x0) * j) / cuts,
            yy = y0 + ((y1 - y0) * j) / cuts,
            cc = c0 + ((c1 - c0) * j) / cuts;
          const b = project(xx, yy);
          b.y = height(b.x, b.z);
          vertices.push(a.x, a.y, a.z, b.x, b.y, b.z);
          fields.push(x, y, c, xx, yy, cc);
          tints.push(color.r, color.g, color.b, color.r, color.g, color.b);
          a = b;
          x = xx;
          y = yy;
          c = cc;
        }
      },
    );
    if (!vertices.length) return 0;
    xyz = new Float32Array(vertices);
    coords = new Float64Array(fields);
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions(xyz);
    geometry.setColors(tints);
    lines = [halo, fill].map((m, i) => {
      const segments = new LineSegments2(geometry, m);
      segments.renderOrder = -20 + i;
      segments.frustumCulled = false;
      scene.add(segments);
      return segments;
    });
    return xyz.length / 6;
  }
  // Match the actual projected lines, including the terrain height and
  // perspective. Never snap a click across a gap to a straight-line radius.
  function pick(
    px: number,
    py: number,
    width: number,
    height: number,
    camera: Camera,
    radius: number,
  ) {
    const matrix = new Matrix4().multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    const a = new Vector4(),
      b = new Vector4();
    let best = radius * radius;
    let hit: { lon: number; lat: number; distance: number } | undefined;
    for (let i = 0; i < xyz.length; i += 6) {
      a.set(xyz[i], xyz[i + 1], xyz[i + 2], 1).applyMatrix4(matrix);
      b.set(xyz[i + 3], xyz[i + 4], xyz[i + 5], 1).applyMatrix4(matrix);
      if (Math.abs(a.z) > a.w || Math.abs(b.z) > b.w) continue;
      const x = (a.x / a.w + 1) * width * 0.5,
        y = (1 - a.y / a.w) * height * 0.5;
      const dx = (b.x / b.w + 1) * width * 0.5 - x,
        dy = (1 - b.y / b.w) * height * 0.5 - y;
      const u = Math.max(
        0,
        Math.min(1, ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy || 1)),
      );
      const d = (x + dx * u - px) ** 2 + (y + dy * u - py) ** 2;
      if (d >= best) continue;
      best = d;
      const t = (u * a.w) / ((1 - u) * b.w + u * a.w);
      const at = (k: number) => coords[k] + (coords[k + 3] - coords[k]) * t;
      hit = { lon: at(i), lat: at(i + 1), distance: at(i + 2) };
    }
    return hit;
  }
  return { update, pick };
}
