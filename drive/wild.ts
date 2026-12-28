import { Meadow, fieldWind, type loadMeadow } from "./meadow";
import { roadGrade } from "./verge";
import * as T from "three";
import { streetImage } from "./drive-assets";
import { Batch } from "./palm";
import { vegetationAt } from "./relief";

// This layer represents *habitat*, not an inventory of individual trees.
// Decisions are anchored to the map grid so a camera turn, seek or reversal
// does not randomise the plants. The road centre and mapped parcels win.
type Point = [number, number, number];
type Line = (x: number, z: number) => { d: number; w: number; y: number };

function leafMaterial(texture: string, refresh: () => void, cutoff: number) {
  const m = new T.MeshLambertMaterial({
    map: streetImage("street/" + texture + ".webp", "transparent", refresh),
    side: T.DoubleSide,
    alphaTest: cutoff,
    alphaToCoverage: true,
    vertexColors: true,
  });
  m.customProgramCacheKey = () => "grove-" + texture;
  m.onBeforeCompile = (s) => {
    if (texture === "grove")
      s.fragmentShader = s.fragmentShader.replace(
        "#include <color_fragment>",
        `
        // Horizontal crowns are for the aerial view. Fade away when
        // edge-on so that the canopy never forms a horizontal stripe.
        float eyeUp=dot(normalize(vViewPosition),viewMatrix[1].xyz);
        float overhead=1.-step(.5,vMapUv.y);
        diffuseColor.a*=mix(1.-.91*smoothstep(.68,.98,eyeUp),smoothstep(.29,.63,eyeUp),overhead);
        float chlorophyll=smoothstep(.001,.056,diffuseColor.g-max(diffuseColor.r,diffuseColor.b));
        float age=mix(.42,.98,max(overhead,smoothstep(.54,.93,vMapUv.y)));
        vec3 tint=mix(vec3(.67,.61,.54),mix(vec3(.68,.89,.66),vColor.rgb,.62),chlorophyll);
        diffuseColor.rgb*=tint*age;
      `,
      );
    else
      s.fragmentShader = s.fragmentShader.replace(
        "#include <color_fragment>",
        `
        #include <color_fragment>
        float basal=smoothstep(.026,.42,vMapUv.y);
        diffuseColor.rgb*=mix(.44,1.32,basal);
        `,
      );
    s.fragmentShader = s.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      `
      #include <normal_fragment_begin>
      // Light the canopy, not each individual intersecting plane.
      normal=normalize(normal*.32+viewMatrix[1].xyz);
    `,
    );
  };
  return m;
}

