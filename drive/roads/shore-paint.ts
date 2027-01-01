import {
  BufferAttribute,
  ShaderChunk,
  CanvasTexture,
  MeshStandardMaterial,
  type Material,
  type PlaneGeometry,
} from "three";
import { shoreDistance } from "./foreshore.ts";
import { lateBridge, offshore, seaCell } from "./offshore.ts";

// The shore and span packets can arrive after the first rendered tile.
const waiting = new WeakMap<PlaneGeometry, (ready: () => void) => () => void>();

// The 24 m shore stencil fades in the middle of a channel. The map
// below it can contain the bridge's centreline even on a flat seabed.
// Keep the direction of the same shore used to build this tile, within
// the local ground overlay only. One normalized byte per vertex.
export function shorePaint(
  g: PlaneGeometry,
  deck: (t: number) => number,
  left: number,
  top: number,
  cx: number,
  cz: number,
) {
  const sea = shoreDistance(deck);
  const p = g.attributes.position;
  function update(late: boolean) {
    const far = offshore(deck);
    if (!sea && !far) return;
    const before = g.attributes.channelWater;
    let water = before?.array as Uint8Array | undefined;
    let changed = false;
    for (let i = 0; i < p.count; i++) {
      const x = left + p.getX(i);
      if (Math.abs(x - cx) > 4) continue;
      const z = top + p.getZ(i);
      if (Math.abs(z - cz) > 4) continue;
      if (late && !far?.has(seaCell(x, z))) continue;
      const d = sea?.(x, z) ?? -Infinity;
      if (
        d < 6 &&
        !(
          d === -Infinity &&
          Math.abs(69 * p.getY(i)) < 0.08 &&
          far?.has(seaCell(x, z))
        )
      )
        continue;
      const value =
        d === -Infinity ? 255 : Math.min(255, Math.round(32 * (d - 6)));
      if (water?.[i] === value) continue;
      water ??= new Uint8Array(p.count);
      water[i] = value;
      changed = true;
    }
    if (!changed || !water) return;
    if (before) before.needsUpdate = true;
    else {
      g.setAttribute("channelWater", new BufferAttribute(water, 1, true));
      return true;
    }
  }
  update(false);
  waiting.set(g, (ready) =>
    lateBridge(deck, () => {
      if (update(true)) ready();
    }),
  );
}

// Attach only to the rendered road tile. Preserve the host texture and
// its inset map. Elevation belongs to the final mesh, including any
// late terrain cuts, not to the original DEM sampled at tile load.
export function channelColour(g: PlaneGeometry, material: Material) {
  const wait = waiting.get(g);
  let off = attach(g, material);
  if (!wait) return off;
  const stop = wait(() => {
    // The channel mask may arrive after the wave-only program.
    off?.();
    off = attach(g, material);
  });
  return () => {
    stop();
    off?.();
  };
}

// The sun map fits the road ahead. Its hard rectangular limit is
// conspicuous on long spans. Ease only mapped water at the outer
// edge, using the perspective-divided sun coordinates from Three.
const shoreLights = ShaderChunk.lights_fragment_begin.replace(
  "directionalLightShadow = directionalLightShadows[ i ];",
  `$&
  if (channel*water > 0.) {
    vec4 seaClip = vDirectionalShadowCoord[ i ];
    vec2 seaUV = abs(seaClip.xy / max(.001,seaClip.w) - .5);
    directionalLightShadow.shadowIntensity *=
      1. - channel*water*smoothstep(.36,.5,max(seaUV.x,seaUV.y));
  }`,
);

