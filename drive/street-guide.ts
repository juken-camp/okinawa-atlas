import { districtName } from "../district-name.ts";
import type { ShoreMark } from "../shore-marks.ts";
import type { Coord } from "../foot.ts";
import type { Point } from "../explore.ts";

type Path = number[]; // Interleaved longitude, latitude in microdegrees
export type Town = [string, string, Path[]];
export type Street = [string, Path];
export type Crossing = "bridge" | "tunnel";
export type StructureNames = Record<Crossing | "alias", Street[]>;
const unit = 1e6;
// Okinawa: roughly 10 cm east and 11 cm north per microdegree.
const east = 0.1,
  north = 0.111;
class Grid<T> {
  // Cells span roughly 500 m. Search only features touching the current cell.
  cells = new Map<number, T[]>();
  key(x: number, y: number) {
    return Math.floor(x / 5000) * 100000 + Math.floor(y / 5000);
  }
  add(item: T, path: Path, padding = 0) {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let i = 0; i < path.length; i += 2) {
      const x = path[i],
        y = path[i + 1];
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    for (
      let x = Math.floor((x0 - padding) / 5000);
      x <= Math.floor((x1 + padding) / 5000);
      x++
    )
      for (
        let y = Math.floor((y0 - padding) / 5000);
        y <= Math.floor((y1 + padding) / 5000);
        y++
      ) {
        const k = x * 100000 + y;
        const list = this.cells.get(k);
        if (list) list.push(item);
        else this.cells.set(k, [item]);
      }
  }
  near(p: Coord) {
    return this.cells.get(this.key(p.lon * unit, p.lat * unit)) ?? [];
  }
}
export function towns(items: Town[]) {
  const index = new Grid<Town>();
  for (const t of items) index.add(t, t[2][0]);
  return (p: Coord) => {
    const x = p.lon * unit,
      y = p.lat * unit;
    for (const [city, name, rings] of index.near(p)) {
      let hit = false;
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const ay = ring[i + 1],
            by = ring[j + 1];
          if (
            ay > y !== by > y &&
            x < ((ring[j] - ring[i]) * (y - ay)) / (by - ay) + ring[i]
          )
            hit = !hit;
        }
      }
      if (hit) return { city, name };
    }
  };
}
export function streets(items: Street[]) {
  const index = new Grid<Street>();
  for (const s of items) index.add(s, s[1], 140);
  return (p: Coord, dx: number, dy: number, walk: boolean) => {
    const x = p.lon * unit,
      y = p.lat * unit;
    let name = "",
      best = walk ? 12 : 1.2;
    for (const [label, path] of index.near(p)) {
      for (let i = 2; i < path.length; i += 2) {
        const a = path[i - 2],
          b = path[i - 1];
        const u = (path[i] - a) * east,
          v = (path[i + 1] - b) * north;
        const length = Math.hypot(u, v);
        // Both directions of travel count. Exclude transverse/oblique roads.
        if (!length || Math.abs(u * dx + v * dy) < 0.93 * length) continue;
        const ax = (x - a) * east,
          ay = (y - b) * north;
        const t = (ax * u + ay * v) / (length * length);
        if (t < 0 || t > 1) continue;
        const gap = Math.hypot(ax - t * u, ay - t * v);
        if (gap < best) {
          best = gap;
          name = label;
        }
      }
    }
    return best > 1.2 && name ? name + "沿い" : name;
  };
}

