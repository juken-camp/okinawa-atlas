import {
  buildings,
  type StreetRecord,
  type StreetSet,
} from "./street-source.ts";
import type { LocalView } from "./street-detail.ts";

const roofColor: Record<string, string> = {
  gsi: "#e1e7eb",
  building: "#e1e7eb",
  campus: "#dcd5bf",
  clinic: "#efcfd2",
  retail: "#e6dcd1",
  shed: "#dfe2de",
  residence: "#e2e8eb",
  workshop: "#d8e0e6",
};
const ground: Record<string, string> = {
  schoolyard: "#fff0cd",
  park: "#bee5b5",
  garden: "#d4efca",
  parking: "#e9e9e7",
  sports: "#c1e5c0",
  pool: "#98d9f0",
};
const styles: [string, number, string, string?][] = [
  ["private", 2, "#dedfde"],
  ["aisle", 2.6, "#fdfdfb", "#dbdad3"],
  ["lane", 2.7, "#fbfaf2", "#dbd9cd"],
  ["service", 3.4, "#fff", "#d4d4cc"],
  ["local", 4.8, "#fff", "#d0d0c6"],
  ["minor", 5.5, "#fff", "#d0d0c6"],
  ["tertiary", 8.5, "#fff", "#d6ccb8"],
  ["secondary", 10, "#fff1b4", "#e7c579"],
  ["primary", 12, "#ffd083", "#e6aa4b"],
  ["trunk", 14, "#ffbc76", "#e59c50"],
  ["motorway", 14, "#ff9c72", "#e4735b"],
  ["cycleway", 2.3, "#e2f2f8", "#92b9c2"],
  ["pedestrian", 4, "#fffbeb", "#d6caa4"],
  ["footway", 1.9, "#fff", "#a0bab8"],
  ["path", 1.5, "#fff", "#acc4be"],
  ["steps", 1.9, "#fff", "#967db2"],
  ["crossing", 3, "#647789"],
  ["rail", 4, "#796e95", "#fff"],
  ["mono", 4.5, "#796e95", "#fff"],
];

function trace(
  c: CanvasRenderingContext2D,
  box: LocalView,
  row: StreetRecord,
  closed = false,
) {
  const p = row.points;
  c.moveTo((p[0] - box.left) * 32, (p[1] - box.top) * 32);
  for (let i = 2; i < p.length; i += 2)
    c.lineTo((p[i] - box.left) * 32, (p[i + 1] - box.top) * 32);
  if (closed) c.closePath();
}
const metres = (top: number) =>
  40075017 / 16777216 / Math.cosh((1 - (868 + top / 256) / 1024) * Math.PI);
export function drawLots(
  c: CanvasRenderingContext2D,
  box: LocalView,
  blocks: StreetSet,
) {
  const scale = box.density / 32;
  for (const group of [ground, roofColor])
    for (const [kind, fill] of Object.entries(group)) {
      const items = blocks.get(kind);
      if (!items) continue;
      c.beginPath();
      for (const row of items) trace(c, box, row, true);
      c.fillStyle = fill;
      c.fill();
      if (
        group === roofColor ||
        kind === "sports" ||
        kind === "pool" ||
        kind === "parking"
      ) {
        c.lineWidth = Math.max(0.08, 0.85 / scale);
        c.strokeStyle =
          group === roofColor
            ? "#b6c6ce"
            : kind === "parking"
              ? "#d5d7d4"
              : "#a0cdb0";
        c.stroke();
      }
    }
}

