import { returnBay, returnOpening } from "./office-return.ts";
import { elevation } from "./elevations.ts";
import type { appearance } from "./frontage.ts";
import type { Porch } from "./porch-light.ts";

// Only the polygon and recorded height are survey inputs. Rear panels,
// individual room activity and colour temperature are illustrative.
export type RoomShell = {
  ring: readonly { x: number; y: number }[];
  floor: number;
  height: number;
  rise: number;
  sign: number;
  seed: number;
  style: ReturnType<typeof appearance>;
};
export type WindowDistrict = { x: number; z: number; buildings: RoomShell[] };

const fract = (v: number) => v - Math.floor(v);
function smooth(a: number, b: number, v: number) {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

// Integrate the same evening window pattern as room-light.ts. Evaluate
// the first two floors which can cast a visible wash on adjacent props.
// This is an estimate of the aperture, not the exact texture mask.
export function roomEmission(face: number, column: number, storey: number) {
  const packed = face % 512;
  const house = packed % 4 >= 2 ? 1 : 0;
  const seed = fract(Math.floor(packed * 0.25) * 0.618034);
  const bay = fract(seed * 49.34 + column * 0.7638 + storey * 0.431);
  const floor = fract(seed * 12.791 + storey * 0.349);
  const circuit = fract(3.69 * bay + seed + 0.11 * storey);
  const bulb = fract(
    Math.sin(
      Math.fround(
        Math.fround(Math.fround(column * 23.33) + Math.fround(storey * 8.11)) +
          packed,
      ),
    ) * 213,
  );
  const occupied = smooth(
    0.54,
    0.69,
    bulb * 0.86 +
      0.14 * floor +
      0.11 * house -
      (floor >= 0.69 ? 0.12 * (1 - house) : 0),
  );
  if (occupied < 0.06) return;
  const warmth = smooth(
    0.32,
    0.78,
    0.33 * seed + 0.67 * fract(circuit * 7.43 + bay * 0.72) + 0.16 * house,
  );
  return { warmth, power: occupied * (0.22 + 0.66 * circuit) };
}

export function lowWindows({ x: ox, z: oz, buildings }: WindowDistrict) {
  const windows: Porch[] = [];
  for (const { style, ring, floor, height, rise, sign, seed } of buildings) {
    if (style.industrial || height < 2.45 || !(height > rise)) continue;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        dx = b.x - a.x,
        dz = b.y - a.y,
        width = Math.hypot(dx, dz);
      if (width < 2.7) continue;
      const { role, span, stories, id, layout } = elevation(
        style,
        seed,
        i,
        width,
        height,
      );
      // An opaque parapet has no rooms. displayLamps supplies its shopfront.
      if (role >= 5) continue;
      // Match the opaque stair screen of each generated glass elevation.
      // As in the visible pass, its door strip stays open above the lobby.
      const stamp = fract(Math.floor((id % 512) * 0.25) * 0.618034);
      const screened = layout > 1 && stamp >= 0.32;
      const windowsPerBay = layout < 2 || layout === 4 ? 3 : 2;
      const columns = span * windowsPerBay,
        door = (id >> 12) & 63;
      const outer = !role && door === returnBay ? returnOpening(layout === 2, stamp) : undefined;
      for (let k = 0; k < Math.min(stories, 2); k++) {
        const rear = k > 0 ? outer : undefined;
        const centre = rear ? .5 * (rear.low + rear.high) : .55;
        const clear = rear ? 1 - 2 * rear.gap : 1;
        const powerScale = rear ? clear * (rear.high - rear.low) /
          (layout === 2 ? .948 * .544 : .988 * .824) : 1;
        const w = Math.min(2, (width / columns) * .5 * clear);
        const y = floor + ((k + centre) * (height - rise)) / stories;
        for (let j = 0; j < columns; j++) {
          const entry = role !== 0 && Math.floor(j / windowsPerBay) === door;
          if (!k && entry) continue;
          if (screened && !entry && fract(j * 0.381 + stamp * 0.57) >= 0.83)
            continue;
          // Role 0 uses this field for a one-based stair column upstairs.
          if (k && !role && door === j + 1) continue;
          const t = (j + 0.5) / columns,
            u = a.x + dx * t,
            v = a.y + dz * t;
          if (Math.max(Math.abs(u), Math.abs(v)) > 84) continue;
          const light = roomEmission(id, j, k);
          if (!light) continue;
          const power =
            light.power *
            (layout === 6 ? 0.105 : layout === 1 ? 0.156 : 0.227) *
            Math.min(1, w) * powerScale;
          if (power < 0.018) continue;
          windows.push({
            x: u + ox,
            z: v + oz,
            y,
            nx: (sign * dz) / width,
            nz: (-sign * dx) / width,
            warmth: light.warmth,
            power,
            width: w,
            depth: 2.8,
          });
        }
      }
    }
  }
  return windows;
}