const importance: Record<string, number> = {
  県立: 45,
  私立: 45,
  駅: 42,
  観光: 40,
  空港: 40,
  港: 35,
  公共施設: 28,
  公園: 25,
  学校: 22,
  病院: 15,
  バス停: 0,
};
export function sights(points: Point[]) {
  const index = new Grid<Point>();
  for (const p of points)
    if (
      importance[p.kind] !== undefined &&
      p.name &&
      p.name.length <= 24 &&
      !/^(公園|駐車場|学校|バス停)$/.test(p.name)
    )
      index.add(p, [p.lon * unit, p.lat * unit], 1500);
  let last: Point | undefined;
  return (p: Coord, dx: number, dy: number, reset = false) => {
    if (reset) last = undefined;
    let best = -Infinity,
      chosen: Point | undefined,
      side = "",
      ahead = false;
    for (const point of index.near(p)) {
      const x = (point.lon - p.lon) * unit * east,
        y = (point.lat - p.lat) * unit * north;
      const d = Math.hypot(x, y),
        along = x * dx + y * dy,
        right = x * dy - y * dx;
      if (d > (point.kind === "バス停" ? 65 : 135) || along < -12) continue;
      const score =
        importance[point.kind] -
        d * 0.62 -
        Math.abs(right) * 0.15 +
        (last === point ? (point.kind === "バス停" ? 8 : 32) : 0);
      if (score <= best) continue;
      best = score;
      chosen = point;
      side = Math.abs(right) > 12 ? (right > 0 ? "右手" : "左手") : "";
      ahead = along > 40;
    }
    last = chosen;
    if (!chosen) return "";
    const label =
      chosen.kind === "バス停" ? "バス停「" + chosen.name + "」" : chosen.name;
    return (
      (ahead ? "この先" : "") +
      (side ? side + "に" : ahead ? "に" : "") +
      label +
      (side || ahead ? "" : "付近")
    );
  };
}

// Town polygons end before some wharves. Give a nearby *named feature*
// only when a more precise reference is missing. Never extend a town area,
// snap the camera, or substitute a distant island for a surveyed structure.
export function shoreLocator(rows: ShoreMark[]) {
  const index = new Grid<ShoreMark>();
  for (const row of rows) index.add(row, [row[1] * unit, row[2] * unit], 1650);
  return (p: Coord) => {
    let nearest = Infinity, label = "";
    for (const [name, lon, lat, kind] of index.near(p)) {
      const d = Math.hypot((lon-p.lon)*unit*east, (lat-p.lat)*unit*north);
      if (d > (kind === "港" ? 150 : 100) || d >= nearest) continue;
      nearest = d;
      // A terminal named after an island must not read as an address.
      const suffix = kind === "港" && !/港|マリーナ|ターミナル|乗場|port|marina/i.test(name)
        ? "（港）" : "";
      label = name + suffix + "付近";
    }
    return label;
  };
}