export function drawStreetLines(
  c: CanvasRenderingContext2D,
  box: LocalView,
  blocks: StreetSet,
  pixel: number,
) {
  const m = metres(box.top);
  const unit = pixel * 32;
  const scale = box.density / 32;
  c.lineJoin = "round";
  // Draw the centreline at the recorded geometry. Width tags are rare.
  // The remaining strokes represent the class, not passable road width.
  for (const layer of [-1, 0, 1])
    for (const [kind, standard, fill, border] of styles) {
      const items = blocks.get(kind);
      if (!items) continue;
      const groups = new Map<number, StreetRecord[]>();
      for (const row of items)
        if (row.level === layer) {
          const w = Math.max(
            Math.min(32, Math.max(0.9, row.measure || standard)) / m,
            unit * (standard > 7 ? 4 : standard > 2 ? 1.8 : 1.5),
          );
          if (!groups.has(w)) groups.set(w, []);
          groups.get(w)!.push(row);
        }
      for (const [w, rows] of groups) {
        const train = kind === "mono" || kind === "rail";
        const cross = kind === "crossing";
        const stairs = kind === "steps";
        c.lineCap = cross || stairs ? "butt" : "round";
        c.beginPath();
        for (const row of rows) trace(c, box, row);
        if (layer === -1) {
          c.setLineDash([w, w * 0.8]);
          c.globalAlpha = 0.68;
        }
        if (kind === "private")
          c.setLineDash([Math.max(1.2, 3 * unit), Math.max(1.4, 4 * unit)]);
        if (border) {
          c.lineWidth = w + Math.max(layer === 1 ? 0.53 : 0.24, 1.6 / scale);
          c.strokeStyle = border;
          c.stroke();
        }
        c.lineWidth = w;
        c.strokeStyle = fill;
        c.stroke();
        if (layer === -1) {
          c.globalAlpha = 1;
          c.setLineDash([]);
        }
        if (train || cross || stairs) {
          const dash = train
            ? Math.max(2.5, 4 * unit)
            : Math.max(0.28, 1.7 * unit);
          c.lineCap = "butt";
          c.setLineDash([dash, train ? dash * 0.8 : dash]);
          c.lineWidth = w * (train ? 0.49 : stairs ? 0.96 : 0.86);
          c.strokeStyle = stairs ? "#80649f" : "#fff";
          c.stroke();
        } else if (["footway", "path", "pedestrian"].includes(kind)) {
          c.lineWidth = Math.min(w * 0.52, Math.max(0.155, 1.25 * unit));
          c.strokeStyle = "#538e86";
          const dash = Math.max(1.1, 3 * unit);
          c.setLineDash([dash, dash]);
          c.stroke();
        }
        c.setLineDash([]);
      }
    }
  // All three colours are displayed as a map pictogram. No signal phase or crossing priority
  // is inferred from point tags. Thin overlapping approaches at junctions.
  const used: [number, number][] = [];
  const u = unit;
  for (const kind of ["signals", "railCross", "cross"]) {
    if (pixel > 0.014 || (kind === "cross" && pixel > 0.009)) continue;
    for (const row of blocks.get(kind) ?? []) {
      const x = (row.points[0] - box.left) * 32,
        y = (row.points[1] - box.top) * 32;
      if (used.some(([a, b]) => (x - a) ** 2 + (y - b) ** 2 < (18 * u) ** 2))
        continue;
      used.push([x, y]);
      c.save();
      c.translate(x, y);
      c.scale(u, u);
      c.beginPath();
      const signal = kind === "signals";
      const width = signal ? 9 : 6;
      if (c.roundRect)
        c.roundRect(-width, -4.8, 2 * width, 9.6, signal ? 4 : 2);
      else c.rect(-width, -4.8, 2 * width, 9.6);
      c.fillStyle = signal ? "#264659" : "#526b7e";
      c.fill();
      c.strokeStyle = "#fff";
      c.lineWidth = 1.7;
      c.stroke();
      c.fillStyle = "#fff";
      for (const pos of [-1, 0, 1]) {
        if (signal) {
          c.fillStyle = ["#38e6cd", "#ffda65", "#ff788a"][1 + pos];
          c.beginPath();
          c.arc(5.15 * pos, 0, 2.04, 0, Math.PI * 2);
          c.fill();
        } else c.fillRect(pos * 3 - 0.8, -2.9, 1.6, 5.8);
      }
      c.restore();
    }
  }
}

// Positive measure = OSM height in metres. Negative = number of storeys.
// Untagged footprints use a restrained low-rise estimate for orientation.
export function streetBuildings(box: LocalView, data: StreetSet) {
  const rows: number[][] = [];
  let measured = 0,
    levels = 0,
    gsi = 0;
  for (const kind of buildings)
    for (const row of data.get(kind) ?? []) {
      const { points: p, measure } = row;
      const shape = [0];
      let area = 0;
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length;
        area += (p[j] - p[i]) * (p[j + 1] + p[i + 1] - 2 * box.top);
        shape.push((p[i] - box.left) * 128, (p[i + 1] - box.top) * 128);
      }
      const footprint = (Math.abs(area) / 2) * (metres(box.top) * 32) ** 2;
      if (footprint < 5) continue;
      if (kind === "gsi") gsi++;
      if (measure > 0) measured++;
      if (measure < 0) levels++;
      const estimate =
        kind === "shed"
          ? 3
          : kind === "campus"
            ? 10
            : footprint < 75
              ? 3.25
              : footprint < 300
                ? 6.5
                : 9;
      const display = kind === "gsi" ? (row.gsiEstimate ?? estimate) : estimate;
      shape[0] =
        measure > 0 ? measure : measure < 0 ? -measure * 3.25 : display;
      rows.push(shape);
    }
  return { rows, measured, levels, gsi };
}
