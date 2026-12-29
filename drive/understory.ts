import { leafResponse } from "./canopy-light.ts";
import * as T from "three";
import { streetImage } from "./drive-assets";
import { fieldWind } from "./meadow";
import { Batch } from "./palm";
import { coverAt, photoAt } from "./relief";
import { crownBase } from "./enclosure.ts";
import { excludedSpace } from "./green-spaces.ts";
import { roadGrade } from "./verge";
import { parkSites, type Shrub } from "./shrub-sites.ts";

type Point = [number, number, number];
type Field = (x: number, z: number) => number;
type Support = (x: number, z: number) => number | undefined;
type StreetEdge = { w: number; y: number; d: number; under?: number };

// Re-light the whole volume, not every intersecting sprig. Leaf tops get
// more sky, the underside receives bounced light. Pink petals do not take
// on the green tint. The top view fades away when the eye is level with it.
function leaves(refresh: () => void) {
  const material = new T.MeshLambertMaterial({
    map: streetImage("street/understory.webp", "transparent", refresh),
    side: T.DoubleSide,
    alphaToCoverage: true,
    alphaTest: 0.4,
    vertexColors: true,
  });
  material.customProgramCacheKey = () => "garden-season";
  material.onBeforeCompile = (s) => {
    leafResponse(s);
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <color_fragment>",
        `
      float upper=1.-step(.5,vMapUv.y);
      float skyAccess=max(upper,smoothstep(.61,.9,vMapUv.y));
      float petals=smoothstep(.055,.24,diffuseColor.r-diffuseColor.g);
      vec3 foliage=mix(vColor.rgb,vec3(.85,.76,.78),petals);
      diffuseColor.rgb*=foliage*mix(.28,.92,skyAccess);
    `,
      )
      .replace(
        "#include <normal_fragment_begin>",
        `
      #include <normal_fragment_begin>
      normal=normalize(normal*.28+viewMatrix[1].xyz);
    `,
      );
  };
  return material;
}

function crown(mesh: Batch, flex: number[], site: Shrub, y: number) {
  const { x, z, h, seed, d, angle } = site;
  const hedge = site.source === "hedge";
  const variety = hedge
    ? (seed >>> 12) % 2
    : seed % 13 < 2
      ? 3
      : (seed >>> 14) % 3;
  const tint = [0xb4bf92, 0x96a87c, 0x9db585, 0x98b295, 0xbcbc88][
    (seed >>> 16) % 5
  ];
  const w = hedge ? Math.max(0.94, 1.18 * h) : 1.07 * h;
  const span = hedge ? 0.58 * h : w;
  const C = Math.cos(angle),
    S = Math.sin(angle);
  const u = variety / 4 + 0.006,
    v = u + 0.238;
  const point = (a: number, b: number, t: number): Point => [
    x + C * w * a - S * span * b,
    y + t * h,
    z + S * w * a + C * span * b,
  ];
  const force = 0.016 * h;
  // Bent side faces wrap the scanned sprays around a common stem.
  const root = hedge ? -0.23 : -0.18;
  const strips = d < 29 * 29 ? 3 : 2;
  for (let i = 0; i < strips; i++) {
    const a = (i * Math.PI) / strips + 0.39 * ((seed % 7) / 6 - 0.5);
    const tip = 1.14 + 0.06 * Math.sin(seed + i * 2.1);
    const dx = Math.cos(a),
      dz = Math.sin(a);
    const fold = i % 2 ? -0.22 : 0.22;
    const l = point(-dx, -dz, root),
      r = point(dx, dz, root);
    const m = point(-dz * fold, dx * fold, root);
    const t = point(-dz * fold * 0.64, dx * fold * 0.64, tip);
    const left = point(-dx * 1.05, -dz * 1.05, tip);
    const right = point(dx * 1.05, dz * 1.05, tip);
    const start = (seed >> i) & 1 ? u : v,
      end = start === u ? v : u;
    mesh.quad(l, m, t, left, tint, start, 0.603, (u + v) * 0.5, 0.922);
    mesh.quad(m, r, right, t, tint, (u + v) * 0.5, 0.603, end, 0.922);
    for (let j = 0; j < 2; j++) flex.push(0, 0, force, 0, force, force);
  }
  mesh.quad(
    point(-1, -1, 0.69),
    point(-1, 1, 0.74),
    point(1, 1, 0.8),
    point(1, -1, 0.74),
    tint,
    u,
    0.007,
    v,
    0.493,
  );
  flex.push(force, force, force, force, force, force);
}

export function understory(args: {
  ox: number;
  oz: number;
  fixed: T.Group;
  redraw: () => void;
  hedge: Shrub[];
  parkArea: boolean;
  site: Field;
  plot: Field;
  canopy: Field;
  ground: Field;
  nearest: (x: number, z: number) => StreetEdge;
  surface: Support;
  reserved: (x: number, z: number) => boolean;
  busy: (x: number, z: number, r: number) => boolean;
  clear: (x: number, z: number, edge: number, eye: number) => boolean;
  boundary: (a: Point, b: Point) => void;
}) {
  const { ox, oz, ground, site, plot, canopy } = args;
  const mobile = innerWidth < 800;
  const mesh = new Batch(),
    flex: number[] = [],
    bases: number[] = [];
  let hedges = 0,
    patches = 0;
  const local =
    (sample: Field): Field =>
    (x, z) =>
      sample((x + ox) / 69, (z + oz) / 69);
  const candidates = args.parkArea
    ? parkSites(
        ox,
        oz,
        mobile ? 52 : 69,
        site,
        plot,
        local(coverAt),
        local(photoAt),
        local(canopy),
      )
    : [];
  function place(p: Shrub) {
    const mapped = p.source === "hedge";
    const { x, z, h, d } = p;
    const q = args.nearest(x, z);
    if (
      q.d < q.w * 0.5 + (mapped ? 0.64 : 2.45) ||
      excludedSpace(site(x, z)) ||
      // A projected berm inside an unmodelled median can end up on
      // asphalt. Require a plantable surface outside the full reservation.
      args.reserved(x, z) ||
      args.busy(x, z, mapped ? 0.32 : 0.78) ||
      !args.clear(x, z, 0.72, 1.48)
    )
      return false;
    const level = ground(x, z);
    const base = crownBase(
      q,
      h * 1.6,
      level,
      args.surface(x, z) ?? roadGrade(level, q),
    );
    if (base === undefined) return false;
    crown(mesh, flex, p, base);
    if (d < 80 ** 2) bases.push(x, z, h);
    if (mapped && d < 62 ** 2) {
      const a = 0.41 * Math.cos(p.angle),
        b = 0.41 * Math.sin(p.angle);
      args.boundary([x - a, base, z - b], [x + a, base, z + b]);
    }
    return true;
  }
  for (const p of args.hedge) {
    if (hedges >= (mobile ? 170 : 270)) break;
    if (place(p)) hedges++;
  }
  for (const p of candidates) {
    if (patches >= (mobile ? 74 : 124)) break;
    if (place(p)) patches++;
  }
  if (mesh.p.length) {
    const drawn = mesh.mesh(leaves(args.redraw), args.fixed)!;
    fieldWind(drawn, flex, "shrub");
  }
  return { hedges, patches, bases };
}
