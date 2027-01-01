import { eligibleGarden, eligiblePeak, type Peak } from "./park-peaks.ts";
import type { LotPlant } from "./parking-layout.ts";
import { woodland, type Crown } from "./canopy-shape.ts";
import { leafResponse } from "./canopy-light.ts";
import { avenueHeight, type StreetTree } from "./tree-lines.ts";
import { crownBase } from "./enclosure.ts";
import { Meadow, fieldWind, type loadMeadow } from "./meadow";
import { roadGrade } from "./verge";
import type { LandLevel } from "./land-contact";
import * as T from "three";
import { streetImage } from "./drive-assets";
import { Batch } from "./palm";
import { coverAt, photoAt, vegetationAt } from "./relief";
import {
  acceptCrown,
  crownAnchor,
  crownDensity,
  crownStep,
  plantHeight,
  seedAt,
} from "./canopy.ts";
import { excludedSpace, PARK, CAMPUS } from "./green-spaces.ts";

// This layer represents *habitat*, not an inventory of individual trees.
// Decisions are anchored to the map grid so a camera turn, seek or reversal
// does not randomise the plants. The road centre and mapped parcels win.
type Line = (
  x: number,
  z: number,
) => { d: number; w: number; y: number; under?: number };

function leafMaterial(refresh: () => void) {
  const m = new T.MeshLambertMaterial({
    map: streetImage("street/foliage.webp", "transparent", refresh),
    side: T.DoubleSide,
    alphaTest: 0.36,
    alphaToCoverage: true,
    vertexColors: true,
  });
  m.customProgramCacheKey = () => "grove-foliage";
  m.onBeforeCompile = (s) => {
    leafResponse(s);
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
  site: (x: number, z: number) => number,
  canopyAt: (x: number, z: number) => number,
  avenue: StreetTree[],
  surfaceAt: (x: number, z: number) => number | undefined,
  reserved: (x: number, z: number, mapped?: boolean) => boolean,
  objectAt: (x: number, z: number, r: number) => boolean,
  mature: (
    x: number,
    z: number,
    h: number,
    seed: number,
    level: number,
  ) => boolean,
  feet: number[],
  refresh: () => void,
  herbs: Awaited<ReturnType<typeof loadMeadow>>,
  land?: LandLevel,
  planting: LotPlant[] = [],
  peaks: Peak[] = [],
  nearBuilding: ((x: number, z: number) => boolean) | undefined,
  contact: (x: number, z: number, height: number, seed: number) => void,
) {
  const woods: Crown[] = [],
    grass = new Batch();
  const mobile = innerWidth < 800;
  const blades = new Meadow(herbs, mobile ? 2080 : 3980);
  const sway: number[] = [],
    shrubBases: number[] = [];
  let closeTrees = 0,
    estimated = 0,
    supported = 0,
    parkCrowns = 0,
    yardCrowns = 0;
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
    woods.push({ x, z, y, height, seed });
    contact(x, z, height, seed);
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
    if (shrub && near) shrubBases.push(x, z, w * 0.39);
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
      // Keep the lower edge of a nearby plant in contact on both sides
      // of the stem, even where it straddles a diagonal in the terrain.
      const offset = (u: number, v: number) =>
        near && land
          ? T.MathUtils.clamp((land(u, v) ?? y) - y, -h * 0.38, h * 0.38)
          : 0;
      const left = floor + offset(x - dx, z - dz);
      const right = floor + offset(x + dx, z + dz);
      const force = (shrub ? 0.028 : 0.11) * h;
      sway.push(0, 0, force, 0, force, force);
      grass.quad(
        [x - dx, left, z - dz],
        [x + dx, right, z + dz],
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
  // Keep mapped tree nodes separate from samples along a mapped row. Use
  // the closest ones for full GLBs, then draw the rest in one crown batch.
  // Never move a trunk to solve a conflict with a street or building.
  let points = 0,
    row = 0,
    models = 0;
  for (const { x, z, d, seed, point } of avenue) {
    if (points + row >= (mobile ? 96 : 156)) break;
    const q = nearest(x, z);
    if (
      q.d < q.w * 0.5 + 0.55 ||
      reserved(x, z, true) ||
      excludedSpace(site(x, z)) ||
      objectAt(x, z, 0.61)
    )
      continue;
    const level = ground(x, z);
    const h = avenueHeight(canopyAt((ox + x) / 69, (oz + z) / 69), seed);
    const root = crownBase(
      q,
      h,
      level,
      surfaceAt(x, z) ?? land?.(x, z) ?? roadGrade(level, q),
    );
    if (root === undefined) continue;
    if (
      models < (mobile ? 8 : 12) &&
      d < 70 ** 2 &&
      mature(x, z, h, seed, root)
    )
      models++;
    else {
      canopy(x, z, root, h, seed);
      if (d < 84 ** 2) feet.push(x, z);
    }
    if (point) points++;
    else row++;
  }
  // A 6 m sampling lattice, with subcell displacement and a high detail
  // inner zone. The 32 bit hash also works across negative island coordinates.
  const candidates: {
    x: number;
    z: number;
    d: number;
    seed: number;
    cover: number;
    crown: number;
    anchored: boolean;
    fine?: "park" | "yard";
  }[] = [];
  const extent = mobile ? 124 : 164;
  // Actual metre coordinates of the original CHM cells, including on
  // islands west of the origin. A residual sparse crown gets at most one
  // anchor. In stands it is the density, not a made-up inventory, that is
  // rendered. Existing protected plots, coast and travel clearances win.
  const occupied = new Set<number>();
  const key = (i: number, j: number) => i * 262144 + j;
  // Replace a coarse anchor by a locally supported peak where the higher
  // resolution height and image both agree. No jitter, no new tree budget.
  // Keep exact mapped tree nodes and street rows ahead of satellite peaks.
  const refined = new Set<number>();
  for (const peak of peaks) {
    const { x, z, code, photo, adjacent, garden } = peak;
    const use = site(x, z);
    if (!garden && use !== PARK && use !== CAMPUS) continue;
    const a = x + ox,
      b = z + oz,
      u = a / 69,
      v = b / 69;
    // The centre and ring were sampled on the matching z17 grid,
    // including parks beyond the smaller runtime orthophoto set.
    const accepted = garden
      ? eligibleGarden(peak, use, plot(x, z), coverAt(u, v))
      : eligiblePeak(code, use, plot(x, z), coverAt(u, v), photo, adjacent);
    if (!accepted || reserved(x, z) || (garden && !nearBuilding?.(x, z))) continue;
    if (avenue.some((t) => (x - t.x) ** 2 + (z - t.z) ** 2 < 3.8 ** 2))
      continue;
    const q = nearest(x, z);
    if (q.d < q.w * 0.5 + 2.45 || objectAt(x, z, 1.45)) continue;
    const k = key(Math.floor(a / crownStep), Math.floor(b / crownStep));
    refined.add(k);
    occupied.add(k);
    candidates.push({
      x,
      z,
      d: x * x + z * z,
      seed: seedAt(Math.floor((a * 64) / 69), Math.floor((b * 64) / 69)),
      cover: 2,
      crown: code,
      anchored: true,
      fine: garden ? "yard" : "park",
    });
  }
  for (
    let i = Math.floor((ox - extent) / crownStep);
    i * crownStep < ox + extent;
    i++
  ) {
    for (
      let j = Math.floor((oz - extent) / crownStep);
      j * crownStep < oz + extent;
      j++
    ) {
      if (refined.has(key(i, j))) continue;
      const code = canopyAt((i + 0.5) / 8, (j + 0.5) / 8);
      if (!code) continue;
      const anchor = crownAnchor(i, j, code);
      const x = anchor.x - ox,
        z = anchor.z - oz,
        d = x * x + z * z;
      if (d > extent * extent) continue;
      const sx = anchor.x / 69,
        sz = anchor.z / 69;
      if (
        !acceptCrown(
          code,
          site(x, z),
          plot(x, z),
          coverAt(sx, sz),
          photoAt(sx, sz),
        ) ||
        reserved(x, z)
      )
        continue;
      occupied.add(key(i, j));
      candidates.push({
        x,
        z,
        d,
        seed: anchor.seed,
        cover: 2,
        crown: code,
        anchored: true,
      });
    }
  }
  for (let i = Math.floor((ox - extent) / 6); i * 6 < ox + extent; i++) {
    for (let j = Math.floor((oz - extent) / 6); j * 6 < oz + extent; j++) {
      const seed = seedAt(i, j);
      const X = i * 6 + ((seed >>> 9) % 49) * 0.1,
        Z = j * 6 + ((seed >>> 22) % 49) * 0.1;
      const x = X - ox,
        z = Z - oz,
        d = x * x + z * z;
      if (d > extent * extent) continue;
      const cover = vegetationAt(X / 69, Z / 69, plot(x, z));
      if (
        !cover ||
        (cover !== 2 && d > 97 * 97) ||
        excludedSpace(site(x, z)) ||
        reserved(x, z)
      )
        continue;
      const k = key(Math.floor(X / crownStep), Math.floor(Z / crownStep));
      if (cover === 2 && refined.has(k)) continue;
      const code =
        cover === 2 && occupied.has(k) ? canopyAt(X / 69, Z / 69) : 0;
      if (code && crownDensity(code) < 2) continue;
      candidates.push({ x, z, d, seed, cover, crown: code, anchored: false });
    }
  }
  const crowns = new Map<number, { x: number; z: number }[]>();
  // Keep old dense cover where there is no height estimate. Where there
  // is one, avoid placing trees right on top of each other.
  function crowded(x: number, z: number) {
    const i = Math.floor(x / 4),
      j = Math.floor(z / 4);
    for (let u = i - 1; u <= i + 1; u++)
      for (let v = j - 1; v <= j + 1; v++) {
        const list = crowns.get(key(u, v));
        if (list?.some((a) => (a.x - x) ** 2 + (a.z - z) ** 2 < 3.8 ** 2))
          return true;
      }
    const k = key(i, j),
      group = crowns.get(k);
    if (group) group.push({ x, z });
    else crowns.set(k, [{ x, z }]);
    return false;
  }
  for (const { x, z, d, seed, cover, crown, anchored, fine } of candidates.sort(
    (a, b) => a.d - b.d,
  )) {
    if (trees >= maxTrees && low >= maxLow) break;
    const q = nearest(x, z);
    if (q.d < q.w * 0.5 + 2.45 || (d < 70 ** 2 && objectAt(x, z, 1.45)))
      continue;
    // Same grade transition as streetGrid; keep the plant rooted when the
    // road is cut through a hill.
    const level = ground(x, z);
    const y = land?.(x, z) ?? roadGrade(level, q);
    if (cover === 2 && trees < maxTrees) {
      const h = plantHeight(crown, seed);
      const root = crownBase(q, h, level, y);
      if (root === undefined) continue;
      if (crown) {
        if (crowded(x, z)) continue;
        estimated++;
        if (anchored) supported++;
        if (fine === "park") parkCrowns++;
        if (fine === "yard") yardCrowns++;
      }
      if (
        closeTrees < (mobile ? 3 : 5) &&
        d < (crown ? 46 : 24) ** 2 &&
        Math.abs(level - root) < 0.15 &&
        mature(x, z, h, crown ? seed : 0, root)
      ) {
        closeTrees++;
        trees++;
      } else {
        canopy(x, z, root, h, seed);
        if (d < 84 * 84) feet.push(x, z);
        trees++;
      }
    }
    // A crown over a garden is not evidence for a cluster of shrubs
    // at the same position. Leave the entrance and pavement accessible.
    if (fine === "yard" || low >= maxLow || d > 90 * 90) continue;
    const crop = cover === 3;
    const patch =
      0.5 +
      0.24 * Math.cos(0.18 * (ox + x) + 0.11 * (oz + z)) +
      0.26 * Math.sin(0.063 * (ox + x) - 0.17 * (oz + z));
    const h =
      (crop ? 0.78 + 0.63 * patch : cover === 2 ? 1.13 : 0.39) *
      (0.7 + (seed % 76) * 0.0085);
    if (cover === 1 && seed % 3) continue;
    // A crossed shrub reaches 0.825 of its height sideways before wind.
    // Test the offsets separately. Some field tufts are closer to the
    // wall than the parent, even on the other side of a portal.
    const base = crownBase(q, h * 1.3, level, y);
    if (base === undefined) continue;
    clump(x, z, base, h, seed, cover);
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
          excludedSpace(site(u, v)) ||
          reserved(u, v)
        )
          continue;
        const p = nearest(u, v);
        if (p.d < p.w * 0.5 + 2 || objectAt(u, v, 0.75)) continue;
        const altitude = ground(u, v);
        const scale = h * (0.84 + 0.14 * Math.cos(a));
        const root = crownBase(
          p,
          scale * 1.3,
          altitude,
          land?.(u, v) ?? roadGrade(altitude, p),
        );
        if (root === undefined) continue;
        clump(u, v, root, scale, seed + k, cover);
        low++;
      }
    }
  }
  // Patches of green in GSI aerial imagery. Never treat these as
  // surveyed trunks. Reuse the existing meshes, textures and budgets.
  let gardens = 0,
    smallTrees = 0;
  const planDistance = (p: LotPlant) => (p.x - ox) ** 2 + (p.z - oz) ** 2;
  for (const plant of planting.sort(
    (a, b) => planDistance(a) - planDistance(b),
  )) {
    const x = plant.x - ox,
      z = plant.z - oz,
      d = x * x + z * z;
    if (d > 110 ** 2 || gardens >= (mobile ? 42 : 70)) break;
    const q = nearest(x, z);
    if (q.d < q.w * 0.5 + 1.55 || objectAt(x, z, 0.5)) continue;
    const { radius, seed, tall } = plant;
    const level = ground(x, z);
    const y = land?.(x, z) ?? roadGrade(level, q);
    const h = tall
      ? 3.25 + (seed % 1001) * 0.002
      : Math.min(0.93, radius * 0.75);
    const root = crownBase(q, h, level, y);
    if (root === undefined) continue;
    if (tall && trees < maxTrees) {
      if (
        smallTrees < (mobile ? 2 : 4) &&
        d < 44 ** 2 &&
        Math.abs(level - root) < 0.17 &&
        mature(x, z, h, seed, root)
      ) {
        smallTrees++;
      } else {
        canopy(x, z, root, h, seed);
        feet.push(x, z);
      }
      trees++;
      gardens++;
    } else if (low < maxLow && radius > 0.55) {
      clump(x, z, root, h, seed, 2);
      low++;
      gardens++;
    }
  }
  if (woods.length)
    fixed.add(
      woodland(
        woods,
        mobile,
        streetImage("street/grove.webp", "transparent", refresh),
      ),
    );
  if (grass.p.length) {
    const mesh = grass.mesh(leafMaterial(refresh), fixed)!;
    fieldWind(mesh, sway, true);
  }
  blades.mesh(fixed);
  return {
    trees,
    low,
    blades: blades.count,
    gardens,
    shrubBases,
    estimated,
    supported,
    parkCrowns,
    yardCrowns,
    closeTrees,
    points,
    row,
    models,
  };
}