function attach(g: PlaneGeometry, material: Material) {
  // Lakes have the same sand swatch as lagoons, but no tidal mask.
  // The road terrain has a canvas map. Keep other surfaces untouched.
  const lake = g.hasAttribute("lakeBank");
  const tidal = g.hasAttribute("channelWater");
  if (
    !tidal &&
    !(
      material instanceof MeshStandardMaterial &&
      material.map instanceof CanvasTexture
    )
  )
    return;
  const compile = material.onBeforeCompile;
  const cache = material.customProgramCacheKey;
  const key =
    material.customProgramCacheKey() +
    (lake ? "/reservoir" : "") +
    (tidal ? "/channel-water" : "/lake-waves");
  const vertex = "#include <begin_vertex>";
  const shade = "water=mix(water,seaSide,tideCoverage);";
  const paint: Material["onBeforeCompile"] = function (shader, renderer) {
    compile.call(material, shader, renderer);
    if (
      !shader.vertexShader.includes(vertex) ||
      !shader.fragmentShader.includes(shade)
    )
      return;
    // The host owns the ground shader. Retain it intact if any of
    // the samples used for the reservoir moved or disappeared.
    if (
      lake &&
      (!shader.vertexShader.includes("ground=position.xz*69.") ||
        ![
          "vec3 street=",
          "vec3 earth=",
          "vec3 lawn=",
          "float variation=",
          "water*=1.-boundary;",
          "diffuseColor.rgb=mix(colour,waterColour,water);",
        ].every((part) => shader.fragmentShader.includes(part)))
    )
      return;
    // Sample the interior of one swatch. Mirror its two axes instead
    // of filtering across opposite edges of a coarse sand photograph.
    // 128 * 69 / 4 = 2208 texture periods per terrain tile. Even
    // multiples on both axes keep the reflection in phase across tiles.
    shader.fragmentShader = shader.fragmentShader.replace(
      "float ripples=(earth.r-.77)",
      `
      vec2 wave=vec2(dot(xy,vec2(.875,.375)), dot(xy,vec2(-.5,1.25)));
      vec2 rippleUV=.06+.38*abs(fract(wave*.5)*2.-1.);
      vec2 ddx=.38*dFdx(wave), ddy=.38*dFdy(wave);
      float grain=water>0. ? textureGrad(terrainDetail,rippleUV,ddx,ddy).r : .77;
      float ripples=(grain-.77)`,
    );
    if (lake) {
      // A host with the photographic water shader supplies its own
      // reservoir colour. Keep the shared local shadow in either case.
      const tint = shader.fragmentShader.includes("vec2 seaSlope=")
        ? "*mix(vec3(1.),vec3(.53,.70,.73),smoothstep(.07,.28,waterColour.g))"
        : "*vec3(1.03,.62,.68)+vec3(.013,.005,.012)";
      const inputs = "varying vec4 damLake;\n";
      shader.vertexShader =
        "attribute vec3 lakeBank;\n" +
        inputs +
        shader.vertexShader.replace(
          vertex,
          vertex + "\ndamLake=vec4(lakeBank,position.y*69.);",
        );
      shader.fragmentShader =
        inputs +
        shader.fragmentShader
          .replace(
            shade,
            shade +
              `
      vec2 atPier=ground-vec2(5699.4824,7585.3340);
      float bankMix=max(damLake.y,1.-smoothstep(310.,470.,length(atPier)));
      float dLevel=abs(damLake.w-65.);
      float lakeFlat=(1.-smoothstep(.18,.54,dLevel))*smoothstep(.3,.88,damLake.x);
      float onBank=max(water*bankMix,damLake.z)*(1.-lakeFlat);
      water=mix(water,lakeFlat,bankMix);`,
          )
          .replace(
            "water*=1.-boundary;",
            "water*=1.-boundary*(1.-lakeFlat*bankMix);",
          )
          .replace(
            "diffuseColor.rgb=mix(colour,waterColour,water);",
            `
      // Blurred shoreline pixels can include the lake. Modulate
      // the exposed slope with the local grain instead.
      float damStone=clamp(.83-.071*dLevel+.2*damLake.z+(.34-street.r)*.28,.0,1.);
      vec3 damScrub=vec3(.073,.102,.051)*(.51+1.45*lawn.g);
      vec3 damLedge=vec3(.202,.182,.131)*(.61+1.22*earth.r);
      vec3 bankRock=mix(damScrub,damLedge,damStone)*variation;
      colour=mix(colour,bankRock,onBank);
      if (bankMix>0. && water>0.) {
        // Reservoir tint and local occlusion around the central pier.
        // Follow the surveyed deck direction even outside the sun map.
        vec2 along=vec2(-0.8351997,-0.5499468);
        vec2 span=vec2(dot(atPier,along),dot(atPier,vec2(along.y,-along.x)));
        float toe=length(max(vec2(0.),abs(span)-vec2(2.75,6.0)));
        float hollow=(1.-smoothstep(0.,13.,abs(span.y)))*(1.-smoothstep(79.,100.,abs(span.x)));
        float waterShade=1.-.28*(1.-smoothstep(.2,4.,toe))-.12*hollow;
        vec3 inland=waterColour${tint};
        waterColour=mix(waterColour,waterShade*inland,bankMix);
      }
      diffuseColor.rgb=mix(colour,waterColour,water);`,
          );
      if (!tidal)
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <lights_fragment_begin>",
          "float channel=bankMix;\n" + shoreLights,
        );
    }
    if (!tidal) return;
    const varying = "varying vec2 roadTide;\n";
    shader.vertexShader =
      "attribute float channelWater;\n" +
      varying +
      shader.vertexShader.replace(
        vertex,
        vertex + "\nroadTide=vec2(channelWater,position.y*69.);",
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_begin>",
      shoreLights,
    );
    shader.fragmentShader =
      varying +
      shader.fragmentShader.replace(
        shade,
        shade +
          `
      float channel=within*roadTide.x;
      water=mix(water,1.,channel);
      water*=1.-smoothstep(.08,.25,roadTide.y)*max(channel,tideCoverage);`,
      );
  };
  material.onBeforeCompile = paint;
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
  return () => {
    if (material.onBeforeCompile !== paint) return;
    material.onBeforeCompile = compile;
    material.customProgramCacheKey = cache;
    material.needsUpdate = true;
  };
}
