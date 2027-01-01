import type { Coord } from "./foot.ts";
import type { DisplayRoute } from "./map-state.ts";

// Both route strokes and the legend use the same colours. Draw the
// second section as dashes so retracing the same road keeps both visible.
export const stopLines = ["#155fbf", "#bd4e19"] as const;
export const stopPins = ["#145cad", "#00776e", "#bd344d"] as const;

export function stopBounds(map: DisplayRoute) {
  const { point, depart } = map.stopover!;
  return [map.from, point, depart, map.to, ...map.legs.flatMap(leg => leg.path)];
}

type Pixel = { x: number; y: number; visible: boolean };
type Project = (p: Coord) => Pixel;

function road(path: Coord[], project: Project) {
  let d = "", prev: Pixel | undefined;
  for (const pt of path) {
    const p = project(pt);
    if (!p.visible) {
      prev = undefined;
      continue;
    }
    if (prev && p.x === prev.x && p.y === prev.y) continue;
    d += (prev ? "L" : "M") + p.x + " " + p.y;
    prev = p;
  }
  return d;
}

// Join overlapping screen labels, never the roads or their access points.
// A return to the same address keeps both the departure and arrival glyphs.
function badges(centres: Pixel[], width: number, height: number, rects: number[][]) {
  const groups = centres.flatMap(({ x, y, visible }, i) =>
    visible && x >= 0 && x <= width && y >= 0 && y <= height ? [[i]] : []);
  const centre = (indices: number[], key: "x" | "y", edge: number, max: number) => {
    const mid = indices.reduce((n, i) => n + centres[i][key], 0) / indices.length;
    return Math.round(Math.min(max - edge, Math.max(edge, mid)));
  };
  const pos = (g: number[]) => ({
    x: centre(g, "x", 12 * g.length + 3, width), y: centre(g, "y", 16, height),
  });
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const a = pos(groups[i]), b = pos(groups[j]);
      if (Math.abs(a.y - b.y) > 28 ||
          Math.abs(a.x - b.x) > 12 * (groups[i].length + groups[j].length) + 5) continue;
      groups[i].push(...groups.splice(j, 1)[0]);
      groups[i].sort((a, b) => a - b);
      // At most three pins. A merged pair can also cover the third one.
      i = -1;
      break;
    }
  }
  return groups.map(g => {
    const { x, y } = pos(g), half = g.length * 12 + 2;
    rects.push([x - half, y - 14, x + half, y + 14]);
    return `<g data-stop-label="${g.join("")}" transform="translate(${x} ${y})">
      <rect x="-${half}" y="-14" width="${half * 2}" height="28" rx="14" fill="white"/>
      ${g.map((id, i) => `<g data-stop-pin="${["from","stop","to"][id]}" transform="translate(${24*i-12*(g.length-1)} 0)">
        <circle r="11.5" fill="${stopPins[id]}"/><text class="end" text-anchor="middle" y="4">${["発","寄","着"][id]}</text></g>`).join("")}</g>`;
  }).join("");
}

export function stopInk(
  trip: DisplayRoute, project: Project, rects: number[][], width: number, height: number,
) {
  if (!trip.stopover || trip.legs.length !== 2) return "";
  const [first, last] = trip.legs;
  const lines = [road(first.path, project), road(last.path, project)];
  const labels = badges([trip.from, trip.stopover.point, trip.to].map(project), width, height, rects);
  // Hollow dots indicate the ends of the routed paths. The requested
  // stop, the snapped ends and a separate departure may all differ.
  const dots = trip.legs.map(({ path }, i) =>
    [path[0], path.at(-1)!].map(point => {
      const { x, y, visible } = project(point);
      if (!visible || x < 0 || y < 0 || x > width || y > height) return "";
      rects.push([x - 7, y - 7, x + 7, y + 7]);
      return `<circle cx="${x}" cy="${y}" r="4.5" fill="white" stroke="${stopLines[i]}" stroke-width="2.5"/>`;
    }).join(""),
  ).join("");
  // Halos come first. A solid halo immediately below the dashed return
  // would otherwise cover the outward stroke wherever the routes coincide.
  return `<g id="footpath" fill="none" stroke-linejoin="round" stroke-linecap="round">
    ${lines.map(d => `<path d="${d}" stroke="white" stroke-width="9"/>`).join("")}
    ${lines.map((d, i) => `<path data-stop-line="${i}" d="${d}" stroke="${stopLines[i]}" stroke-width="5"${i ? ' stroke-dasharray="8 11"' : ""}/>`).join("")}</g>${dots}${labels}`;
}
