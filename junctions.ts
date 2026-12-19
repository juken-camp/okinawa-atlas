import { light } from "./light";
import * as T from "three";
import index from "./map-index.json";
import { groundTexture, swatch } from "./materials";
type Segment = number[];
type Path = (t: number) => T.Vector3;
const key = (x: number, z: number) => Math.floor(x) + ":" + Math.floor(z);
export function junctions(
  scene: T.Scene,
  height: (x: number, z: number) => number,
  redraw: () => void,
) {
  const tiles = new Map<string, Map<string, Segment[]>>();
  let dirty = true,
    disposed = false,
    last = "",
    path: Path | undefined;
  const surface = new T.Mesh(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      uniforms: {
        tint: light,
        terrainDetail: { value: groundTexture(redraw) },
      },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader:
        "varying vec2 coords;void main(){coords=position.xz*17.25;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
      fragmentShader:
        swatch +
        "uniform vec3 tint;varying vec2 coords;void main(){gl_FragColor=vec4(tint*mix(vec3(.40,.44,.48),swatch(coords,vec2(0.,1.)),.65),1.);}",
    }),
  );
  surface.renderOrder = 2;
  surface.frustumCulled = false;
  scene.add(surface);
  async function load(u: number, v: number) {
    const id = 3504 + u + "-" + (1736 + v);
    if (tiles.has(id) || !index.includes(id)) return;
    const cells = new Map<string, Segment[]>();
    tiles.set(id, cells);
    try {
      const response = await fetch("./lanes/" + id + ".bin");
      if (!response.ok || !response.body || disposed) return;
      const rows: number[][] = await new Response(
        response.body.pipeThrough(new DecompressionStream("gzip")),
      ).json();
      if (disposed) return;
      for (const [k, a, b, c = a, d = b] of rows) {
        const x = u * 128 + a / 128,
          z = v * 128 + b / 128,
          X = u * 128 + c / 128,
          Z = v * 128 + d / 128;
        const row = [k, x, z, X, Z];
        for (let i = Math.floor(Math.min(x, X)); i <= Math.max(x, X); i++)
          for (let j = Math.floor(Math.min(z, Z)); j <= Math.max(z, Z); j++) {
            const cell = key(i, j);
            if (!cells.has(cell)) cells.set(cell, []);
            cells.get(cell)!.push(row);
          }
      }
      dirty = true;
      redraw();
    } catch {
      tiles.delete(id);
    }
  }
  const mouths = new Set<number>(),
    controls = new Map<number, number>();
  function update(at: Path, length: number, t: number, geo: T.BufferGeometry) {
    const p = at(t),
      center = key(p.x, p.z);
    if (!dirty && center === last && path === at) return false;
    dirty = false;
    last = center;
    path = at;
    mouths.clear();
    controls.clear();
    const near = new Set<Segment>(),
      positions: number[] = [];
    for (
      let u = Math.floor((p.x - 8) / 128);
      u <= Math.floor((p.x + 8) / 128);
      u++
    )
      for (
        let v = Math.floor((p.z - 8) / 128);
        v <= Math.floor((p.z + 8) / 128);
        v++
      )
        void load(u, v);
    for (const cells of tiles.values())
      for (let i = -5; i <= 5; i++)
        for (let j = -5; j <= 5; j++)
          for (const row of cells.get(key(p.x + i, p.z + j)) || [])
            near.add(row);
    const grid = new Map<string, Segment[]>();
    for (const row of near) {
      const [k, x, z, X, Z] = row,
        dx = X - x,
        dz = Z - z,
        len = Math.hypot(dx, dz);
      if (k > 0 && len < 0.001) continue;
      const steps = Math.ceil(len * 10) || 1;
      let prev = "";
      for (let n = 0; n <= steps; n++) {
        const cell = key(
          (x + (dx * n) / steps) * 5,
          (z + (dz * n) / steps) * 5,
        );
        if (cell === prev) continue;
        prev = cell;
        if (!grid.has(cell)) grid.set(cell, []);
        grid.get(cell)!.push(row);
      }
      if (k < 0 || k > 10) continue;
      const w = k / 138,
        ax = (dz / len) * w,
        az = (-dx / len) * w;
      const count = Math.ceil(len * 6);
      function vertex(s: number, side: number) {
        const a = x + dx * s + ax * side,
          b = z + dz * s + az * side;
        positions.push(a, height(x + dx * s, z + dz * s) + 0.001, b);
      }
      for (let n = 0; n < count; n++) {
        const f = n / count - 0.006 / len,
          g = (n + 1) / count + 0.006 / len;
        vertex(f, -1);
        vertex(f, 1);
        vertex(g, 1);
        vertex(g, 1);
        vertex(g, -1);
        vertex(f, -1);
      }
    }
    surface.geometry.dispose();
    surface.geometry = new T.BufferGeometry();
    surface.geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute(positions, 3),
    );
    const attr = geo.getAttribute("junction"),
      count = attr.count / 2 - 1;
    const widths = geo.getAttribute("roadWidth");
    let lastLight = -100,
      lastCross = -100;
    for (
      let n = Math.max(0, Math.floor((t - 320 / length) * count));
      n <= Math.min(count, (t + 350 / length) * count);
      n++
    ) {
      const pos = at(n / count),
        dir = at((n + 1) / count)
          .sub(at((n - 1) / count))
          .normalize(),
        meter = (n / count) * length;
      let match = geo.userData.fallback,
        nearest = 0.021;
      let left = 0,
        right = 0;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const [k, x, z, X, Z] of grid.get(
            key(pos.x * 5 + i, pos.z * 5 + j),
          ) || []) {
            const dx = X - x,
              dz = Z - z;
            if (k < 0) {
              if (Math.hypot(pos.x - x, pos.z - z) < 0.052) {
                const m = Math.round(meter / 2);
                if (k === -1 && meter - lastLight > 24) {
                  controls.set(m, k);
                  lastLight = meter;
                }
                if (k === -2 && meter - lastCross > 9 && !controls.has(m)) {
                  controls.set(m, k);
                  lastCross = meter;
                }
              }
              continue;
            }
            const cross =
              Math.abs(dx * dir.z - dz * dir.x) / Math.hypot(dx, dz);
            if (cross < 0.72) {
              const q = T.MathUtils.clamp(
                ((pos.x - x) * dx + (pos.z - z) * dz) / (dx * dx + dz * dz),
                0,
                1,
              );
              const error =
                Math.hypot(pos.x - x - q * dx, pos.z - z - q * dz) +
                cross * 0.009;
              if (error < nearest) {
                nearest = error;
                match = k;
              }
            }
            if (k > 10 || cross < 0.32) continue;
            for (const side of [-1, 1]) {
              const a = pos.x + side * 0.065 * dir.z - x,
                b = pos.z - side * 0.065 * dir.x - z;
              const q = T.MathUtils.clamp(
                (a * dx + b * dz) / (dx * dx + dz * dz),
                0,
                1,
              );
              if (Math.hypot(a - q * dx, b - q * dz) < k / 138 + 0.019) {
                if (side > 0) left = 1;
                else right = 1;
                for (let h = -1; h <= 1; h++)
                  mouths.add((Math.round(meter / 2) + h) * 3 + side);
              }
            }
          }
      geo.userData.under[n] = match > 10 ? 1 : 0;
      match %= 10;
      widths.setX(n * 2, match);
      widths.setX(n * 2 + 1, match);
      attr.setXY(n * 2, right, left);
      attr.setXY(n * 2 + 1, right, left);
    }
    // A mapped footpath is already its own centerline. On shared road
    // geometries place the walking trace outside the carriageway.
    const offsets = geo.getAttribute("offsetM");
    const first = Math.max(0, Math.floor((t - 310 / length) * count));
    const end = Math.min(count, Math.ceil((t + 340 / length) * count));
    for (let n = first; n <= end; n++) {
      const width = widths.getX(n * 2);
      let offset = Math.min(1.17, width * 0.21);
      if (geo.userData.walk) {
        // Smooth width changes at intersections where OSM changes road class.
        let sum = 0;
        for (let j = -2; j <= 2; j++) {
          const w = widths.getX(2 * T.MathUtils.clamp(n + j, 0, count));
          sum += (w < 2.6 ? 0 : w / 2 + 0.83) * (3 - Math.abs(j));
        }
        offset = sum / 9;
        if (width >= 2.6)
          offset = T.MathUtils.clamp(offset, width / 2 + 0.38, width / 2 + 1.3);
        else offset = Math.min(0.6, offset);
      }
      offsets.setX(2 * n, offset);
      offsets.setX(2 * n + 1, offset);
    }
    offsets.needsUpdate = true;
    widths.needsUpdate = true;
    attr.needsUpdate = true;
    return true;
  }
  return {
    update,
    controls,
    mouths,
    dispose() {
      disposed = true;
      tiles.clear();
      surface.removeFromParent();
      surface.geometry.dispose();
      surface.material.dispose();
    },
  };
}
