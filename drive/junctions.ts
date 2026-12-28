import { buildBranches } from "./roads/branches.ts";
import { network, type Segment } from "./roads/network.ts";
import { describe } from "./roads/stations.ts";
import { preparing, streetImage } from "./drive-assets";
import { wet } from "./light";
import * as T from "three";
import index from "../map-index.json";
import { groundContact } from "./daylight";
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
    station = -Infinity,
    geometry: T.BufferGeometry | undefined,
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
        const row: Segment = [k, x, z, X, Z, flags];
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
    if (disposed || !(length > 0)) return false;
    const p = at(t),
      center = key(p.x, p.z);
    // Going around a loop or seeking may return to the same map cell
    // hundreds of metres further along the route. Keep the draw range
    // (−410/+560) inside the written attribute window (−482/+632).
    if (
      !dirty &&
      center === last &&
      path === at &&
      geo === geometry &&
      Math.abs(station - t * length) < 65
    )
      return false;
    geometry = geo;
    station = t * length;
    dirty = false;
    last = center;
    path = at;
    mouths.clear();
    controls.clear();
    const near = new Set<Segment>(),
      withinReach = new Set<Segment>();
    for (
      let u = Math.floor((p.x - 12) / 128);
      u <= Math.floor((p.x + 12) / 128);
      u++
    )
      for (
        let v = Math.floor((p.z - 12) / 128);
        v <= Math.floor((p.z + 12) / 128);
        v++
      )
        if (
          index.includes(3504 + u + "-" + (1736 + v)) &&
          !tiles.has(3504 + u + "-" + (1736 + v))
        )
          void preparing(load(u, v));
    for (const cells of tiles.values())
      for (let i = -11; i <= 11; i++)
        for (let j = -11; j <= 11; j++)
          for (const row of cells.get(key(p.x + i, p.z + j)) || []) {
            if (Math.abs(i) <= 5 && Math.abs(j) <= 5) near.add(row);
            withinReach.add(row);
          }
    const graph = network(withinReach);
    const samples = describe(graph, geo, at, length, t, mouths, controls);
    const mesh = buildBranches(near, graph, samples, geo, height);
    surface.geometry.dispose();
    surface.geometry = mesh;
    return true;
  }
  return {
    update,
    controls,
    mouths,
    dispose() {
      if (disposed) return;
      disposed = true;
      geometry = undefined;
      path = undefined;
      tiles.clear();
      surface.removeFromParent();
      surface.geometry.dispose();
      surface.material.dispose();
    },
  };
}
