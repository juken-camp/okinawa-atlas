import * as T from "three";
import { Batch } from "./palm";
import { shadeModel } from "./block-light.ts";
import type { StopSite } from "./stop-placements.ts";
import type { Footing } from "./footing.ts";

// Small enamel arch in the style seen e.g. in Urasoe and Ishigaki.
// Both faces display a real local stop name. No operator, route number,
// direction, operating status or invented timetable.
const size = 240,
  height = 672,
  pad = 8;
const tile = size + 2 * pad;

type V = [number, number, number];
type Mount = StopSite & Footing;

function paint(c: CanvasRenderingContext2D, name: string) {
  const shine = c.createLinearGradient(0, 0, size, 85);
  for (const [p, col] of [
    [0, "#877959"],
    [0.04, "#cfc8a7"],
    [0.21, "#edead7"],
    [0.76, "#e1e0d3"],
    [1, "#afac94"],
  ] as const)
    shine.addColorStop(p, col);
  c.fillStyle = shine;
  c.fillRect(-pad, -pad, tile, height + 2 * pad);
  c.fillStyle = "#8e2c1d";
  c.font = "bold 19px sans-serif";
  c.textAlign = "center";
  c.fillText("BUS STOP", 120, 93);
  c.fillStyle = "#173552";
  c.beginPath();
  c.roundRect(98, 29, 44, 39, 7);
  c.fill();
  c.fillRect(102, 65, 6, 7);
  c.fillRect(132, 65, 6, 7);
  c.fillStyle = "#efeede";
  c.fillRect(103, 39, 34, 15);
  c.fillRect(106, 33, 28, 3);
  c.fillRect(103, 59, 6, 4);
  c.fillRect(131, 59, 6, 4);
  c.fillStyle = "#161e28";
  const parts = Array.from(name),
    len = parts.length;
  const family = '"Hiragino Kaku Gothic ProN","Noto Sans CJK JP",sans-serif';
  c.font = `800 ${Math.min(52, Math.max(24, Math.round(226 / len)))}px ${family}`;
  if (len <= 9) c.fillText(name, 120, 153, 208);
  else {
    const n = Math.ceil(len / 2);
    c.fillText(parts.slice(0, n).join(""), 120, 130, 208);
    c.fillText(parts.slice(n).join(""), 120, 162, 208);
  }
  c.fillStyle = "#9b957d";
  c.fillRect(5, 185, 230, 4);
  // Blank weatherproof plate. Vertical ribs, rubber seal, two retaining
  // clips and screw heads catch the sun without suggesting service data.
  c.fillStyle = "#777560";
  c.fillRect(14, 205, 212, 395);
  const plate = c.createLinearGradient(14, 205, 218, 590);
  plate.addColorStop(0, "#a9aba4");
  plate.addColorStop(0.43, "#c8cbc5");
  plate.addColorStop(0.435, "#bdbfb7");
  plate.addColorStop(1, "#a5a7a6");
  c.fillStyle = plate;
  c.fillRect(16, 208, 208, 388);
  c.fillStyle = "#3e4237";
  c.fillRect(24, 222, 192, 7);
  c.fillRect(24, 574, 192, 8);
  c.fillStyle = "#e2e1d5";
  c.fillRect(24, 218, 192, 7);
  c.fillRect(24, 572, 192, 5);
  for (const x of [17, 223]) {
    for (const y of [128, 178, 639]) {
      c.fillStyle = "#656353";
      c.beginPath();
      c.arc(x, y, 4, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#ebe8d5";
      c.fillRect(x - 2, y - 2, 4, 2);
    }
  }
  for (let i = 1; i < 200; i++) {
    const x = (i * 127) % size,
      y = (i * i * 17) % height;
    c.fillStyle = "rgba(85,44,30,0.085)";
    c.fillRect(x, y, i % 3, 1 + (i % 14));
  }
}

export function stopSigns() {
  let atlas: T.CanvasTexture | undefined;
  let last = "";
  function chart(names: string[]) {
    const key = JSON.stringify(names);
    if (atlas && key === last) return atlas;
    const image = document.createElement("canvas");
    image.width = tile * names.length;
    image.height = height + 2 * pad;
    const ctx = image.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, image.width, image.height);
    names.forEach((name, i) => {
      ctx.save();
      ctx.translate(i * tile + pad, pad);
      paint(ctx, name);
      ctx.restore();
    });
    atlas?.dispose();
    last = key;
    atlas = new T.CanvasTexture(image);
    atlas.colorSpace = T.SRGBColorSpace;
    atlas.anisotropy = 2;
    return atlas;
  }

  function mount(
    sites: Mount[],
    group: T.Group,
    trim: Batch,
    shade: T.MeshBasicMaterial,
  ) {
    if (!sites.length) return;
    const names = [...new Set(sites.map((p) => p.name))].sort();
    const map = chart(names);
    if (!map) return;
    const body = new Batch(),
      footShade = new Batch(),
      radius = 0.229,
      bottom = 0.553,
      top = 1.836;
    const center = top - radius;
    for (const p of sites) {
      // Local X across the shoulder, Z against approaching traffic.
      const at = (x: number, h: number, z: number): V => {
        const a = -p.dz * x - p.dx * z,
          b = p.dx * x - p.dz * z;
        return [
          p.x + a,
          p.y + h + (h <= 0.13 ? p.slopeX * a + p.slopeZ * b : 0),
          p.z + b,
        ];
      };
      const yaw = Math.atan2(-p.dx, -p.dz);
      const box = (
        x: number,
        h: number,
        z: number,
        w: number,
        v: number,
        d: number,
        col: number,
      ) => {
        const [a, y, b] = at(x, h, z);
        trim.box(a, y, b, w, v, d, col, yaw);
      };
      // Slightly buried footing, plated hinges, anchors and chipped paint.
      footShade.quad(
        at(-0.57, 0.008, 0.324),
        at(0.57, 0.008, 0.324),
        at(0.57, 0.008, -0.324),
        at(-0.57, 0.008, -0.324),
        0xffffff,
      );
      box(0, 0.002, 0, 0.548, 0.066, 0.301, 0x635649);
      box(0, 0.052, 0, 0.56, 0.102, 0.31, 0x837d71);
      box(0, 0.105, 0, 0.54, 0.037, 0.293, 0xb6b1a6);
      box(0, 0.131, 0, 0.488, 0.03, 0.117, 0x716958);
      for (const side of [-1, 1]) {
        box(side * 0.228, 0.35, 0, 0.035, 0.457, 0.044, 0xd2941c);
        box(side * 0.228, 0.167, 0, 0.039, 0.078, 0.049, 0x925627);
        box(side * 0.167, 0.159, 0, 0.026, 0.028, 0.027, 0x615d51);
      }
      box(0, bottom, 0, 0.47, 0.028, 0.04, 0xa97913);
      const slot = names.indexOf(p.name) * tile + pad;
      const u = (x: number) =>
        (slot + (x / (2 * radius) + 0.5) * size) / map.image.width;
      const v = (y: number) =>
        1 - (pad + ((top - y) / (top - bottom)) * height) / map.image.height;
      const cap = (side: number, x: number, y: number): V =>
        at(side * x, y, side * 0.016);
      const rim: [[number, number], [number, number]][] = [];
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const a = (i * Math.PI) / steps;
        rim.push([
          [radius * Math.cos(a), center + radius * Math.sin(a)],
          [
            (radius + 0.022) * Math.cos(a),
            center + (radius + 0.022) * Math.sin(a),
          ],
        ]);
      }
      // Counter-clockwise contour with a raised return on both faces.
      rim.unshift([
        [radius, bottom],
        [radius + 0.022, bottom],
      ]);
      rim.push([
        [-radius, bottom],
        [-radius - 0.022, bottom],
      ]);
      for (const side of [-1, 1]) {
        for (let i = 1; i < rim.length; i++) {
          const [[x, y], [X, Y]] = rim[i - 1],
            [[a, b], [A, B]] = rim[i];
          body.tri(
            cap(side, 0, bottom),
            cap(side, x, y),
            cap(side, a, b),
            0xffffff,
            [u(0), v(bottom), u(x), v(y), u(a), v(b)],
          );
          trim.quad(
            at(side * x, y, side * 0.029),
            at(side * X, Y, side * 0.029),
            at(side * A, B, side * 0.029),
            at(side * a, b, side * 0.029),
            0xe6a01c,
          );
          trim.quad(
            at(side * x, y, side * 0.016),
            at(side * x, y, side * 0.029),
            at(side * a, b, side * 0.029),
            at(side * a, b, side * 0.016),
            0x9f6e1d,
          );
          if (side > 0)
            trim.quad(
              at(X, Y, 0.029),
              at(X, Y, -0.029),
              at(A, B, -0.029),
              at(A, B, 0.029),
              0xc58b19,
            );
        }
      }
    }
    const ambient = shade.clone();
    ambient.opacity = 0.82;
    const contact = footShade.mesh(ambient, group, false);
    if (contact) contact.renderOrder = 12;
    const enamel = new T.MeshStandardMaterial({
      map,
      roughness: 0.48,
      metalness: 0.13,
    });
    shadeModel(enamel);
    return body.mesh(enamel, group);
  }
  return {
    mount,
    dispose() {
      atlas?.dispose();
      atlas = undefined;
      last = "";
    },
  };
}
