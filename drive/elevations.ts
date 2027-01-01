import { returnBay } from "./office-return.ts";
import type { appearance } from "./frontage.ts";

// Only the footprint, height and the optional use/front metadata come
// from the data. These layouts are stable *illustrations* in real metres.
// There is no catalogue of the individual buildings' doors and windows.
type Style = ReturnType<typeof appearance>;

// Use one height for the rendered outline, roof fixtures and eaves.
export function shellHeight(metres: number) {
  return Math.max(2, Math.min(120, metres));
}

export function buildingSeed(b: number[]) {
  // Coordinates are in 1/128 of a world unit. Avalanche the low bits:
  // orthogonal blocks often have many corners on one grid line.
  let s = Math.imul(b[1] + 871, 73856093) ^ Math.imul(b[2] - 53, 19349663);
  s = Math.imul(s ^ (s >>> 16), 0x7feb352d);
  s = Math.imul(s ^ (s >>> 15), 0x846ca68b);
  return (s ^ (s >>> 16)) >>> 0;
}

// Reserve one column above the ground floor at the rear of a return.
// The door field is otherwise unused on role 0. All three passes read the
// same one-based column and keep the original room addresses elsewhere.
function landing(
  side: number,
  width: number,
  height: number,
  stories: number,
  span: number,
  layout: number,
  family: number,
  seed: number,
) {
  const count = span * (layout === 0 || layout === 4 ? 3 : 2);
  const bay = width / count;
  if (
    stories < 2 || count < 3 || bay < 2.1 || bay > 4.05 ||
    bay * height * (stories - 1) > 80 * stories
  ) return 0;
  const fromLeft = side > 0;
  const code = (seed >>> 6) % 127;
  const key = (code * .618034) % 1;
  if (layout === 0 && family === 0) {
    // The white atlas has a compressor and a shared pipe on the first
    // two cells. Use only the other cell, respecting the atlas reversal.
    const strip = fromLeft ? 0 : span - 1;
    const flip = (strip * 113 + Math.floor(key * 256) * 47) % 256 >= 128;
    return strip * 3 + (flip ? 1 : 3);
  }
  // Do not double up a pre-existing stair in the glazed elevations.
  if (layout !== 0 && key >= .32)
    for (let i = 0; i < count; i++)
      if ((i * .381 + key * .57) % 1 >= .83) return 0;
  return fromLeft ? 1 : count;
}

export function elevation(
  style: Style,
  seed: number,
  face: number,
  width: number,
  height: number,
) {
  const { family, entrance, industrial, edge } = style;
  const front = edge === face;
  const apartment = family >= 2;
  // On independent low-rise retail buildings an inferred height can
  // include a deep roof screen. Keep the envelope, omit invented flats.
  const stories = style.parapet
    ? 1
    : Math.max(1, Math.round(height / (industrial ? 5.5 : 3.35)));
  // Break up long, repeated frontages with less glazing on short returns,
  // and avoid blindly wrapping shop windows around all sides of a building.
  const side = (Math.imul(face + 1, 181) ^ (seed >>> 10)) >>> 0;
  const back =
    !front && edge >= 0 && (width < 4.15 || (width < 7.65 && side % 7 === 1));
  const role = style.parapet
    ? 6
    : industrial || width < 2.7 || back
      ? 5
      : front && width >= 4
        ? entrance
        : 0;
  const kind = (seed >>> 16) % 10;
  // 0 plaster/masonry, 1 residential gallery, 2 ribbon windows (RC),
  // 3 curtain wall, 4 recessed sliding windows, 5 service, 6 louvres.
  const layout =
    role >= 5
      ? 5
      : apartment
        ? kind < 5
          ? 1
          : kind < 8
            ? 4
            : 0
        : kind < 3
          ? 0
          : kind < 6
            ? 2
            : kind < 8 && stories > 1
              ? 3
              : kind === 8
                ? 6
                : 4;
  // A few projecting structural bays, across the full footprint where
  // frontage metadata is present. Avoid projecting onto short returns.
  const piers =
    width >= 6.3 &&
    height >= 5.7 &&
    layout !== 5 &&
    (layout === 6 || layout === 1 || front || (width > 13 && side % 3 !== 1));
  const pitch = layout === 3 ? 7.9 : industrial ? 13 : layout === 4 ? 7.2 : 9;
  const span = Math.max(1, Math.round(width / pitch));
  const door = role > 0 && role < 5;
  const rear = role === 0 && style.rear === face && (layout === 2 || layout === 3) &&
    stories >= 3 && height / stories >= 2.8 && width / span >= 5.8 &&
    width / span <= 10.5 && span <= 6;
  const bay = door
    ? Math.min(62, Math.floor(span / 2))
    : role === 0 && Math.abs(style.stair) === face + 1
      ? landing(style.stair, width, height, stories, span, layout, family, seed)
      : rear ? returnBay : 0;
  // Integers remain exact even on Float32. No extra vertex buffers or
  // materials. The roof and the physical reveals use negative IDs.
  const id =
    family +
    4 * ((seed >>> 6) % 127) +
    512 * (role + 8 * bay) +
    262144 * layout;
  const projection =
    layout === 1
      ? 0.79
      : layout === 4
        ? 0.54
        : layout === 6
          ? 0.51
          : layout === 2
            ? 0.37
            : 0.25;
  const regular = layout !== 5 && layout !== 3 && stories <= 12;
  const slabStep = regular ? 1 : Math.max(1, stories - 1);
  return { layout, role, id, span, stories, projection, slabStep, piers };
}
