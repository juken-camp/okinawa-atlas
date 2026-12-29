import { overpasses } from "./roads/overpasses.ts";
import { roadRelief } from "./roads/land-depth.ts";
import { focusTerrain } from "./roads/visibility.ts";
import { buildingWalls } from "./roads/facades.ts";
import { earthworkFor } from "./roads/earthwork-field.ts";
import { fitGrades } from "./roads/grades.ts";
import { tunnels } from "./roads/tunnels.ts";
import { roadDetails } from "./roads/details.ts";
import { roadSurvey } from "./road-areas.ts";
import { paintShader } from "./roads/paint.ts";
import { buildBranches } from "./roads/branches.ts";
import { network } from "./roads/network.ts";
import { protectShore } from "./roads/foreshore.ts";
import { groundPlan } from "./roads/ground.ts";
import { walkPlan } from "./roads/walk-plan.ts";
import { roadPages } from "./roads/pages.ts";
import { describe } from "./roads/stations.ts";
import { streetImage } from "./drive-assets";
import { wet } from "./light";
import * as T from "three";

import { groundContact } from "./daylight";
type Path = (t: number) => T.Vector3;
const key = (x: number, z: number) => Math.floor(x) + ":" + Math.floor(z);
export function junctions(
  scene: T.Scene,
  height: (x: number, z: number) => number,
  redraw: () => void,
  observe?: (job: Promise<void>) => void,
) {
  const refresh = () => {
    if (!disposed) {
      dirty = true;
      redraw();
    }
  };
  const plan = walkPlan(refresh),
    ground = groundPlan(refresh, height);
  const pages = roadPages(refresh, observe, earthworkFor(height)?.profiles),
    survey = roadSurvey(refresh);
  let dirty = true,
    disposed = false,
    last = "",
    station = -Infinity,
    geometry: T.BufferGeometry | undefined,
    path: Path | undefined,
    utilities: number[][][] | undefined;
  function buildingsChanged({ child }: { child: T.Object3D }) {
    if (buildingWalls(child)) refresh();
  }
  scene.addEventListener("childadded", buildingsChanged);
  scene.addEventListener("childremoved", buildingsChanged);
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
    depthWrite: true,
    polygonOffset: true,
    // A slope offset of one pixel pushed the asphalt behind its own
    // slab in oblique views. Keep a single depth unit on coplanar
    // fragments. The active ribbon is drawn later at renderOrder 10.
    polygonOffsetFactor: 0,
    polygonOffsetUnits: 1,
    side: T.DoubleSide,
    forceSinglePass: true,
  });
  sideRoad.onBeforeCompile = (s) => {
    s.uniforms.wet = wet;
    s.vertexShader =
      "attribute vec4 carriage,markings,crossPaint;flat varying vec4 paintBits,stripes;varying vec4 strip;varying vec2 worldPt;\n" +
      s.vertexShader.replace(
        "#include <uv_vertex>",
        "#include <uv_vertex>\nvMapUv=position.xz*(69./6.35);vNormalMapUv=vMapUv;strip=carriage;paintBits=markings;stripes=crossPaint;worldPt=position.xz;",
      );
    s.fragmentShader =
      paintShader +
      "uniform float wet;flat varying vec4 paintBits,stripes;varying vec4 strip;varying vec2 worldPt;\n" +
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
        float n=paintBits.x>.5?paintBits.x:abs(paintBits.y)>7.?1.:2.;
        float space=2.*halfRoad/n;
        float centreDist=abs(mod(strip.x+halfRoad,space)-.5*space);
        float wheels=abs(centreDist-.7);
        base*=.85+.15*smoothstep(.04,.51,wheels);
        vec2 pixel=clamp(fwidth(strip.xy),vec2(.002),vec2(6.));
        float paint=lines(strip.x,strip.y,halfRoad,paintBits.x,paintBits.y,paintBits.w,.34,pixel);
        vec3 enamel=vec3(.78,.76,.69);
        float code=floor(paintBits.z*.5);
        vec3 zebraUV=crossingUV(stripes,worldPt);
        vec2 zebraPixel=clamp(fwidth(zebraUV.xy),vec2(.002),vec2(6.));
        if(code>=2.)paint*=smoothstep(1.7,2.46,abs(zebraUV.y));
        if(mod(paintBits.z,2.)>.5)base=mix(base,vec3(.37,.295,.215)*grit,.61);
        else base=mix(base,enamel,grit*paint*gap);
        float joints=abs(fract(strip.y*.94)-.5);
        float occlusion=.46+.54*smoothstep(.0,.22,edge);
        vec3 drain=vec3(.27,.27,.26)*occlusion*grit*(.66+.34*smoothstep(0.,.02+aa,joints));
        base=mix(base,drain,gap*(1.-smoothstep(.162,.18+aa,edge)));
        if(code>=2.)base=mix(base,enamel,grit*crossBars(zebraUV,zebraPixel));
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
  const details = roadDetails(scene, height, redraw);
  const lining = tunnels(scene, redraw);
  const relief = roadRelief(scene);
  const mouths = new Set<number>(),
    controls = new Map<number, number>();
  function update(at: Path, length: number, t: number, geo: T.BufferGeometry) {
    if (disposed || !(length > 0)) return false;
    relief.use(geo.userData.deck);
    plan.update(geo, length);
    ground.update(geo, length);
    lining.show();
    const p = at(t),
      center = key(p.x, p.z),
      areas = survey(p.x * 69, p.z * 69);
    focusTerrain(geo.userData.deck, p);
    // Going around a loop or seeking may return to the same map cell
    // hundreds of metres further along the route. Keep the draw range
    // (−410/+560) inside the written attribute window (−482/+632).
    if (
      !dirty &&
      center === last &&
      path === at &&
      geo === geometry &&
      geo.userData.utilities === utilities &&
      Math.abs(station - t * length) < 65
    )
      return false;
    geometry = geo;
    utilities = geo.userData.utilities;
    station = t * length;
    dirty = false;
    last = center;
    path = at;
    mouths.clear();
    controls.clear();
    const { near, withinReach, foot, rails, spans, bores, sides } =
      pages.around(p.x, p.z, !!geo.userData.walk);
    pages.prime(geo, length);
    const waiting = geo.userData.reliefStatus === "loading";
    const graph = network(withinReach);
    if (!waiting) fitGrades(geo, length, spans, bores, height, graph);
    const walls = scene.children
      .map(buildingWalls)
      .filter((p) => p !== undefined);
    protectShore(geo.userData.deck, graph, walls, utilities);
    const samples = describe(
      graph,
      geo,
      at,
      length,
      t,
      mouths,
      controls,
      height,
      foot.size ? network(foot) : undefined,
      areas,
      sides,
      walls,
    );
    surface.userData.walkWalls = geo.userData.poleWalls;
    geo.userData.guardRails = rails;
    const levels = waiting
      ? undefined
      : overpasses(graph, samples, geo, height);
    lining.update(geo, at, length, station);
    levels?.shade();
    const cuts: number[][] = [];
    const mesh = buildBranches(
      near,
      graph,
      samples,
      geo,
      height,
      levels,
      cuts,
      walls,
    );
    details.update(
      samples,
      geo,
      p.x,
      p.z,
      length,
      station,
      at,
      levels,
      walls,
      cuts,
      near,
      mesh,
    );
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
      scene.removeEventListener("childadded", buildingsChanged);
      scene.removeEventListener("childremoved", buildingsChanged);
      geometry = undefined;
      utilities = undefined;
      path = undefined;
      plan.dispose();
      ground.dispose();
      pages.dispose();
      details.dispose();
      lining.dispose();
      relief.dispose();
      surface.removeFromParent();
      surface.geometry.dispose();
      surface.material.dispose();
    },
  };
}