export function guide() {
  let locate: ReturnType<typeof towns> | undefined,
    road: ReturnType<typeof streets> | undefined;
  let nearby: ReturnType<typeof sights> | undefined;
  let shore: ReturnType<typeof shoreLocator> | undefined;
  let structures:
    Record<keyof StructureNames, ReturnType<typeof streets>> | undefined;
  function addressAt(
    p: Coord,
    heading: number,
    mode: string,
    fallback: string,
    route: Coord,
    crossing?: Crossing,
  ) {
    const dx = Math.sin(heading),
      dy = Math.cos(heading);
    const town = locate?.(p);
    const locality = town ? town.city + " " + districtName(town) : fallback;
    // The simulator's eyes are offset from the recorded path by a whole
    // lane. A wider matching radius would pick up frontage roads. Use the
    // *route*, retaining actual eye position for the town and left/right.
    const origin = mode === "car" ? route : p;
    const street =
      mode === "roam" ? "" : road?.(origin, dx, dy, mode === "walk");
    // Require both the correct level (bridge vs tunnel) and a centreline
    // match. An alternate street name is not a surveyed structure name.
    const name =
      crossing && mode !== "roam" && mode !== "done"
        ? structures?.[crossing](origin, dx, dy, false)
        : "";
    const alias =
      crossing && mode === "car" && !name && !locality
        ? structures?.alias(origin, dx, dy, false)
        : "";
    const roadText =
      alias && street && !street.includes(alias)
        ? street + "（" + alias + "）"
        : street || alias;
    const mark = !town && !name && !roadText && !crossing ? shore?.(p) : "";
    const address = [locality, name || roadText || mark].filter(Boolean).join(" ・ ");
    const fallbackType =
      crossing === "tunnel"
        ? "トンネル内"
        : crossing === "bridge"
          ? "橋の上"
          : "";
    return {
      town,
      locality,
      street,
      name,
      dx,
      dy,
      address:
        address || (mode === "done" || mode === "roam" ? "" : fallbackType),
    };
  }
  // The compass follows the same town as the visible address. The coarser
  // municipality grid can disagree close to a border. Never change the live
  // reading when the user only previews another point on the route.
  let municipality: string | undefined, previousFallback: string | undefined;
  let priorCrossing: Crossing | undefined;
  let prev: Coord | undefined,
    previousMode = "";
  return {
    get municipality() {
      return municipality;
    },
    reset() {
      municipality = undefined;
      previousFallback = undefined;
      prev = undefined;
    },
    areas(data: Town[]) {
      locate = towns(data);
      prev = undefined;
    },
    roads(data: Street[]) {
      road = streets(data);
      prev = undefined;
    },
    structures(data: StructureNames) {
      structures = {
        bridge: streets(data.bridge),
        tunnel: streets(data.tunnel),
        alias: streets(data.alias),
      };
      prev = undefined;
    },
    shores(records: ShoreMark[]) {
      shore = shoreLocator(records);
      prev = undefined;
    },
    landmarks(data: Point[]) {
      nearby = sights(data);
      prev = undefined;
    },
    // A tentative station on the map must not update the moving
    // observer or the hysteresis of the roadside commentary.
    preview(
      p: Coord,
      heading: number,
      mode: string,
      fallback: string,
      route: Coord,
      crossing?: Crossing,
    ) {
      return addressAt(p, heading, mode, fallback, route, crossing).address;
    },
    sample(
      p: Coord,
      direction: () => number,
      mode: string,
      fallback: string,
      forward: (meters: number) => Coord,
      remaining: number,
      crossing?: Crossing,
    ) {
      if (
        prev &&
        previousMode === mode &&
        priorCrossing === crossing &&
        previousFallback === fallback &&
        Math.hypot((prev.lon - p.lon) * 1e5, (prev.lat - p.lat) * 111000) <
          (mode === "walk" ? 2 : 4)
      )
        return;
      const reset = !prev || previousMode !== mode;
      prev = p;
      previousMode = mode;
      priorCrossing = crossing;
      const heading = direction();
      const { town, locality, street, name, dx, dy, address } = addressAt(
        p,
        heading,
        mode,
        fallback,
        mode === "car" ? forward(0) : p,
        crossing,
      );
      municipality = town?.city ?? fallback;
      previousFallback = fallback;
      const compass = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"][
        (Math.round((heading * 4) / Math.PI) + 8) % 8
      ];
      if (mode === "roam" || mode === "done")
        return {
          address,
          note: mode === "done" ? "目的地の周辺です" : "",
          compass,
        };
      const offset = Math.min(remaining, mode === "walk" ? 45 : 100);
      const further = forward(offset);
      const next = locate?.(further);
      let note = nearby?.(p, dx, dy, reset);
      if (
        town &&
        next &&
        (next.city !== town.city || next.name !== town.name)
      ) {
        note =
          "この先は" +
          (next.city === town.city ? "" : next.city + " ") +
          districtName(next);
      }
      // Administrative polygons stop at the shore. Only describe land
      // actually reached ahead on this route. Never assign a nearest town
      // to the water, extend a leg, or guess the length of a crossing.
      if (!town && locate && (!locality || crossing)) {
        for (const meters of [
          50, 100, 250, 500, 750, 1000, 1500, 2000, 2500, 3000, 3500, 4000,
        ]) {
          if (meters > remaining) break;
          const area = locate(forward(meters));
          if (area) {
            note = "約" + meters + " m先は" + area.city + " " + districtName(area);
            break;
          }
        }
      }
      if (!note && name && street && name !== street) note = street;
      if (!note && road && offset > 5) {
        const before = forward(offset - 5);
        const vx = (further.lon - before.lon) * east,
          vy = (further.lat - before.lat) * north;
        const len = Math.hypot(vx, vy);
        if (len > 0) {
          const after = road(further, vx / len, vy / len, false);
          if (after && after !== street && after + "沿い" !== street)
            note = "この先の経路は" + after;
        }
      }
      // In long quiet stretches look farther down the actual route, never
      // beyond the end of this leg. This is a sample, not a boundary distance.
      if (!note && town && locate) {
        for (const meters of mode === "walk" ? [150, 300] : [250, 500]) {
          if (remaining < meters) break;
          const area = locate(forward(meters));
          if (area && (area.city !== town.city || area.name !== town.name)) {
            note =
              "約" +
              meters +
              " m先は" +
              (area.city === town.city ? "" : area.city + " ") +
              districtName(area);
            break;
          }
        }
      }
      return { address, note: note || "", compass };
    },
  };
}
