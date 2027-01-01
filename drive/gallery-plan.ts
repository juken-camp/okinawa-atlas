import type { elevation } from "./elevations.ts";
import type { appearance } from "./frontage.ts";

type Wall = ReturnType<typeof elevation>;
type Use = ReturnType<typeof appearance>;

// All distances in metres from the unchanged footprint/height datum.
// A route or a neighbour's grade must never change a floor height.
export function bandAboveBase(height: number, levels: number, floor: number) {
  return (height * floor) / levels;
}

export function bandThickness(layout: number, roof: boolean) {
  return roof ? 0.2622 : layout === 1 || layout === 4 ? 0.2139 : 0.1518;
}

export function hasBands(height: number, width: number) {
  return height >= 4.2 && width > 4.7;
}

// Choose the mapped frontage and, when appropriate, the major return.
// Never assign these inferred balconies to a school or a service wall.
export function galleryType(
  style: Use,
  wall: Wall,
  seed: number,
  index: number,
  longest: number,
  width: number,
  height: number,
) {
  if (
    style.family < 2 ||
    style.schoolArea ||
    style.industrial ||
    wall.slabStep !== 1 ||
    wall.stories < 2 ||
    wall.stories > 12 ||
    !hasBands(height, width) ||
    width > 36 ||
    height < 2.52 * wall.stories ||
    (wall.layout !== 1 && wall.layout !== 4) ||
    (index !== style.edge && index !== longest) ||
    (style.edge >= 0 && index !== style.edge && width < 8.25)
  )
    return 0;
  // 1 painted wall, 2 tiled plinth, 3 exposed rail.
  return style.family === 3 && seed % 5 !== 2
    ? 2
    : (seed >>> 4) % 3 === 2
      ? 3
      : 1;
}

// Metres from the wall. Use the same datum for the metalwork and
// projecting RC fins. A 0.54 m slab used to put both faces at 0.513 m.
export const galleryPostInset = 0.032;
export function galleryPanelDepth(projection: number) {
  return projection - 0.027;
}

export function galleryPier(projection: number) {
  // Stop between the rail and its uprights, below the continuous coping.
  // Taper inferred end screens towards the backing wall, keeping the
  // 220 mm nose. Even with a neighbour in a different tile, no part of
  // the screen may leave the previous fin's envelope.
  const nose = galleryPanelDepth(projection) - galleryPostInset * 0.5;
  return { factor: nose / projection, taper: Math.min(0.08, nose / 8) };
}

// Bit 21 indicates the recess behind a raised gallery. The detail mesh
// and its reflection must use the same frame of the two-floor image.
export function facadeId(wall: Wall, gallery: number) {
  return wall.id + (gallery ? 2097152 : 0);
}

// The entrance may follow the local terrain only below the first slab.
// The upper storeys keep their horizontal window heads even on a hill.
export function entranceCut(
  a: number,
  b: number,
  height: number,
  levels: number,
) {
  const first = bandAboveBase(height, levels, 1);
  const limit = Math.max(0, first - Math.min(first, 2.2));
  const split = levels > 1 && Math.max(Math.abs(a), Math.abs(b)) > 0.1;
  return {
    split,
    first,
    a: split || levels === 1 ? Math.min(limit, a) : 0,
    b: split || levels === 1 ? Math.min(limit, b) : 0,
  };
}

// A unit sits on an existing gallery, or is mounted directly below
// a real slab/eave. Never pick the height from an unrelated front path.
export function unitSite(
  style: Use,
  wall: Wall,
  seed: number,
  width: number,
  height: number,
  base: number,
  clear: number,
  gallery: number,
) {
  if (
    style.schoolArea ||
    width < 3.25 ||
    width > 32 ||
    clear < 0.46 ||
    wall.layout === 3 ||
    wall.layout === 6 ||
    style.entrance === 1 ||
    style.entrance === 3 ||
    style.industrial ||
    (seed >>> 7) % 6 === 0
  )
    return;
  const onDeck = !!gallery && wall.stories > 1 && wall.projection >= 0.53;
  // For small, short sides with no band, use the eave. Avoid intruding
  // at head height on lowered soffits or where the pedestrian surface rises.
  const line = height + base;
  const floor = hasBands(height, width)
    ? base + bandAboveBase(height, wall.stories, 1)
    : line;
  const y = onDeck ? floor + bandThickness(wall.layout, false) : floor - 0.855;
  if (
    y < (onDeck ? 1.94 : 2.08) ||
    line - y < 0.71 ||
    (onDeck && height / wall.stories < 2.52)
  )
    return;
  const side = (seed >>> 3) % 2 ? 1 : -1;
  const inset = wall.piers ? 0.79 : 0.66;
  // Keep clear of centre piers, especially on a very narrow corner return.
  if (wall.piers && wall.span > 1 && width / wall.span < inset + 0.6) return;
  return {
    u: side * (width / 2 - inset),
    y,
    side,
    onDeck,
    rust: (seed >>> 19) % 4 === 0,
  };
}

// Fold the building, floor and bay into a persistent occupancy. Identical
// geometry on a reverse trip. Independent of view size or camera heading.
export function planterShelf(
  wall: Wall,
  kind: number,
  seed: number,
  width: number,
  height: number,
  floor: number,
) {
  if (!kind || floor < 1 || floor >= wall.stories || width < 5.2 || width > 36)
    return;
  const key = (seed ^ Math.imul(floor, 0x9e3779b9)) >>> 0;
  if ((key >>> 8) % 7 < 3) return;
  const bay = (key >>> 15) % wall.span;
  const span = width / wall.span;
  // Keep the ends clear for maintenance/drainage and the split system.
  if (span < 4.1) return;
  const length = 1.12 + 0.093 * ((key >>> 21) % 7);
  const u = Math.max(
    -width / 2 + 1.48 + length * 0.5,
    Math.min(
      width / 2 - 1.48 - length * 0.5,
      (bay + 0.5) * span - width / 2 + (((key >>> 11) % 5) - 2) * 0.18,
    ),
  );
  const floorY =
    bandAboveBase(height, wall.stories, floor) +
    bandThickness(wall.layout, false);
  const d = wall.projection - 0.142;
  return {
    u,
    floorY,
    key,
    length,
    depth: d * 0.76,
    centre: d * 0.5,
    // Low coping gets an equally low planter, visible through the railing.
    ledge: kind === 3 ? 0.46 : kind === 2 ? 0.598 : 0.65,
  };
}
