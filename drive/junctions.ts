import {
  crossWidth,
  laneCount,
  laneOffset,
  ONE_WAY,
  UNPAVED,
  NO_WALK,
  SIDEWALK,
} from "./street-profile";
import { crossingDistance } from "./crossings";
import { preparing, streetImage } from "./drive-assets";
import { wet } from "./light";
import * as T from "three";
import index from "../map-index.json";
import { groundContact } from "./daylight";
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
  // Same asphalt, sun and indirect occlusion on the perpendicular streets.
  const asphalt = streetImage(
    "kokusai/asphalt_02Diffuse.webp",
    "#75797b",
    redraw,
  );
  asphalt.wrapS = asphalt.wrapT = T.RepeatWrapping;
  const sideRoad = new T.MeshStandardMaterial({
    map: asphalt,
    normalMap: streetImage(
      "kokusai/asphalt_02nor_gl.webp",
      "#8080ff",
      redraw,
      false,
    ),
    normalScale: new T.Vector2(0.52, 0.52),
    roughness: 0.89,
    flatShading: true,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
  });
  sideRoad.onBeforeCompile = (s) => {
    s.uniforms.wet = wet;
    s.vertexShader =
      "attribute vec4 carriage;attribute vec3 markings;varying vec3 paintBits;varying vec4 strip;\n" +
      s.vertexShader.replace(
        "#include <uv_vertex>",
        "#include <uv_vertex>\nvMapUv=position.xz*(69./6.35);vNormalMapUv=vMapUv;strip=carriage;paintBits=markings;",
      );
    s.fragmentShader =
      "uniform float wet;varying vec3 paintBits;varying vec4 strip;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
        vec3 aggregate=texture2D(map,vMapUv.yx*1.67).rgb;
        float across=abs(strip.x), halfRoad=strip.z, edge=halfRoad-across;
        float aa=clamp(fwidth(strip.x),.005,.20);
        float gap=smoothstep(.14,1.25,strip.w);
        float grit=clamp(.47+aggregate.r*2.8,.47,.99);
        vec3 base=mix(diffuseColor.rgb,aggregate,.33)*vec3(.90,.97,1.04);
        float n=paintBits.x;
        float space=2.*halfRoad/n;
        float centreDist=abs(mod(strip.x+halfRoad,space)-.5*space);
        float wheels=abs(centreDist-.7);
        base*=.85+.15*smoothstep(.04,.51,wheels);
        // Keep the mapped intersections open. Empty service alleys retain
        // worn gutters but do not receive through-road lane markings.
        float outer=1.-smoothstep(.052,.063+aa,abs(edge-.35));
        float middle=1.-smoothstep(.046,.065+aa,abs(centreDist-.5*space));
        float dash=1.-smoothstep(1.92,2.02+min(.55,fwidth(strip.y)),abs(mod(strip.y+2.,8.)-4.));
        bool centre=paintBits.y<.5 && mod(n,2.)<.5 && across<space*.46;
        bool amber=centre && halfRoad>=3.7;
        float paint=halfRoad>=2.5||(paintBits.y>.5&&halfRoad>1.97)?outer:0.;
        if(n>1.5&&edge>.5&&halfRoad>2.2) paint=max(paint,middle*(amber?1.:dash));
        vec3 enamel=amber?vec3(.86,.39,.055):vec3(.75,.745,.69);
        if(paintBits.z>.5)base=mix(base,vec3(.37,.295,.215)*grit,.61);
        else base=mix(base,enamel,grit*paint*gap);
        float joints=abs(fract(strip.y*.94)-.5);
        float occlusion=.46+.54*smoothstep(.0,.22,edge);
        vec3 drain=vec3(.27,.27,.26)*occlusion*grit*(.66+.34*smoothstep(0.,.02+aa,joints));
        base=mix(base,drain,gap*(1.-smoothstep(.162,.18+aa,edge)));
        diffuseColor.rgb=base*(1.-.38*wet);`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor=mix(.89,.35,wet);",
        );
    groundContact(s);
  };
  const surface = new T.Mesh(new T.BufferGeometry(), sideRoad);
  surface.receiveShadow = true;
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
      for (const [k, a, b, c = a, d = b, flags = 0] of rows) {
        const x = u * 128 + a / 128,
          z = v * 128 + b / 128,
          X = u * 128 + c / 128,
          Z = v * 128 + d / 128;
        const row = [k, x, z, X, Z, flags];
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
      // Keep an empty tile after failure instead of retrying every frame.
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
        if (
          index.includes(3504 + u + "-" + (1736 + v)) &&
          !tiles.has(3504 + u + "-" + (1736 + v))
        )
          void preparing(load(u, v)).then(redraw);
    for (const cells of tiles.values())
      for (let i = -5; i <= 5; i++)
        for (let j = -5; j <= 5; j++)
          for (const row of cells.get(key(p.x + i, p.z + j)) || [])
            near.add(row);
    // A DEM can include the riverbank underneath a bridge or the hillside
    // over a tunnel. Ease lateral roads into the same deck as the camera.
    const spine = new Map<string, T.Vector3[]>();
    for (
      let m = Math.max(0, Math.floor(length * t) - 525);
      m <= Math.min(length, length * t + 525);
      m += 2
    ) {
      const a = at(m / length);
      a.y = geo.userData.deck(m / length);
      const id = key(a.x, a.z);
      if (!spine.has(id)) spine.set(id, []);
      spine.get(id)!.push(a);
    }
    function junctionHeight(x: number, z: number) {
      const ground = height(x, z);
      let best = 0.42 ** 2,
        deck = ground;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const point of spine.get(key(x + i, z + j)) || []) {
            const sq = (point.x - x) ** 2 + (point.z - z) ** 2;
            if (sq < best) {
              best = sq;
              deck = point.y;
            }
          }
      return T.MathUtils.lerp(
        deck - 0.001,
        ground + 0.0005,
        T.MathUtils.smoothstep(Math.sqrt(best), 0.1, 0.42),
      );
    }
    const grid = new Map<string, Segment[]>();
    // Topology, not segment length, determines when markings must stop.
    const nodes = new Map<string, number[]>();
    const node = (a: number, b: number) =>
      Math.round(a * 128) + ":" + Math.round(b * 128);
    for (const [k, x, z, X, Z, bits] of near) {
      if (k <= 0 || k > 10) continue;
      for (const id of [node(x, z), node(X, Z)]) {
        const widths = nodes.get(id) ?? [];
        widths.push(crossWidth(k, bits));
        nodes.set(id, widths);
      }
    }
    const opening = (x: number, z: number) => {
      const widths = nodes.get(node(x, z))!;
      return widths.length > 2 ? Math.max(...widths) * 0.5 + 0.27 : -0.95;
    };
    const strips: number[] = [],
      markings: number[] = [];
    for (const row of near) {
      const [k, x, z, X, Z, bits] = row,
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
      const width = crossWidth(k, bits),
        oneWay = Number(!!(bits & ONE_WAY)),
        unpaved = Number(!!(bits & UNPAVED)),
        lanes = Math.min(4, laneCount(bits) || (oneWay && width < 5 ? 1 : 2));
      const w = width / 138,
        ax = (dz / len) * w,
        az = (-dx / len) * w;
      const count = Math.ceil(len * 9);
      const point = (s: number) => {
        const a = x + dx * s,
          b = z + dz * s;
        return [a, junctionHeight(a, b), b];
      };
      const lead = opening(x, z),
        tail = opening(X, Z);
      // A bend made of short fragments may start inside another branch.
      // Also cut back at the route itself regardless of the OSM node split.
      function setback(a: number, b: number) {
        let clearance = 2;
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++)
            for (const p of spine.get(key(a + i, b + j)) ?? [])
              clearance = Math.min(
                clearance,
                Math.hypot(a - p.x, b - p.z) * 69 - 5.55,
              );
        return clearance;
      }
      const startGap = setback(x, z),
        endGap = setback(X, Z);
      const phase = (((x * dx + z * dz) * 69) / len) % 8;
      let prevPoint = point(-0.006 / len);
      for (let n = 1; n <= count; n++) {
        const cur = point(n / count + (n === count ? 0.006 / len : 0));
        const [a, h, b] = prevPoint,
          [c, H, d] = cur;
        const stripe = (side: number, m: number) => {
          markings.push(lanes, oneWay, unpaved);
          strips.push(
            side * width * 0.5,
            phase + m,
            width * 0.5,
            Math.min(
              m - lead,
              len * 69 - m - tail,
              m + startGap,
              len * 69 - m + endGap,
              2,
            ),
          );
        };
        const start = ((n - 1) * len * 69) / count,
          end = (n * len * 69) / count;
        stripe(-1, start);
        stripe(1, start);
        stripe(1, end);
        stripe(1, end);
        stripe(-1, end);
        stripe(-1, start);
        positions.push(
          a - ax,
          h,
          b - az,
          a + ax,
          h,
          b + az,
          c + ax,
          H,
          d + az,
          c + ax,
          H,
          d + az,
          c - ax,
          H,
          d - az,
          a - ax,
          h,
          b - az,
        );
        prevPoint = cur;
      }
    }
    surface.geometry.dispose();
    surface.geometry = new T.BufferGeometry();
    surface.geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute(positions, 3),
    );
    surface.geometry.setAttribute(
      "carriage",
      new T.Float32BufferAttribute(strips, 4),
    );
    surface.geometry.setAttribute(
      "markings",
      new T.Float32BufferAttribute(markings, 3),
    );
    geo.userData.nearLane = (x: number, z: number, radius: number) => {
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const [k, u, v, U, V, bits] of grid.get(
            key(x * 5 + i, z * 5 + j),
          ) ?? []) {
            if (k <= 0 || k > 10) continue;
            const dx = U - u,
              dz = V - v;
            const t = T.MathUtils.clamp(
              ((x - u) * dx + (z - v) * dz) / (dx * dx + dz * dz || 1),
              0,
              1,
            );
            if (
              Math.hypot(x - u - t * dx, z - v - t * dz) * 69 <
              crossWidth(k, bits) / 2 + radius
            )
              return true;
          }
      return false;
    };
    const attr = geo.getAttribute("junction"),
      count = attr.count / 2 - 1;
    const widths = geo.getAttribute("roadWidth");
    const info = geo.getAttribute("streetInfo");
    const tags: Uint16Array = geo.userData.tags;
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
      let flags = 0,
        match = geo.userData.fallback,
        nearest = 0.021;
      let left = 0,
        right = 0;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const [k, x, z, X, Z, profile] of grid.get(
            key(pos.x * 5 + i, pos.z * 5 + j),
          ) || []) {
            const dx = X - x,
              dz = Z - z;
            if (k < 0) {
              if (Math.hypot(pos.x - x, pos.z - z) < 0.052) {
                const along = ((x - pos.x) * dir.x + (z - pos.z) * dir.z) * 69;
                const m = Math.round((meter + along) / 2);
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
                flags = profile;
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
              if (
                Math.hypot(a - q * dx, b - q * dz) <
                crossWidth(k, profile) / 138 + 0.019
              ) {
                if (side > 0) left = 1;
                else right = 1;
                for (let h = -1; h <= 1; h++)
                  mouths.add((Math.round(meter / 2) + h) * 3 + side);
              }
            }
          }
      geo.userData.under[n] = match > 10 ? 1 : 0;
      match = crossWidth(match % 10, flags);
      tags[n] = flags;
      for (let k = 2 * n; k <= 2 * n + 1; k++)
        info.setXYZW(
          k,
          laneCount(flags),
          Number(!!(flags & ONE_WAY)),
          flags & NO_WALK ? 1 : flags & SIDEWALK ? -1 : 0,
          Number(!!(flags & UNPAVED)),
        );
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
    const cross = geo.getAttribute("crossingM");
    for (let n = first; n <= end; n++) {
      const m = (n / count) * length;
      const diff = crossingDistance(m, controls);
      cross.setX(n * 2, diff);
      cross.setX(n * 2 + 1, diff);
      const width = widths.getX(n * 2);
      let offset = 0;
      if (!geo.userData.walk) {
        // Limit a sudden lateral jump at the end of a divided carriageway.
        let weight = 0;
        for (let k = -4; k <= 4; k++) {
          const j = T.MathUtils.clamp(n + k, first, end);
          const w = 5 - Math.abs(k);
          offset += w * laneOffset(widths.getX(2 * j), tags[j]);
          weight += w;
        }
        offset = Math.min(offset / weight, Math.max(0, width * 0.5 - 0.85));
      }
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
      offset = Math.min(offset, geo.userData.traceLimits[n]);
      offsets.setX(2 * n, offset);
      offsets.setX(2 * n + 1, offset);
    }
    info.needsUpdate = true;
    cross.needsUpdate = true;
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
