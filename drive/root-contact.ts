// A transition from the rendered lower trunk to the surrounding ground.
// Estimated material only, never a new planting, obstruction or survey point.
export type Root = { x: number; z: number; seed: number; radius: number };

// Match the useful inner 42 metres of the near AO atlas. Reject before
// scanning for any road, water or walkway beneath distant groves.
export function nearRoot(x: number, z: number, height: number) {
  return Math.max(Math.abs(x), Math.abs(z)) < 21 && height >= 2.1;
}

export function rootSite(
  x: number,
  z: number,
  height: number,
  seed: number,
  gap: number,
) {
  // Local metres, as used by the AO pass. The contact field is centred on
  // the active block, not the camera. Leave a margin at the ribbon edge.
  if (!nearRoot(x, z, height) || !(gap >= 0.48)) return;
  const radius = Math.min(0.84, 0.24 + height * 0.064, gap * 0.74);
  return { x, z, seed: seed >>> 0, radius };
}

// The near half of the contact atlas already carries RGB bay markings.
// Inverse alpha makes room for a fourth independent signal. Leave enough
// precision for demultiplication, including at the centre of a root fan.
export function paintRoots(ctx: CanvasRenderingContext2D, sites: Root[]) {
  if (!sites.length) return;
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  for (const { x, z, seed, radius } of sites) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate((seed % 983) * 0.00639);
    ctx.scale(radius, radius * (0.8 + ((seed >>> 14) % 16) * 0.015));
    const core = ctx.createRadialGradient(0, 0, 0.02, 0.047, -0.014, 1.08);
    core.addColorStop(0, "rgba(0,0,0,.78)");
    core.addColorStop(0.32, "rgba(0,0,0,.65)");
    core.addColorStop(0.57, "rgba(0,0,0,.36)");
    core.addColorStop(0.79, "rgba(0,0,0,.105)");
    core.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = core;
    ctx.fillRect(-1.1, -1.1, 2.24, 2.2);
    // Uneven lobes of exposed earth and fine litter. One path per tree
    // avoids stacking transparency wherever the roots meet.
    ctx.beginPath();
    const n = 4 + ((seed >>> 5) % 3);
    for (let i = 0; i < n; i++) {
      const k = Math.imul(i + 1, seed ^ 0x51e2853d) >>> 0;
      const reach = 0.76 + (k % 385) * 0.001,
        width = 0.12 + ((k >>> 12) % 16) * 0.008,
        bend = (((k >>> 18) % 21) - 10) * 0.018;
      ctx.rotate((Math.PI * 2) / n + (((k >>> 23) % 21) - 10) * 0.023);
      ctx.moveTo(0.3, -width);
      ctx.quadraticCurveTo(0.58, bend - width, reach, bend);
      ctx.quadraticCurveTo(0.59, bend + width, 0.3, width);
      ctx.closePath();
      ctx.moveTo(reach + 0.17, bend);
      ctx.ellipse(reach + 0.1, bend, 0.07, 0.054, 0, 0, Math.PI * 2);
    }
    ctx.fillStyle = "rgba(0,0,0,.55)";
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export const rootMaterial = `
      // Reuse scanned grit and the non-repeating surface field, so shade
      // follows the slope even when a tree stands on a slanted plot.
      if(rootFoot>.002){
        float rootTrim=rootFoot*openLand*(1.-strand)*(1.-white);
        float gritLight=dot(worn,vec3(.28,.55,.17));
        float mottling=clamp(1.95*gritLight+macro.g*.54+.62*fineNoise,.08,1.);
        float humus=smoothstep(.03,.59,rootTrim*(1.21-.56*mottling));
        vec3 soil=mix(vec3(.093,.051,.026),vec3(.279,.208,.116),mottling);
        soil=mix(soil,leafLitter*vec3(.79,.72,.57),vegetation*.59);
        colour=mix(colour,soil*(.71+.33*macro.g)*(1.-wet*.32),humus*.86);
        colour*=1.-.35*smoothstep(.56,.82,rootTrim);
      }
`;
