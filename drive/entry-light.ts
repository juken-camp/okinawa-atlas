import { elevation } from "./elevations.ts";
import type { appearance } from "./frontage.ts";

type Corner = { x: number; y: number };
type Face = ReturnType<typeof appearance>;

// Anchor a small pool outside the actual *rendered* door. The street-facing
// edge may be known, but the door location and its lighting are estimates.
// In particular the centre of the facade is wrong for an even bay count.
export function entryLight(
  ring: Corner[],
  sign: number,
  style: Face,
  seed: number,
  height: number,
) {
  const i = style.edge;
  if (
    i < 0 ||
    i >= ring.length ||
    style.industrial ||
    !style.entrance ||
    height < 2.45
  )
    return;
  const a = ring[i],
    b = ring[(i + 1) % ring.length];
  const dx = b.x - a.x,
    dz = b.y - a.y;
  const w = Math.hypot(dx, dz);
  if (w < 4) return;
  const { role, span, id } = elevation(style, seed, i, w, height);
  if (role < 1 || role > 4) return;
  const t = (((id >> 12) & 63) + 0.5) / span;
  const x = a.x + t * dx,
    z = a.y + t * dz;
  if (Math.max(Math.abs(x), Math.abs(z)) > 87) return;
  const key = (Math.floor((id % 512) / 4) * 0.618034) % 1;
  const dim = (role === 1 || role === 3) && key < 0.17;
  const scale = dim ? 0.14 : 0.72 + 0.25 * ((key * 7.3) % 1);
  const radius = role === 2 ? 1.89 : role === 4 ? 2.67 : 3.42;
  return {
    x,
    z,
    nx: (sign * dz) / w,
    nz: (-sign * dx) / w,
    width: Math.min(radius, (0.5 * w) / span),
    depth: role === 2 ? 2.56 : 3.16,
    power: scale * (role === 2 ? 0.42 : 0.54),
    // Same electrical families as room-light.ts. No extra random seed.
    warmth: role === 4 ? 0.04 : role === 1 ? 0.47 : role === 3 ? 1 : 0.78,
  };
}
export type EntryLight = NonNullable<ReturnType<typeof entryLight>>;

// RGB already carries parking, parcel and ambient contact for the ground.
// Alpha was identically one. Destination-out preserves unassociated RGB.
// The shader only reads this on the terrain, never on roads or vehicles.
export function paintEntries(
  ctx: CanvasRenderingContext2D,
  lights: EntryLight[],
) {
  for (const p of lights) {
    ctx.save();
    ctx.transform(p.nz, -p.nx, p.nx, p.nz, p.x, p.z);
    ctx.scale(p.width, p.depth);
    const spill = ctx.createRadialGradient(0, 0.14, 0, 0, 0.14, 1);
    for (const step of [0, 0.16, 0.39, 0.63, 0.83, 1]) {
      const falloff = (1 - step * step) ** 2 / (1 + 2.06 * step * step);
      spill.addColorStop(step, `rgba(0,0,0,${p.power * falloff})`);
    }
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = spill;
    ctx.fillRect(-1, -0.021, 2, 1.16);
    ctx.restore();
  }
}
