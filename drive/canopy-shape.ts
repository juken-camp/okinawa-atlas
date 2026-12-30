import * as T from "three";
import { leafResponse } from "./canopy-light.ts";
import { fieldWind } from "./meadow.ts";

export type Crown = {
  x: number;
  z: number;
  y: number;
  height: number;
  seed: number;
};

const distance = (a: Crown) => a.x * a.x + a.z * a.z;

// These are the trees *after* the closest GLBs have been assigned. Keep
// each stem at the accepted location. Only the shape is invented here.
export function woodland(sites: Crown[], compact: boolean, map: T.Texture) {
  const positions: number[] = [],
    normals: number[] = [],
    colours: number[] = [],
    uv: number[] = [],
    sway: number[] = [],
    indices: number[] = [];

  function vertex(
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    r: number, g: number, b: number,
    u: number, v: number, flex: number,
  ) {
    const scale = 127 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    positions.push(x, y, z);
    normals.push(Math.round(nx * scale), Math.round(ny * scale), Math.round(nz * scale));
    colours.push(Math.round(r * 255), Math.round(g * 255), Math.round(b * 255));
    uv.push(Math.round(u * 65535), Math.round(v * 65535));
    sway.push(flex);
  }

  // Four successive rim vertices, with an optional raised centre.
  function surface(arched: boolean) {
    const a = sway.length - (arched ? 5 : 4);
    if (arched) {
      for (let k = 0; k < 4; k++)
        indices.push(a + k, a + ((k + 1) % 4), a + 4);
    } else indices.push(a, a + 1, a + 2, a, a + 2, a + 3);
  }

  const starts: number[] = [];
  const ordered = sites.slice().sort(
    (a, b) => distance(a) - distance(b) || a.seed - b.seed,
  );
  for (const [i, site] of ordered.entries()) {
    starts.push(indices.length);
    const { x, z, y, height: h, seed } = site;
    const d = distance(site);
    const fine = i < (compact ? 14 : 24) && d < (compact ? 32 : 39) ** 2;
    const forked = i < (compact ? 48 : 80) && d < (compact ? 61 : 74) ** 2;
    const yaw = seed % 997;
    const spread = ((seed >>> 8) & 255) / 255;
    const warmth = ((seed >>> 20) & 255) / 255;
    const gain = .8 + (seed % 97) * .0031;
    const r = (.36 + .27 * warmth) * gain,
      g = (.57 + .19 * warmth) * gain,
      b = (.57 - .21 * warmth) * gain;

    if (!forked) {
      // Eight faces. The two profiles carry the silhouette, even in
      // dense parks. Keep the cross section below the sky line: the old
      // cap at .985 h read as a pointed roof above the real leaves.
      const id = spread > .52 ? 1 : 0;
      const base = id ? .12 : .036;
      const width = h / (1 - 2 * base);
      const floor = y - base * width - .14;
      const radius = h * (.46 + .15 * spread);
      for (let k = 0; k < 2; k++) {
        const a = yaw + k * 1.54;
        const dx = Math.cos(a), dz = Math.sin(a);
        const flip = (seed >> k) & 1 ? -1 : 1;
        const view = id || ((k + seed) & 1) * 2;
        for (let j = 0; j < 4; j++) {
          const side = j === 1 || j === 2 ? 1 : -1;
          const top = j > 1;
          const extent = radius * (side + (top ? .07 * flip : 0));
          vertex(
            x + dx * extent, top ? y + h + base * width : floor, z + dz * extent,
            dx * side, top ? 1.24 : .12, dz * side,
            top ? r : .38, top ? g : .34, top ? b : .32,
            (view + .5 + .487 * side * flip) / 3, top ? .997 : .503,
            top ? .007 * h : 0,
          );
        }
        surface(false);
      }
      const dx = Math.cos(yaw), dz = Math.sin(yaw);
      for (let j = 0; j < 5; j++) {
        const u = j === 4 ? 0 : j === 1 || j === 2 ? 1 : -1;
        const v = j === 4 ? 0 : j >= 2 ? 1 : -1;
        const px = dx * u - dz * v, pz = dz * u + dx * v;
        const radial = (.38 + spread * .113) * h;
        const slope = (.036 + .072 * warmth) * u + (.082 - .147 * spread) * v;
        vertex(
          x + radial * px, y + h * (.675 + slope + (j === 4 ? .065 : 0)), z + radial * pz,
          px, .87, pz, .89 * r, .91 * g, .92 * b,
          (id + .5 + u * .48) / 3, .25 + v * .241, .004 * h,
        );
      }
      surface(true);
      continue;
    }

    // A continuous bark patch from the same scanned tree, inset to
    // keep neighbouring cutouts out of the mip footprint. Project in a
    // different direction on each limb, without a seam or extra vertices.
    const wood = ((seed >>> 7) % 139) / 139;
    let grain = 0;
    function ring(
      cx: number, cy: number, cz: number, radius: number,
      n: number, row: number, tone: number,
    ) {
      const first = sway.length;
      if (!row) grain += 2.1;
      for (let j = 0; j < n; j++) {
        const a = yaw + j * Math.PI * 2 / n;
        const dx = Math.cos(a), dz = Math.sin(a);
        const face = Math.cos(a + grain);
        const shade = tone * (.86 + .12 * face + .1 * wood);
        vertex(
          cx + radius * dx, cy, cz + radius * dz,
          dx, .14, dz, shade, shade * (.90 + .1 * wood), shade * (.84 + .15 * wood),
          .833 + .11 * face + .05 * (wood - .5),
          .048 + .404 * Math.max(0, Math.min(1, (cy - y) / h)), 0,
        );
        if (row) {
          const p = first + j, q = first + (j + 1) % n;
          indices.push(p - n, p, q, p - n, q, q - n);
        }
      }
    }

    // The first two overhead crown samples contain leaves all around the
    // perimeter. Wrap them around each branch tip at different inclinations.
    // Light the volume of the spray, including the back of every leaf.
    function foliage(
      cx: number, cy: number, cz: number, radius: number, height: number,
      angle: number, variation: number,
    ) {
      const light = .85 + (variation % 53) * .0048;
      const age = ((variation >>> 4) & 63) / 63 - .5;
      for (let k = 0; k < (fine ? 3 : 2); k++) {
        const a = angle + k * 1.49;
        const dx = Math.cos(a), dz = Math.sin(a);
        const wobble = ((variation >>> (k * 4)) & 15) / 15 - .5;
        const slope = k === 0 ? .24 + .09 * wobble
          : k === 1 ? .80 + .45 * wobble : 1.28 + .38 * wobble;
        const tilt = Math.sin(slope), up = Math.cos(slope);
        const id = (variation >>> k) & 1;
        const flip = (variation >>> (k + 5)) & 1 ? -1 : 1;
        for (let j = 0; j < (fine ? 5 : 4); j++) {
          const u = j === 4 ? 0 : j === 1 || j === 2 ? 1 : -1;
          const v = j === 4 ? 0 : j >= 2 ? 1 : -1;
          const bow = j === 4 ? .21 + .1 * wobble : fine ? -.07 : .095 * u * v;
          const reach = bow * up - v * tilt;
          const px = dx * reach - dz * u, pz = dz * reach + dx * u;
          const py = v * up + bow * tilt;
          const tone = light * (.83 + .21 * py);
          vertex(
            cx + radius * px, cy + height * py, cz + radius * pz,
            .71 * px + (cx - x) / h, .62 + .53 * py, .71 * pz + (cz - z) / h,
            r * tone * (1 + .27 * age), g * tone, b * tone * (1 - .15 * age),
            (id + .5 + u * .49 * flip) / 3, .25 + v * .244,
            h * (.005 + py * .003),
          );
        }
        surface(fine);
      }
    }

    const sides = fine ? 6 : 3;
    const stem = Math.min(.32, h * (.021 + spread * .013));
    const fork = y + h * (.13 + ((seed >>> 16) % 55) * .0034);
    const fx = x + Math.cos(yaw) * .034 * h, fz = z + Math.sin(yaw) * .034 * h;
    const lean = h * (.03 + (seed % 89) * .0007);
    const ax = x + Math.cos(yaw + 1.6) * lean;
    const az = z + Math.sin(yaw + 1.6) * lean;
    const tip = .235 - .034 * spread;
    const top = y + h * (1 - tip);
    ring(x, y - .14, z, 1.6 * stem, sides, 0, .48);
    if (fine) ring(x, y + .057 * h, z, stem, sides, 1, .92);
    ring(fx, fork, fz, stem * .74, sides, fine ? 2 : 1, .83);
    ring(ax, top, az, stem * .15, sides, fine ? 3 : 2, .54);
    foliage(ax, top, az, (.31 + spread * .055) * h, tip * h, yaw, seed);

    const count = 4 + (seed & 1);
    for (let j = 0; j < count; j++) {
      const bits = Math.imul(seed ^ (j + 1) * 979, 2654435761) >>> 0;
      // Stagger the forks up the tapered stem. An imperfect spiral and
      // varying elbows avoid a single, symmetric V when seen in profile.
      const a = yaw + j * 2.4 + (bits % 97) * .005;
      const reach = h * (.132 + spread * .091 + ((bits >>> 9) % 64) * .00165);
      const dx = reach * Math.cos(a), dz = reach * Math.sin(a);
      const half = h * (.17 + ((bits >>> 20) % 60) * .0011);
      const floor = Math.min(.53 * h, Math.max(2.14, .29 * h));
      const level = y + Math.max(floor + half, h * (.50 + ((bits >>> 24) % 91) * .0028));
      const n = fine ? 4 : 3;
      const t = Math.min(j * .084 + .002 * ((bits >>> 11) & 63), (level - .13 * h - fork) / (top - fork));
      const bx = fx + (ax - fx) * t, by = fork + (top - fork) * t;
      const bz = fz + (az - fz) * t;
      const girth = stem * (.47 + .0021 * ((bits >>> 4) & 63) - .32 * t);
      ring(bx, by, bz, girth, n, 0, .73);
      if (fine) {
        const bend = ((bits >>> 15) % 79) * .0065 - .2535;
        const out = .33 + ((bits >>> 6) % 64) * .0065;
        const rise = .31 + (bits % 71) * .0046;
        ring(
          bx + (x + dx - bx) * out - dz * bend,
          by + (level - by) * rise,
          bz + (z + dz - bz) * out + dx * bend,
          girth * .65, n, 1, .82,
        );
      }
      ring(x + dx, level, z + dz, stem * .094, n, fine ? 2 : 1, .42);
      const radius = h * (.202 + ((bits >>> 14) % 56) * .00126);
      foliage(x + dx, level, z + dz, radius, half, a, bits);
    }
  }

  const geometry = new T.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new T.Int8BufferAttribute(normals, 3, true));
  geometry.setAttribute("color", new T.Uint8BufferAttribute(colours, 3, true));
  geometry.setAttribute("uv", new T.Uint16BufferAttribute(uv, 2, true));
  const material = new T.MeshLambertMaterial({
    map,
    side: T.DoubleSide,
    alphaTest: .29,
    alphaToCoverage: true,
    vertexColors: true,
  });
  material.customProgramCacheKey = () => "grove-forks";
  material.onBeforeCompile = (s) => {
    leafResponse(s);
    s.fragmentShader = s.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      `#include <normal_fragment_begin>
      normal *= faceDirection;
      float leaf = (1.-step(.5,vMapUv.y))*(1.-step(.6666667,vMapUv.x));
      totalEmissiveRadiance+=diffuseColor.rgb*leaf*(.32-.24*leafNight)*
          min(vec3(.49),getAmbientLightIrradiance(ambientLightColor)*2.3);`,
    );
  };
  const mesh = new T.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  fieldWind(mesh, sway);
  if (ordered.length >= 8) {
    starts.push(indices.length);
    canopyView(mesh, ordered, starts);
  }
  return mesh;
}

