import { Color } from "three";
import { localSurfaces } from "./branch-contact.mjs";

// The viaduct pier has two rows of four vertices, with a distinct
// bottom tint. Read the emitted mesh, not the elevation used to size it.
// Recheck all four corners and midpoints on the STREET terrain grid.
export function beamFootings(ctx, m) {
  const mesh = ctx.scene.getObjectByName("road-steel");
  const out = [];
  if (!mesh?.visible) return out;
  const { p, ground } = localSurfaces(ctx, m, 180);
  const { position: v, color: c } = mesh.geometry.attributes;
  const tint = new Color(0x747669);
  const base = (i) =>
    c.getX(i) === Math.fround(tint.r) &&
    c.getY(i) === Math.fround(tint.g) &&
    c.getZ(i) === Math.fround(tint.b);
  for (let i = 0; i + 7 < v.count; i++) {
    if (!base(i) || !base(i + 3) || !base(i + 4) || !base(i + 7)) continue;
    const x = 69 * (mesh.position.x - p.x) + v.getX(i),
      z = 69 * (mesh.position.z - p.z) + v.getZ(i);
    const dx = v.getX(i + 3) - v.getX(i),
      dz = v.getZ(i + 3) - v.getZ(i);
    const ux = v.getX(i + 4) - v.getX(i),
      uz = v.getZ(i + 4) - v.getZ(i);
    const a = x + (dx + ux) * 0.5,
      b = z + (dz + uz) * 0.5;
    if (Math.hypot(a, b) > 169) continue;
    const y = v.getY(i);
    let peak = -Infinity;
    for (const f of [0, 0.5, 1])
      for (const g of [0, 0.5, 1]) {
        const h = ground(x + dx * f + ux * g, z + dz * f + uz * g);
        if (!Number.isFinite(h)) throw Error("Missing terrain under pier");
        peak = Math.max(peak, y - h);
      }
    out.push({ x: a, z: b, base: y, peak });
    i += 7;
  }
  return out;
}
