// Estimated finishing only. Short paved strips beside *existing* masonry
// follow each building edge in local metres. Never extrude a second floor or
// add to the collision/route network. Positive v always points outdoors.
type XY = { x: number; y: number };
export type Apron = {
  x: number;
  z: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
  length: number;
  depth: number;
  pitch: number;
  seed: number;
  door?: number;
};

export function skirt(
  a: XY,
  b: XY,
  sign: number,
  seed: number,
  front: boolean,
  home: boolean,
  entrance?: { x: number; z: number },
): Apron | undefined {
  // Crossing the edge of the moving square must not restart a run of
  // joints or move a drip. Clip only in the painter, not on the ground.
  const dx = b.x - a.x,
    dz = b.y - a.y;
  const length = Math.hypot(dx, dz);
  if (!(length >= 1.33 && length < 126)) return;
  const ux = dx / length,
    uz = dz / length;
  const along = Math.min(length, Math.max(0, -a.x * ux - a.y * uz));
  if (Math.max(Math.abs(a.x + ux * along), Math.abs(a.y + uz * along)) > 22.3)
    return;
  const pitch = home
    ? 1.12 + ((seed >>> 17) % 8) * 0.093
    : front
      ? 0.69 + ((seed >>> 18) % 5) * 0.087
      : 1.42;
  const depth =
    (front ? (home ? 0.91 : 1.31) : 0.52) + ((seed >>> 8) % 9) * 0.052;
  const door =
    front && entrance
      ? (entrance.x - a.x) * ux + (entrance.z - a.y) * uz
      : undefined;
  return {
    x: a.x,
    z: a.y,
    ux,
    uz,
    nx: sign * uz,
    nz: -sign * ux,
    length,
    seed,
    depth,
    pitch,
    door:
      door !== undefined && door > 0.42 && door < length - 0.42
        ? door
        : undefined,
  };
}

export function paintAprons(
  ctx: CanvasRenderingContext2D,
  strips: Apron[],
  lots: number[][],
  ox: number,
  oz: number,
  hasPlans: boolean,
) {
  if (!strips.length) return;
  ctx.save();
  // R: brightness of individual pours. G: recess / splash staining.
  // Parking ink can only be present at B=1. All slab data has B=0.
  // Distance fades are in the shader, so the joint stays sharp up close.
  for (const edge of strips) {
    const {
      x,
      z,
      ux,
      uz,
      nx,
      nz,
      length: w,
      depth: r,
      pitch,
      seed,
      door,
    } = edge;
    ctx.save();
    ctx.transform(ux, uz, nx, nz, x, z);
    // Avoid drawing distant panels on a long facade, retaining phase.
    const n = Math.max(1, Math.round(w / pitch)),
      cell = w / n;
    const u = -x * ux - z * uz;
    const first = Math.max(0, Math.floor((u - 31) / cell));
    const last = Math.min(n, Math.ceil((u + 31) / cell));
    const light = 129 + ((seed >>> 12) % 67);
    ctx.fillStyle = "#409300";
    ctx.fillRect(0, -0.03, w, r + 0.064);
    for (let i = first; i < last; ++i) {
      const k = Math.imul(i + seed, 0x9e3779b1) >>> 0;
      ctx.fillStyle = "rgb(" + (light + (k >>> 27)) + ",0,0)";
      ctx.fillRect(i * cell + 0.038, 0, cell - 0.076, r - 0.027);
    }
    // A small continuous line behind the outer joint and a diffuse damp
    // strip by the wall. Interrupted at door level by the threshold.
    ctx.fillStyle = "rgba(64,192,0,.42)";
    ctx.fillRect(0, r - 0.22, w, 0.085);
    ctx.fillStyle = "rgba(56,189,0,.38)";
    ctx.fillRect(0, -0.03, w, 0.24);
    ctx.fillStyle = "rgba(60,148,0,.34)";
    ctx.fillRect(0, -0.03, w, 0.115);
    const drip = seed & 2 ? w - 0.29 : 0.29;
    ctx.fillStyle = "rgba(71,215,0,.4)";
    ctx.fillRect(drip - 0.11, 0.02, 0.22, r * 0.63);
    if (door !== undefined) {
      const half = Math.min(door, w - door, pitch * 0.86);
      ctx.fillStyle = "#639600";
      ctx.fillRect(door - half, 0, half * 2, r + 0.02);
      ctx.fillStyle = "#df1500";
      ctx.fillRect(door - half + 0.08, 0, half * 2 - 0.16, r - 0.067);
      ctx.fillStyle = "#ad1c00";
      ctx.fillRect(door - half + 0.12, 0.18, half * 2 - 0.24, 0.27);
    }
    ctx.restore();
  }
  // Preserve actual parking areas even where they abut a building.
  // A 25 cm guard catches bilinear filtering at this image resolution.
  ctx.fillStyle = ctx.strokeStyle = hasPlans ? "#00f" : "#000";
  ctx.lineWidth = 0.5;
  ctx.lineJoin = "round";
  for (const ring of lots) {
    ctx.beginPath();
    for (let i = 0; i < ring.length; i += 2)
      ctx.lineTo(ring[i] - ox, ring[i + 1] - oz);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  }
  ctx.restore();
}

// No extra sampler, normal map, or depth layer. The projected dressing
// uses the mineral aggregate, micro-normal and low frequency wetness of
// the underlying surface. Do not change water, cultivation or traffic.
export const apronMaterial = `
      if(max(slab.r,slab.g)>.001){
        float mineral=clamp(openLand*(1.-strand)*(1.-vegetation)*(1.-mown)
          *(1.-field.b)*(1.-garden*within)*(1.-asphalt)*(1.-growBed),0.,1.);
        float strength=smoothstep(.015,.52,slab.r+.58*slab.g)*mineral;
        float wear=clamp(slab.g*(.8+macro.g*.8+fineNoise*.46),0.,1.);
        float cement=clamp(dot(worn,vec3(.26,.58,.16))*1.12+.2*macro.g,.075,.52);
        vec3 mixed=vec3(1.02,.986,.933)*(.53+.81*slab.r)*cement;
        mixed*=mix(vec3(1.),vec3(.37,.375,.33),wear)*(1.-wet*(.23+.32*wear));
        colour=mix(colour,mixed,.86*strength);
        bump.b=mix(bump.b,.81-.10*wear,strength);
      }
`;