// The view and the shadow map share a single index upload. Keep the
// original depth order in each pass, including off-screen shadow casters.
// Only rebuild the two runs when a whole crown enters or leaves a frustum.
function canopyView(mesh: T.Mesh, sites: Crown[], starts: number[]) {
  const g = mesh.geometry;
  const original = g.index!.array;
  const selected = new Uint8Array(sites.length);
  const bounds = new T.Sphere();
  const data = new Uint16Array(original.length * 2);
  const stream = new T.BufferAttribute(data, 1).setUsage(T.DynamicDrawUsage);
  let eye = 0, total = 0;
  const colour = () => g.setDrawRange(0, eye);
  mesh.onBeforeShadow = () => g.setDrawRange(eye, total - eye);
  mesh.onAfterShadow = colour;

  function collect(bit: number) {
    for (let k = 0; k < sites.length; k++) {
      if (!(selected[k] & bit)) continue;
      const a = starts[k];
      while (k + 1 < sites.length && (selected[k + 1] & bit)) k++;
      const b = starts[k + 1];
      data.set(original.subarray(a, b), total);
      total += b - a;
    }
  }

  mesh.userData.canopyView = (camera: T.Frustum, light?: T.Frustum) => {
    const scale = mesh.matrixWorld.getMaxScaleOnAxis();
    let changed = g.index !== stream;
    for (let k = 0; k < sites.length; k++) {
      const { x, y, z, height } = sites[k];
      // Include the full transparent margins, embedded root and wind.
      bounds.center.set(x, y + height * .5, z).applyMatrix4(mesh.matrixWorld);
      bounds.radius = (height + .18) * scale;
      const flags = +camera.intersectsSphere(bounds) +
        (light?.intersectsSphere(bounds) ? 2 : 0);
      if (flags !== selected[k]) changed = true;
      selected[k] = flags;
    }
    if (!changed) return;
    total = 0;
    collect(1);
    eye = total;
    collect(2);
    if (g.index !== stream) g.setIndex(stream);
    stream.clearUpdateRanges();
    if (total) {
      stream.addUpdateRange(0, total);
      stream.needsUpdate = true;
    }
    colour();
  };
}