export function wildPlants(
  ox: number,
  oz: number,
  fixed: T.Group,
  ground: (x: number, z: number) => number,
  nearest: Line,
  plot: (x: number, z: number) => number,
  reserved: (x: number, z: number) => boolean,
  objectAt: (x: number, z: number, r: number) => boolean,
  mature: (x: number, z: number, h: number) => boolean,
  feet: number[],
  refresh: () => void,
  herbs: Awaited<ReturnType<typeof loadMeadow>>,
) {
  const woods = new Batch(),
    grass = new Batch();
  const mobile = innerWidth < 800;
  const blades = new Meadow(herbs, mobile ? 2080 : 3980);
  const sway: number[] = [];
  let closeTrees = 0;
  let trees = 0,
    low = 0;
  const maxTrees = mobile ? 350 : 590,
    maxLow = mobile ? 440 : 800;
  const canopy = (
    x: number,
    z: number,
    y: number,
    height: number,
    seed: number,
  ) => {
    const id = seed % 3;
    // Distinct crown proportions and the height of the roots in the atlas.
    const base = [0.036, 0.12, 0.09][id];
    const w = height / (1 - 2 * base),
      bottom = y - base * w - 0.14;
    const r = w * (0.45 + (seed % 11) * 0.011);
    const u = id / 3 + 0.002,
      end = (id + 1) / 3 - 0.002;
    const tint = [0x92c787, 0x79a367, 0x9ed898, 0x859d6b, 0x90aa6a, 0xb6c899][
      (seed >>> 12) % 6
    ];
    const twist = seed % 997;
    for (let i = 0; i < 3; i++) {
      const a = twist + (Math.PI * i) / 3;
      const dx = Math.sin(a) * r,
        dz = Math.cos(a) * r;
      const flip = (seed >> i) & 1;
      woods.quad(
        [x - dx, bottom, z - dz],
        [x + dx, bottom, z + dz],
        [x + dx, bottom + w, z + dz],
        [x - dx, bottom + w, z - dz],
        tint,
        flip ? u : end,
        0.502,
        flip ? end : u,
        0.998,
      );
    }
    // Upper foliage is also visible from the aerial view. Keep
    // the exposed rock at the base of species 3 out of the crown.
    const h = y + height * 0.7;
    const a = Math.cos(twist) * r,
      b = Math.sin(twist) * r;
    const point = (p: number, q: number): Point => [
      x + a * p - b * q,
      h + p * r * 0.12,
      z + b * p + a * q,
    ];
    const first = id === 2 ? 0 : id;
    woods.quad(
      point(-1, -1),
      point(-1, 1),
      point(1, 1),
      point(1, -1),
      tint,
      first / 3 + 0.003,
      0.003,
      (first + 1) / 3 - 0.003,
      0.497,
    );
  };
  function clump(
    x: number,
    z: number,
    y: number,
    h: number,
    seed: number,
    cover: number,
  ) {
    const shrub = cover === 2 || (cover === 1 && seed % 5 === 0);
    const crop = cover === 3;
    const near = x * x + z * z < 16 * 16;
    const blade = near && !shrub;
    const w = shrub ? h * 1.65 : Math.max(0.48, h * (crop ? 1.21 : 0.87));
    const tint = shrub
      ? 0x8fb76c
      : [0xabcc68, 0xb1cc83, 0xcdcc74, 0xb9cb95, 0xd1da76][(seed >>> 8) % 5];
    // Tall narrow leaves along a mapped field, near the walking camera.
    // Shapes have depth even as a clump moves across the field of view.
    if (blade) blades.add(x, z, y, h * (crop ? 0.94 : 1.06), seed, !crop);
    const sides = near ? 3 : 2;
    for (let k = 0; k < sides; k++) {
      const a =
        (k * Math.PI) / sides +
        (crop ? 2.214 + (((seed >>> 9) % 71) - 35) * 0.008 : seed % 179);
      const span = k && crop ? w * 0.69 : w;
      const dx = span * Math.cos(a),
        dz = span * Math.sin(a);
      const u = 0.503,
        v = shrub ? 0.64 : 0.022,
        top = shrub ? 0.88 : 0.475;
      const floor = y - 0.11 * h - 0.043;
      const force = (shrub ? 0.028 : 0.11) * h;
      sway.push(0, 0, force, 0, force, force);
      grass.quad(
        [x - dx, floor, z - dz],
        [x + dx, floor, z + dz],
        [x + dx - 0.1 * dz, floor + h, z + dz + 0.1 * dx],
        [x - dx - 0.1 * dz, floor + h, z - dz + 0.1 * dx],
        tint,
        u,
        v,
        0.997,
        top,
      );
    }
  }
  // A 6 m sampling lattice, with subcell displacement and a high detail
  // inner zone. The 32 bit hash also works across negative island coordinates.
  const candidates: {
    x: number;
    z: number;
    d: number;
    seed: number;
    cover: number;
  }[] = [];
  const extent = mobile ? 124 : 164;
  for (let i = Math.floor((ox - extent) / 6); i * 6 < ox + extent; i++) {
    for (let j = Math.floor((oz - extent) / 6); j * 6 < oz + extent; j++) {
      const seed = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
      const X = i * 6 + ((seed >>> 9) % 49) * 0.1,
        Z = j * 6 + ((seed >>> 22) % 49) * 0.1;
      const x = X - ox,
        z = Z - oz,
        d = x * x + z * z;
      if (d > extent * extent) continue;
      const cover = vegetationAt(X / 69, Z / 69, plot(x, z));
      if (!cover || (cover !== 2 && d > 97 * 97) || reserved(x, z)) continue;
      candidates.push({ x, z, d, seed, cover });
    }
  }
  for (const { x, z, d, seed, cover } of candidates.sort((a, b) => a.d - b.d)) {
    if (trees >= maxTrees && low >= maxLow) break;
    const q = nearest(x, z);
    if (q.d < q.w * 0.5 + 2.45 || (d < 70 ** 2 && objectAt(x, z, 1.45)))
      continue;
    // Same grade transition as streetGrid; keep the plant rooted when the
    // road is cut through a hill.
    const level = ground(x, z);
    const y = roadGrade(level, q);
    if (cover === 2 && trees < maxTrees) {
      const h = 4.1 + ((seed >>> 13) % 50) * 0.123;
      if (
        closeTrees < (mobile ? 3 : 5) &&
        d < 24 * 24 &&
        Math.abs(level - y) < 0.15 &&
        mature(x, z, h)
      ) {
        closeTrees++;
        trees++;
      } else {
        canopy(x, z, y, h, seed);
        if (d < 84 * 84) feet.push(x, z);
        trees++;
      }
    }
    if (low >= maxLow || d > 90 * 90) continue;
    const crop = cover === 3;
    const patch =
      0.5 +
      0.24 * Math.cos(0.18 * (ox + x) + 0.11 * (oz + z)) +
      0.26 * Math.sin(0.063 * (ox + x) - 0.17 * (oz + z));
    const h =
      (crop ? 0.78 + 0.63 * patch : cover === 2 ? 1.13 : 0.39) *
      (0.7 + (seed % 76) * 0.0085);
    if (cover === 1 && seed % 3) continue;
    clump(x, z, y, h, seed, cover);
    low++;
    if (d < 52 * 52) {
      // Fill nearby field margins in short groups, keeping the same setbacks.
      const n = crop ? (d < 21 * 21 ? 10 : 4) : cover === 2 ? 2 : 4;
      for (let k = 1; k <= n && low < maxLow; k++) {
        const a = 2.4 * k + (seed % 71);
        const across = ((k % 3) - 1) * 1.15 + 0.24 * Math.sin(a);
        const along = (Math.floor(k / 3) - 1) * 1.39 + 0.31 * Math.cos(a);
        const u = x + (crop ? across * 0.8 - along * 0.6 : 2.2 * Math.cos(a)),
          v = z + (crop ? across * 0.6 + along * 0.8 : 1.6 * Math.sin(a));
        if (
          vegetationAt((u + ox) / 69, (v + oz) / 69, plot(u, v)) !== cover ||
          reserved(u, v)
        )
          continue;
        const p = nearest(u, v);
        if (p.d < p.w * 0.5 + 2 || objectAt(u, v, 0.75)) continue;
        clump(
          u,
          v,
          roadGrade(ground(u, v), p),
          h * (0.84 + 0.14 * Math.cos(a)),
          seed + k,
          cover,
        );
        low++;
      }
    }
  }
  if (woods.p.length) woods.mesh(leafMaterial("grove", refresh, 0.29), fixed);
  if (grass.p.length) {
    const mesh = grass.mesh(leafMaterial("foliage", refresh, 0.36), fixed)!;
    fieldWind(mesh, sway, true);
  }
  blades.mesh(fixed);
  return { trees, low, blades: blades.count };
}
