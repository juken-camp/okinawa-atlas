import {
  asphalt as grainFinish,
  asphaltResponse,
  asphaltVertex,
  asphaltFrame,
  asphaltReflection,
  wheelWear,
  occlusion,
} from "./roads/asphalt.ts";
import { reflections } from "./skyline";
import { overpasses } from "./roads/overpasses.ts";
import { roadRelief } from "./roads/land-depth.ts";
import { groundWindow } from "./roads/ground-window.ts";
import { focusTerrain } from "./roads/visibility.ts";
import { lampWalls } from "./roads/lamp-walls.ts";
import { buildingWalls } from "./roads/facades.ts";
import { earthworkFor } from "./roads/earthwork-field.ts";
import { fitGrades } from "./roads/grades.ts";
import { tunnels } from "./roads/tunnels.ts";
import { roadDetails } from "./roads/details.ts";
import { roadSurvey } from "./road-areas.ts";
import { concrete, concreteSamplers } from "./roads/concrete.ts";
import { soilTextures } from "./materials";
import { crossingVertex, paintShader } from "./roads/paint.ts";
import { buildBranches } from "./roads/branches.ts";
import { network, type Link } from "./roads/network.ts";
import { shoreBanks } from "./roads/shore-fill.ts";
import { protectShore, shoreDistance } from "./roads/foreshore.ts";
import { groundPlan } from "./roads/ground.ts";
import { walkPlan } from "./roads/walk-plan.ts";
import { roadPages } from "./roads/pages.ts";
import { passFor } from "./roads/bores.ts";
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
  const pages = roadPages(
      refresh,
      observe,
      earthworkFor(height)?.profiles,
      passFor(height)?.profiles,
    ),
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
  const pores = streetImage(
    "kokusai/asphalt_02arm.webp",
    "#ffe300",
    redraw,
    false,
  );
  pores.wrapS = pores.wrapT = T.RepeatWrapping;
  const sideRoad = new T.MeshStandardMaterial({
    roughnessMap: pores,
    aoMap: pores,
    map: asphalt,
    normalMap: streetImage(
      "kokusai/asphalt_02nor_gl.webp",
      "#8080ff",
      redraw,
      false,
    ),
    normalScale: new T.Vector2(0.56, 0.56),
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
  sideRoad.normalMap!.wrapS = sideRoad.normalMap!.wrapT = T.RepeatWrapping;
  const frame = asphaltFrame(sideRoad);
  sideRoad.onBeforeCompile = (s) => {
    reflections(s, redraw);
    Object.assign(s.uniforms, soilTextures(redraw));
    s.uniforms.wet = wet;
    frame(s);
    s.vertexShader =
      "attribute vec4 carriage,markings,crossPaint;flat varying vec4 paintBits,stripes;varying vec4 strip;varying vec2 worldPt;\n" +
      s.vertexShader
        // Flat-shaded branches have no vertex normals. Give only the
        // shadow receiver a finite up direction for Three's normal bias.
        .replace(
          "#include <shadowmap_vertex>",
          `#ifdef USE_SHADOWMAP
          transformedNormal=normalMatrix*vec3(0.,1.,0.);
          #endif
          #include <shadowmap_vertex>`,
        )
        .replace(
          "#include <uv_vertex>",
          `#include <uv_vertex>
          ${asphaltVertex}
          ${crossingVertex}
          strip=carriage;paintBits=markings;worldPt=paintXZ;`,
        );
    s.fragmentShader =
      paintShader +
      concreteSamplers(s.uniforms) +
      "uniform float wet;flat varying vec4 paintBits,stripes;varying vec4 strip;varying vec2 worldPt;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `${grainFinish}
        float across=abs(strip.x), edge=strip.z, margin=edge-across;
        float aa=clamp(fwidth(strip.x),.005,.20);
        float gap=smoothstep(.14,1.25,strip.w);
        float n=paintBits.x>.5?min(paintBits.x,4.):(abs(paintBits.y)>7.&&edge<2.5?1.:2.);
        float lateral=strip.x;
        vec2 pixel=clamp(fwidth(strip.xy),vec2(.002),vec2(6.));
        float lanes=paintBits.x, stripeM=strip.y;
        bool onDeck=paintBits.w>=8.;
        bool castRoad=mod(paintBits.w,8.)>=4.&&mod(paintBits.z,2.)<.5;
        ${concrete}
        ${wheelWear}
        float grit=scuff;
        vec3 base=road;
        float halfRoad=edge;
        float paint=lines(strip.x,strip.y,halfRoad,paintBits.x,paintBits.y,mod(paintBits.w,4.),.34,pixel);
        // Match the active ribbon, including narrower bridge decks.
        if(onDeck&&lanes==2.&&mod(paintBits.w,4.)!=1.)
          paint=max(ink(margin,.075,pixel.x),ink(strip.x,.065,pixel.x)*dash(strip.y,pixel.y));
        vec3 enamel=vec3(.78,.76,.69);
        float code=floor(paintBits.z*.5);
        vec3 zebraUV=crossingUV(stripes,worldPt);
        vec2 zebraPixel=clamp(fwidth(zebraUV.xy),vec2(.002),vec2(6.));
        if(code>=2.)paint*=smoothstep(1.7,2.46,abs(zebraUV.y));
        if(mod(paintBits.z,2.)>.5)base=mix(base,vec3(.37,.295,.215)*grit,.61);
        else base=mix(base,enamel,grit*paint*gap);
        if(onDeck)base*=1.-.32*smoothstep(.08,.56,-margin);
        float joints=abs(fract(strip.y*.94)-.5);
        float occlusion=.46+.54*smoothstep(.0,.22,margin);
        vec3 drain=vec3(.27,.27,.26)*occlusion*grit*(.66+.34*smoothstep(0.,.02+aa,joints));
        if(!onDeck)base=mix(base,drain,gap*(1.-smoothstep(.162,.18+aa,margin)));
        if(code>=2.)base=mix(base,enamel,grit*crossBars(zebraUV,zebraPixel));
        diffuseColor.rgb=base;`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `float edgeFraction=across/max(.1,edge);
          float roadWet=wet;
          ${asphaltResponse}`,
        )
        .replace("#include <aomap_fragment>", occlusion)
        .replace(
          "#include <normal_fragment_maps>",
          `
           grain.xy*=normalScale*(1.-.50*wetness);
           normal=normalize(tbn*grain);`,
        )
        .replace(
          "#include <opaque_fragment>",
          `
        bool paving=false;
        ${asphaltReflection}
        #include <opaque_fragment>`,
        );
    groundContact(s);
  };
  const surface = new T.Mesh(new T.BufferGeometry(), sideRoad);
  surface.receiveShadow = true;
  // Stroll collects barriers when the user leaves the route. Check
  // the instances available then, without scanning props every frame.
  Object.defineProperty(surface.userData, "walkWalls", {
    get: () => lampWalls(scene, geometry),
  });
  surface.renderOrder = 2;
  surface.frustumCulled = false;
  // The branch mesh covers a full neighbourhood. Keep its triangle
  // order and full CPU index, restricting only the live road view.
  let visibleBranches: ReturnType<typeof groundWindow>;
  surface.onBeforeRender = (_renderer, root, camera, g, material) => {
    const deck = geometry?.userData.deck;
    if (
      deck &&
      camera.userData.road?.deck === deck &&
      root === scene &&
      g === surface.geometry &&
      material === sideRoad &&
      !sideRoad.wireframe
    )
      visibleBranches?.draw(camera, surface.matrixWorld);
  };
  surface.onAfterRender = () => visibleBranches?.restore();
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
    const { near, withinReach, foot, rails, spans, bores, sides, lights } =
      pages.around(p.x, p.z, !!geo.userData.walk);
    geo.userData.streetLights = lights;
    pages.prime(geo, length);
    const waiting = geo.userData.reliefStatus === "loading";
    const graph = network(withinReach);
    if (!waiting) fitGrades(geo, length, spans, bores, height, graph);
    const walls = scene.children
      .map(buildingWalls)
      .filter((p) => p !== undefined);
    protectShore(geo.userData.deck, graph, walls, utilities);
    const paths = foot.size ? network(foot) : undefined;
    const samples = describe(
      graph,
      geo,
      at,
      length,
      t,
      mouths,
      controls,
      height,
      paths,
      areas,
      sides,
      walls,
    );
    geo.userData.guardRails = rails;
    const levels = waiting
      ? undefined
      : overpasses(graph, samples, geo, height);
    lining.update(geo, at, length, station);
    levels?.shade();
    const banks = shoreBanks(geo, samples, station);
    const cuts: number[][] = [];
    const margins = sides.length ? new Map<Link, number[]>() : undefined;
    const mesh = buildBranches(
      near,
      graph,
      samples,
      geo,
      height,
      levels,
      cuts,
      walls,
      margins,
      paths,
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
      banks,
      margins ? { graph, areas, sides, margins } : undefined,
      {
        graph,
        paths,
        walls,
        sea: shoreDistance(geo.userData.deck),
        under: geo.userData.under,
      },
    );
    surface.geometry.dispose();
    mesh.userData.asphaltOrigin = geo.userData.asphaltOrigin;
    surface.geometry = mesh;
    visibleBranches = groundWindow(mesh);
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
      visibleBranches = undefined;
      surface.removeFromParent();
      surface.geometry.dispose();
      surface.material.dispose();
    },
  };
}
