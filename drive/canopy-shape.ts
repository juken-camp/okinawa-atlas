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

// Horizontal sections of the two CC0 island trees. Offsets in thousandths
// of the crown height relative to the root, fitted through branch sections.
// The large open fork is true to the forms of island_tree_01 and 02. Fit
// the outer boughs inside the same clearance cylinder as the simpler LOD.
const habits = [
  {
    trunk: [-36, -56, 205, -96, 226],
    // elbow x,z, tip x,z, start along leader, end height, base radius (%)
    limbs: [
      [40, -247, 161, -313, 0, 672, 92],
      [-113, -99, -241, -197, 87, 558, 47],
      [22, 94, 256, 70, 212, 625, 54],
      [23, 27, 48, 250, 347, 712, 32],
      [-48, -98, -129, -171, 66, 525, 36],
    ],
  },
  {
    trunk: [-10, 94, 205, -238, 395],
    limbs: [
      [83, 200, 139, 413, 0, 653, 86],
      [60, -41, -149, -59, -236, 574, 40],
      [75, 96, 160, 58, 84, 544, 45],
      [-16, 269, -17, 401, 303, 696, 36],
      [-201, 151, -317, 98, 205, 614, 45],
    ],
  },
];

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

  // Warm highlights on the sunlit bark may exceed one. Preserve the
  // highlight when quantising to a byte, including the pale root flare.
  const channel = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  function vertex(
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    r: number, g: number, b: number,
    u: number, v: number, flex: number,
  ) {
    const scale = 127 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    positions.push(x, y, z);
    normals.push(Math.round(nx * scale), Math.round(ny * scale), Math.round(nz * scale));
    colours.push(channel(r), channel(g), channel(b));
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
    let grain = 0, lastX = 0, lastY = 0, lastZ = 0, lastRadius = 0;
    function ring(
      cx: number, cy: number, cz: number, radius: number,
      n: number, row: number, tone: number,
      nextX = cx, nextY = cy, nextZ = cz,
    ) {
      const first = sway.length;
      if (!row) grain += 2.1;
      // Sweep each ring across the tangent, including at the elbow.
      // Horizontal rings alone collapse into strips on a low, wide limb.
      const ux = nextX - (row ? lastX : cx);
      const uy = nextY - (row ? lastY : cy);
      const uz = nextZ - (row ? lastZ : cz);
      const length = Math.sqrt(ux*ux + uy*uy + uz*uz);
      const tx = length ? ux/length : 0;
      const ty = length ? uy/length : 1;
      const tz = length ? uz/length : 0;
      const taper = row ? Math.min(.46, (lastRadius - radius) /
        Math.max(.025, Math.hypot(cx - lastX, cy - lastY, cz - lastZ))) : .14;
      lastX = cx;
      lastY = cy;
      lastZ = cz;
      lastRadius = radius;
      // Fold the hexagonal foot into three staggered buttresses. Its
      // centre and the three shared tips stay fixed on the smaller mesh.
      const fluting = !row && n === 6 && cy < y ? .31 + .11 * wood : 0;
      for (let j = 0; j < n; j++) {
        const a = yaw + j * Math.PI * 2 / n;
        const dx = Math.cos(a), dz = Math.sin(a);
        const face = Math.cos(a + grain);
        const recess = (j & 1) * fluting;
        const shade = tone * (1.06 + .08 * face + .054 * wood) * (1 - .54 * recess);
        // Shortest rotation from local up to the stem. The foot at
        // ground level stays horizontal to keep the whole flare buried.
        const up = -(dx * tx + dz * tz);
        const rx = dx + tx * up / (1 + ty);
        const rz = dz + tz * up / (1 + ty);
        const width = row && n > 3 ? 1 + .077 * Math.sin((n === 4 ? 2 : 3) * a + grain) : 1 - recess;
        vertex(
          cx + width * radius * rx, cy + width * radius * up, cz + width * radius * rz,
          rx + tx*taper, up + ty*(taper + .55 * fluting - .64 * recess), rz + tz*taper,
          .95 * shade, shade * (.987 + .07 * wood), shade * (.98 + .1 * wood),
          .833 + .082 * face + .084 * (wood - .5),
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
        const a = angle + k * (fine ? 2.035 + .092 * (age + .5) : 1.49);
        const dx = Math.cos(a), dz = Math.sin(a);
        const wobble = ((variation >>> (k * 4)) & 15) / 15 - .5;
        const slope = k === 0 ? .24 + .09 * wobble
          : k === 1 ? .595 + .26 * wobble : .846 + .22 * wobble;
        const tilt = Math.sin(slope), up = Math.cos(slope);
        const id = (variation >>> k) & 1;
        const flip = (variation >>> (k + 5)) & 1 ? -1 : 1;
        // Bend both sloping sprays to keep their outer silhouettes from
        // collapsing edge-on. Twist the upright one at the same budget.
        const bowed = fine && k !== 0;
        for (let j = 0; j < (bowed ? 5 : 4); j++) {
          const u = j === 4 ? 0 : j === 1 || j === 2 ? 1 : -1;
          const v = j === 4 ? 0 : j >= 2 ? 1 : -1;
          const bow = j === 4 ? .29 + .18 * wobble :
            bowed ? -.082 + .091 * u * v : .088 * u * v;
          const reach = bow * up - v * tilt;
          const shape = k === 2 ? .96 - .072 * wobble : 1;
          const px = (dx * reach - dz * u) * shape;
          const pz = (dz * reach + dx * u) * shape;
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
        surface(bowed);
      }
    }

    const sides = fine ? 6 : 3;
    const habit = habits[(seed >>> 21) % 3 === 1 ? 1 : 0];
    const [kx, kz, kh, tx, tz] = habit.trunk;
    const stem = Math.min(.32, h * (.023 + spread * .012));
    // Same anchors at both distances. The endpoints follow the source
    // branches with a little variation in slope, crown spread and chirality.
    const scale = (.76 + .18 * spread) * h * .001;
    const xx = Math.cos(yaw) * scale, xz = Math.sin(yaw) * scale;
    const side = seed & 128 ? 1 : -1;
    const fork = y + h * (.001 * kh + .00094 * ((seed >>> 10) % 152));
    const fx = x + kx * xx - kz * xz * side;
    const fz = z + kx * xz + kz * xx * side;
    const lean = (.25 + .16 * warmth) * (habit === habits[1] ? 1 : 1.75);
    const ax = x + (tx * xx - tz * xz * side) * lean;
    const az = z + (tx * xz + tz * xx * side) * lean;
    const tip = .235 - .034 * spread;
    const top = y + h * (1 - tip);
    const arc = .44 + (wood - .5) * .28;
    const mx = fx + arc * (ax - fx) + side * (az - fz) * .079;
    const mz = fz + arc * (az - fz) - side * (ax - fx) * .079;
    const my = fork + .41 * (top - fork);
    ring(x, y - .14, z, 1.6 * stem, sides, 0, .52);
    if (fine) ring(x + .29 * (fx - x), y + .061 * h, z + .29 * (fz - z), 1.04 * stem, sides, 1, .91, fx, fork, fz);
    ring(fx, fork, fz, stem * .85, sides, fine ? 2 : 1, .82,
      fine ? mx : ax, fine ? my : top, fine ? mz : az);
    if (fine) ring(mx, my, mz, stem * .55, sides, 3, .84, ax, top, az);
    ring(ax, top, az, stem * .15, sides, fine ? 4 : 2, .58);
    foliage(ax, top, az, (.31 + spread * .055) * h, tip * h, yaw, seed);

    const count = 4 + (seed & 1);
    for (let j = 0; j < count; j++) {
      const bits = Math.imul(seed ^ (j + 1) * 979, 2654435761) >>> 0;
      const [elbowU, elbowV, endU, endV, origin, elevation, power] = habit.limbs[j];
      const turn = .00032 * ((bits & 1023) - 512);
      const k = (.97 + .00032 * ((bits >>> 8) & 511));
      const wide = Math.min(k, .319 * h / (Math.hypot(endU, endV) * scale));
      const u = (endU - turn * endV) * wide;
      const v = (endV + turn * endU) * wide * side;
      const dx = u * xx - v * xz, dz = u * xz + v * xx;
      const half = h * (.169 + ((bits >>> 20) % 60) * .0011);
      const floor = Math.min(.53 * h, Math.max(2.14, .29 * h));
      const level = y + Math.max(floor + half, h * (elevation * .001 + ((bits >>> 24) % 113) * .001 - .063));
      const n = fine ? 4 : 3;
      const t = Math.min((origin + ((bits >>> 11) & 63)) * .001, (level - .13 * h - fork) / (top - fork));
      const by = fork + (top - fork) * t;
      const base = (by - y) / (fork - y);
      const adjust = fine ? Math.max(0, Math.min(t / .41, (1 - t) / .59)) : 0;
      const bx = t < 0 ? x + (fx - x) * base : fx + (ax - fx) * t + adjust * (mx - fx - .41 * (ax - fx));
      const bz = t < 0 ? z + (fz - z) * base : fz + (az - fz) * t + adjust * (mz - fz - .41 * (az - fz));
      const girth = stem * (.0092 * power + .00084 * ((bits >>> 4) & 63));
      if (fine) {
        const rise = .314 + (bits % 73) * .0031;
        const bow = .44 + ((bits >>> 18) & 127) * .0024;
        const ex = x + (elbowU * xx - elbowV * xz * side) * wide;
        const ez = z + (elbowU * xz + elbowV * xx * side) * wide;
        const cx = ex * bow + (bx + rise * (x + dx - bx)) * (1 - bow);
        const cy = by + (level - by) * rise;
        const cz = ez * bow + (bz + rise * (z + dz - bz)) * (1 - bow);
        ring(bx, by, bz, girth, n, 0, .81, cx, cy, cz);
        ring(cx, cy, cz, girth * .648, n, 1, .89, x + dx, level, z + dz);
      } else ring(bx, by, bz, girth, n, 0, .81, x + dx, level, z + dz);
      ring(x + dx, level, z + dz, stem * .094, n, fine ? 2 : 1, .42);
      const radius = h * (.202 + ((bits >>> 14) % 56) * .00126);
      foliage(x + dx, level, z + dz, radius, half, Math.atan2(dz,dx), bits);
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
  material.customProgramCacheKey = () => "grove-grain-fringe";
  material.onBeforeCompile = (s) => {
    leafResponse(s);
    // Give the bark its own scale. Reflect the scan within its padded
    // tile, with a single lookup and no dependence on view direction.
    s.fragmentShader = s.fragmentShader.replace("#include <map_fragment>", `
      vec2 groveUV = vMapUv;
      if (groveUV.x>.67 && groveUV.y<.5) {
        groveUV.y=.045+.41*abs(2.*fract(groveUV.y*5.46)-1.);
      }
      diffuseColor *= texture2D(map,groveUV);
      // The leaf atlas is 3x2. As a spray turns almost edge-on, its
      // projected texels collapse into a dark, straight line. Measure
      // the aspect of the UV footprint (2 * determinant / trace) and
      // thin that spray only. The other two planes still carry the
      // volume, even under the crown. No extra atlas lookup or blend.
      vec2 du = dFdx(vMapUv)*vec2(3.,2.);
      vec2 dv = dFdy(vMapUv)*vec2(3.,2.);
      float solid = 2.*abs(du.x*dv.y-du.y*dv.x)/max(dot(du,du)+dot(dv,dv),1e-12);
      if (vMapUv.y<.5 && vMapUv.x<.6666667)
        diffuseColor.a*=smoothstep(.235,.59,solid);
    `);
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
