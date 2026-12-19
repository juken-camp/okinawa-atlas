import type { Network, Coord, Route } from "./foot";
type Stop = [string, number, number, number];
type Line = { line: string; path: [number, number][]; stops: Stop[] };
export type Trip = {
  line: string;
  board: string;
  exit: string;
  stops: { name: string; distance: number }[];
  legs: Route[];
};
const coord = ([, , lon, lat]: Stop) => ({ lon, lat });
const dist = (a: Coord, b: Coord) =>
  Math.hypot((a.lon - b.lon) * 100000, (a.lat - b.lat) * 111000);
export function direct(
  lines: Line[],
  net: Network,
  from: Coord,
  to: Coord,
): Trip | null {
  const options: { score: number; r: Line; a: Stop; b: Stop }[] = [];
  for (const r of lines) {
    const ends = r.stops.filter((s) => dist(to, coord(s)) < 850);
    if (!ends.length) continue;
    for (const a of r.stops) {
      const start = dist(from, coord(a));
      if (start > 850) continue;
      for (const b of ends) {
        const ride = dist(coord(a), coord(b));
        if (b[1] <= a[1] || ride < 400 || a[0] === b[0]) continue;
        options.push({ score: start + dist(to, coord(b)) + ride / 6, r, a, b });
      }
    }
  }
  let best = Infinity,
    result: Trip | null = null;
  for (const { r, a, b } of options
    .sort((a, b) => a.score - b.score)
    .slice(0, 14)) {
    const path = r.path
      .slice(a[1], b[1] + 1)
      .map(([lon, lat]) => ({ lon, lat }));
    const length = path.reduce(
      (n, p, i) => (i ? n + dist(p, path[i - 1]) : 0),
      0,
    );
    if (length > dist(coord(a), coord(b)) * 3) continue;
    const first = net.route(from, coord(a)),
      last = net.route(coord(b), to);
    if (
      !first ||
      !last ||
      first.length > 1250 ||
      last.length > 1250 ||
      first.gaps[1] > 50 ||
      last.gaps[0] > 50
    )
      continue;
    const score = first.length + last.length + length / 5;
    if (score >= best) continue;
    best = score;
    const meters = [0];
    for (let i = 1; i < path.length; i++)
      meters.push(meters[i - 1] + dist(path[i - 1], path[i]));
    const stops = r.stops
      .filter((stop) => stop[1] > a[1] && stop[1] < b[1])
      .map((stop) => ({ name: stop[0], distance: meters[stop[1] - a[1]] }))
      .sort((s, t) => s.distance - t.distance);
    result = {
      stops,
      line: r.line,
      board: a[0],
      exit: b[0],
      legs: [first, { path, length, gaps: [0, 0] }, last],
    };
  }
  return result;
}
