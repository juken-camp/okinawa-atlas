import { BufferAttribute, type Material, type PlaneGeometry } from "three";
import { shoreDistance } from "./foreshore.ts";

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
  if (!sea) return;
  const p = g.attributes.position;
  let water: Uint8Array | undefined;
  for (let i = 0; i < p.count; i++) {
    const x = left + p.getX(i);
    if (Math.abs(x - cx) > 4) continue;
    const z = top + p.getZ(i);
    if (Math.abs(z - cz) > 4) continue;
    const d = sea(x, z);
    if (d < 6) continue;
    water ??= new Uint8Array(p.count);
    water[i] = Math.min(255, Math.round(32 * (d - 6)));
  }
  if (water)
    g.setAttribute("channelWater", new BufferAttribute(water, 1, true));
}

// Attach only to the rendered road tile. Preserve the host texture and
// its inset map. Elevation belongs to the final mesh, including any
// late terrain cuts, not to the original DEM sampled at tile load.
export function channelColour(g: PlaneGeometry, material: Material) {
  if (!g.hasAttribute("channelWater")) return;
  const compile = material.onBeforeCompile;
  const cache = material.customProgramCacheKey;
  const key = material.customProgramCacheKey() + "/channel-water";
  const vertex = "#include <begin_vertex>";
  const shade = "water=mix(water,seaSide,tideCoverage);";
  const paint: Material["onBeforeCompile"] = function (shader, renderer) {
    compile.call(material, shader, renderer);
    if (
      !shader.vertexShader.includes(vertex) ||
      !shader.fragmentShader.includes(shade)
    )
      return;
    const varying = "varying vec2 roadTide;\n";
    shader.vertexShader =
      "attribute float channelWater;\n" +
      varying +
      shader.vertexShader.replace(
        vertex,
        vertex + "\nroadTide=vec2(channelWater,position.y*69.);",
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
