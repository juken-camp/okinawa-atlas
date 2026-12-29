import type { BufferGeometry } from "three";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const fade = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));

// Station numbers refer to *pairs* of vertices, not metres. On builds
// with a continuous liner, cover.x is a normalised, unsigned byte.
// Keep the old wall in place on every street without a confirmed lining.
export function linedAt(g: BufferGeometry, station: number) {
  const cover = g.getAttribute("cover");
  return !!cover && cover.getX(station * 2) > 0.95;
}

// The older walkway puts the eye about 0.83 m past the nominal road
// edge and can extend to 1.30 m. A wall 0.84 m out put the eye inside
// its 32 cm thickness. Only the fallback backdrop owns that clearance.
// Newer passages supply their own lining and pedestrian collision edges.
export function backdropAt(g: BufferGeometry, k: number, width: number) {
  if (g.getAttribute("cover"))
    return width / 2 + 0.84 + (linedAt(g, k) ? 0.46 : 0);
  const walking = g.userData.walk && g.getAttribute("offsetM");
  const eye = walking ? Math.abs(walking.getX(2 * k)) : 0;
  return Math.max(width / 2 + 1.58, (Number.isFinite(eye) ? eye : 0) + 0.75);
}

// Sample in route space, with no easing state to survive a seek, a switch
// of travel mode, or a missing tile. The same point reached in reverse
// gives the same exposure. An older route only has a binary roof mask.
export function enclosureAt(
  g: BufferGeometry,
  station: number,
  lateralMetres = 0,
) {
  const width = g.getAttribute("roadWidth");
  const last = (width?.count ?? 0) / 2 - 1;
  if (last < 0 || !Number.isFinite(station + lateralMetres)) return 0;
  const at = Math.max(0, Math.min(last, station));
  const i = Math.floor(at),
    j = Math.ceil(at);
  const cover = g.getAttribute("cover");
  const bits: Uint8Array | undefined = g.userData.under;
  const sample = (k: number) => {
    if (cover && 2 * k < cover.count) {
      const x = cover.getX(2 * k);
      if (Number.isFinite(x)) return clamp(x);
    }
    return bits?.[k] ? 1 : 0;
  };
  const a = sample(i),
    b = sample(j);
  if (!a && !b) return 0;
  const t = at - i;
  const value = a + (b - a) * (cover ? t : fade(t));
  // Free walking can leave the route and stand outdoors next to a portal.
  if (!lateralMetres) return value;
  const span = width.getX(2 * i) * (1 - t) + width.getX(2 * j) * t;
  const inside = backdropAt(g, Math.round(at), span) - 0.44;
  return value * (1 - fade((Math.abs(lateralMetres) - inside) / 0.54));
}

// Visual approximations for a simulated shower and headlamps.
// Attenuate the shower in the doorway before the whole camera is covered.
// Preserve full-strength night headlights and remove them as the eye rises.
export function portalLight(roof: number, lift: number, dark: number) {
  const shade = clamp(roof);
  const car = Math.max(5.65 * dark, 5.1 * fade(shade));
  return {
    drops: (1 - fade(shade / 0.86)) * (1 - fade(lift / 0.2)),
    beam: car * (1 - fade(lift / 0.25)),
  };
}

// The nearest street sample is at most 1.5 m along the street from
// a perpendicular projection. Reserve the whole crown, including the
// crossed leaf cards and a small allowance for the wall and the wind.
// Don't push ridgeline trees down through the roof to the driving level.
export function crownBase(
  edge: { under?: number; w: number; d: number; y: number },
  canopyM: number,
  terrain: number,
  lowered: number,
) {
  if (!edge.under) return lowered;
  const onRidge = terrain - edge.y > 5.4 + 0.16 * canopyM;
  if (onRidge) return terrain;
  const space = edge.w / 2 + 1.72 + 0.76 * canopyM;
  if (edge.d * edge.d <= space * space + 1.5 ** 2) return;
  return lowered;
}
