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
  const bay = door ? Math.min(62, Math.floor(span / 2)) : 0;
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
