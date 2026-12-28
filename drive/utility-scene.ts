import * as T from "three";
import { Batch } from "./palm";
import { distribution, lattice, monopole } from "./utility-support.ts";
import {
  network,
  pathClear,
  visitSpan,
  type Support,
} from "./utility-network.ts";

const M = 69;
type Form =
  | "line"
  | "drum"
  | "plain"
  | "distant"
  | "narrow"
  | "single"
  | "tower"
  | "grid";
function geometry(kind: Form) {
  const b = new Batch();
  if (kind === "tower" || kind === "grid") lattice(b, kind === "tower");
  else if (kind === "single" || kind === "narrow")
    monopole(b, kind === "narrow");
  else
    distribution(
      b,
      [0, 0, 0],
      0,
      kind === "drum" || kind === "distant",
      kind === "line" || kind === "drum",
      kind === "drum",
    );
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(b.p, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(b.colors, 3));
  g.computeVertexNormals();
  return g;
}

type Height = (x: number, z: number) => number;

// A lattice has a larger base than the original mast. Use a slim tubular
// version near the road, another support, existing footprints or steep land.
function room(
  post: Support,
  geo: T.BufferGeometry,
  base: number,
  height: Height,
  free: (x: number, z: number) => boolean,
) {
  const { x, z } = post;
  if (geo.userData.nearLane?.(x, z, 2.65)) return false;
  const reach = 1.85 / M;
  for (const u of [-reach, reach])
    for (const v of [-reach, reach]) {
      if (
        Math.abs(height(x + u, z + v) - base) * M > 0.31 ||
        !free(x + u, z + v)
      )
        return false;
    }
  return free(x, z);
}

export function utilityScene(group: T.Group, height: Height) {
  const frames = new Map<Form, T.InstancedMesh>();
  const surface = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.16,
  });
  const transform = new T.Matrix4(),
    tint = new T.Color(),
    scale = new T.Vector3().setScalar(1 / M);
  const cables = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({
      color: 0x232930,
      transparent: true,
      opacity: 0.61,
      depthWrite: false,
    }),
  );
  cables.renderOrder = 14;
  group.add(cables);
  let supply: number[][][] | undefined;
  let installation: ReturnType<typeof network> | undefined;
  function put(kind: Form, post: Support, y: number) {
    let m = frames.get(kind);
    if (!m) {
      // No allocations for mapped fittings in areas without mapped spans.
      m = new T.InstancedMesh(geometry(kind), surface, 200);
      // Let instanceView crop individual poles for the colour and sun passes.
      m.frustumCulled = false;
      m.count = 0;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.receiveShadow = true;
      m.castShadow = ["tower", "narrow", "line", "drum", "single"].includes(
        kind,
      );
      frames.set(kind, m);
      group.add(m);
    }
    if (m.count >= m.instanceMatrix.count) return false;
    transform.makeRotationY(post.angle).scale(scale);
    transform.setPosition(post.x, y, post.z);
    m.setMatrixAt(m.count, transform);
    tint.setScalar(0.84 + 0.13 * Math.cos(post.x * 223 + post.z * 153));
    m.setColorAt(m.count++, tint);
    return true;
  }
  function update(
    data: number[][][],
    geo: T.BufferGeometry,
    here: T.Vector3,
    t: number,
    walls: number[],
    free: (x: number, z: number) => boolean,
  ) {
    if (!installation || supply !== data) {
      supply = data;
      installation = network(data);
    }
    for (const m of frames.values()) m.count = 0;
    const near = (p: Support) =>
      Math.abs(p.x - here.x) < 4 && Math.abs(p.z - here.z) < 4;
    const selected = installation.posts.filter(near);
    const wires: number[] = [];
    let towers = 0,
      feeders = 0,
      fittings = 0,
      mapped = 0,
      open = 0;
    for (const p of selected) {
      const { x, z, h, kind, angle } = p;
      const y = height(x, z);
      const detail = ((x - here.x) ** 2 + (z - here.z) ** 2) * M * M < 61 ** 2;
      const tower = kind === "T";
      const spread =
        tower &&
        room(p, geo, y, height, free) &&
        pathClear(
          x,
          z,
          geo.getAttribute("position"),
          geo.getAttribute("roadWidth"),
          t,
        ) &&
        !selected.some(
          (q) => q !== p && (q.x - x) ** 2 + (q.z - z) ** 2 < (5 / M) ** 2,
        );
      const transformer = Math.sin(x * 82 - z * 155) > 0.5;
      const form: Form = spread
        ? detail
          ? "tower"
          : "grid"
        : tower
          ? "narrow"
          : h > 10
            ? "single"
            : transformer
              ? detail
                ? "drum"
                : "distant"
              : detail
                ? "line"
                : "plain";
      if (!put(form, p, y)) continue;
      mapped++;
      if (tower) towers++;
      if (kind === "P") feeders++;
      if (h === 10 && detail) fittings++;
      // Keep the shaft location used by the drive and walking layers.
      walls.push(x, z, x, z);
      if (spread) {
        open++;
        const C = (Math.cos(angle) * 1.76) / M,
          S = (Math.sin(angle) * 1.76) / M;
        const edge = (a: number, b: number) => [
          x + C * a + S * b,
          z - S * a + C * b,
        ];
        const corners = [edge(-1, -1), edge(1, -1), edge(1, 1), edge(-1, 1)];
        for (let j = 0; j < 4; j++)
          walls.push(...corners[j], ...corners[(j + 1) % 4]);
      }
    }
    for (const line of installation.lines) {
      const { a, b } = line;
      if (near(a) || near(b))
        visitSpan(line, height(a.x, a.z), height(b.x, b.z), wires);
    }
    for (const m of frames.values()) {
      m.visible = !!m.count;
      if (!m.count) continue;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    cables.visible = wires.length > 0;
    if (wires.length) {
      cables.geometry.dispose();
      cables.geometry = new T.BufferGeometry();
      cables.geometry.setAttribute(
        "position",
        new T.Float32BufferAttribute(wires, 3),
      );
    }
    return {
      mappedSupports: mapped,
      openFrames: open,
      taggedTowers: towers,
      taggedPoles: feeders,
      hardware: fittings,
    };
  }
  return {
    update,
    dispose() {
      for (const m of frames.values()) {
        m.geometry.dispose();
        m.dispose();
      }
      frames.clear();
      cables.geometry.dispose();
      cables.material.dispose();
      surface.dispose();
    },
  };
}
