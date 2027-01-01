import * as T from "three";
import { streetImage } from "./drive-assets";
import { displayPane, roomFor, serviceRoom } from "./shop-interior";
import { Batch } from "./palm";
import { night } from "./light";
import { lanterns, lanternPaper } from "./lanterns";
import type { produce } from "./produce";
import type { StoreForm } from "./storefront-plan";
import { headerUV, lightbox, shopGlass } from "./store-signs";
import { storeKinds } from "./store-survey";
import {
  projectingSign,
  signFace,
  sleeveUV,
  upperSign,
} from "./projecting-sign";

type V = [number, number, number];
type Place = (x: number, y: number, z: number) => V;
type Stock = Awaited<ReturnType<typeof produce>>["arrange"];
let paper: T.Texture | undefined;

export function shopfronts(
  doors: T.Texture,
  group: T.Group,
  trim: Batch,
  stock: Stock,
  boundary: (a: V, b: V) => void,
  floor: (x: number, z: number) => number,
  redraw: () => void,
) {
  const rooms: number[] = [];
  let hasRooms = false;
  const glass = new Batch(),
    sign = new Batch();
  let lantern: ReturnType<typeof lanterns> | undefined;
  const counts = new Map<string, number>();
  let sleeves = 0,
    highSigns = 0;
  function fit(
    pos: Place,
    angle: number,
    f: StoreForm,
    available: (x: number, z: number, bottom: number) => boolean,
  ) {
    const { span, h, band, shade, beam, offset, inset, kind, timber, colour } =
      f;
    const l = offset - inset / 2,
      r = offset + inset / 2;
    const half = span * 0.5;
    // Fit the threshold to this actual strip of ground, including the
    // outer lip. Drop the skirt into the ground instead of floating it.
    let low = Infinity,
      high = -Infinity;
    for (const u of [-half, l, offset, r, half]) {
      const [x, y, z] = pos(u, 0, 0.285);
      const base = floor(x, z) - y;
      low = Math.min(low, base);
      high = Math.max(high, base);
    }
    if (
      !Number.isFinite(low + high) ||
      high - low > 0.56 ||
      high > 0.56 ||
      low < -0.58
    )
      return false;
    const sill = high + 0.079;
    const lintel = h - band;
    if (lintel - sill < 1.99) return false;
    const metal = timber ? 0x48382c : f.paint === 1 ? 0x878983 : 0xc0bfaf;
    const surround = timber ? 0x695044 : f.paint === 1 ? 0xb1aea4 : 0xded8c8;
    const box = (
      x: number,
      y: number,
      z: number,
      w: number,
      height: number,
      d: number,
      c: number,
    ) => {
      trim.box(...pos(x, y, z), w, height, d, c, angle);
    };
    // Reveal, aluminium sill and head track. Every detail is in metres.
    box(
      offset,
      (sill + low - 0.23) / 2,
      0.16,
      inset + 0.1,
      sill - low + 0.23,
      0.35,
      0x817e74,
    );
    box(offset, sill, 0.185, inset + 0.1, 0.068, 0.407, 0xbcb6a7);
    box(
      offset,
      (sill + lintel) * 0.5,
      0.053,
      inset + 0.045,
      lintel - sill,
      0.11,
      0x3a3b39,
    );
    const doorTop = Math.min(lintel - 0.04, sill + 2.24);
    const shadeEdge = Math.max(0.19, beam - 0.09);
    const pad = timber ? 0.112 : 0.083;
    const glassWidth = inset - 0.09;
    const center = offset;
    const recess = Math.min(0.54, (beam + 0.17) * 0.51);
    const frameY = (lintel + sill) * 0.5;
    for (const u of [l, r]) {
      box(
        u,
        frameY,
        recess * 0.52 - 0.093,
        pad,
        lintel - sill,
        recess + 0.186,
        metal,
      );
    }
    const u0 = Math.max(0.018, 0.5 - (0.5 * glassWidth) / 9.65);
    const v0 = 0.75 - 0.25 * f.glass;
    const vTop = f.glass === 3 ? 0.222 : f.glass === 0 ? 0.196 : 0.192;
    const toU = (x: number) => u0 + ((x - l) * (1 - 2 * u0)) / inset;
    const room = roomFor(kind);
    if (room) hasRooms = true;
    const interior = room ? room + (f.paint + 1) * 0.249 : serviceRoom(kind, f.seed);
    const show = (a: number, b: number, k: number) => {
      displayPane(
        rooms,
        a - offset,
        b - offset,
        doorTop - sill,
        inset / 2,
        k < 0.2,
        interior,
      );
      glass.quad(
        pos(a, sill + 0.035, k),
        pos(b, sill + 0.035, k),
        pos(b, doorTop, k),
        pos(a, doorTop, k),
        f.paint === 1 ? 0xe1edf3 : 0xfff9ef,
        toU(a),
        v0 + 0.014,
        toU(b),
        v0 + vTop,
      );
    };
    const door = Math.min(0.968, inset * 0.239);
    const bays = Math.max(1, Math.round((inset * 0.5 - door) / 1.44));
    for (const side of [-1, 1]) {
      const a = center + side * door,
        b = side > 0 ? r : l;
      show(Math.min(a, b), Math.max(a, b), 0.209);
      show(Math.min(a, center), Math.max(a, center), 0.14);
      for (let i = 0; i < bays; i++) {
        const x = a + ((b - a) * i) / bays;
        box(
          x,
          frameY,
          0.2,
          i === 0 ? 0.088 : 0.047,
          lintel - sill,
          0.106,
          metal,
        );
      }
      box(
        center + side * 0.104,
        sill + 1.01,
        0.219,
        0.024,
        0.441,
        0.025,
        0xd9d5c8,
      );
      box(
        (a + b) / 2,
        sill + 0.69,
        0.22,
        Math.abs(b - a),
        0.017,
        0.016,
        0xd1cbba,
      );
    }
    box(center, frameY, 0.172, 0.032, lintel - sill, 0.046, metal);
    box(
      offset,
      (doorTop + lintel) * 0.5,
      0.183,
      inset,
      lintel - doorTop + 0.038,
      0.142,
      metal,
    );
    if (f.main)
      box(offset, doorTop - 0.022, 0.23, 2 * door, 0.103, 0.125, 0x5c615f);
    for (const [a, b] of [
      [-half, l],
      [r, half],
    ]) {
      if (b - a < 0.1) continue;
      box(
        (a + b) * 0.5,
        (lintel + low - 0.17) * 0.5,
        0.089,
        b - a,
        lintel - low + 0.17,
        0.228,
        surround,
      );
      box((a + b) * 0.5, sill + 0.085, 0.2, b - a, 0.19, 0.068, 0x938f85);
      // Slip a weathering skin into the existing fascia draw. UVs on
      // returns are signed metres, separate from the positive sign atlas.
      // Cafe slats are narrower than the housing panels on large shops.
      if (b - a > 0.36) {
        const planks =
          timber || (f.blinds && ["cafe", "bread", "treat"].includes(kind));
        const insetX = 0.016,
          bottom = sill + 0.18,
          cap = lintel - 0.018;
        const uvBase = planks ? -32 : -16;
        const tint = planks ? (timber ? 0x896449 : 0xae815f) : surround;
        sign.quad(
          pos(a + insetX, bottom, 0.208),
          pos(b - insetX, bottom, 0.208),
          pos(b - insetX, cap, 0.208),
          pos(a + insetX, cap, 0.208),
          tint,
          uvBase + a + insetX,
          0,
          uvBase + b - insetX,
          cap - bottom,
        );
        // Recessed vent on service panels. Blade and frame extents stay
        // within the same clearance as the door track and the fascia.
        if (!planks && b - a > 1.59) {
          const x = (a + b) / 2,
            y = cap - 0.35;
          const w = Math.min(1.3, (b - a) * 0.68);
          box(x, y, 0.216, w + 0.044, 0.404, 0.033, metal);
          box(x, y, 0.233, w, 0.36, 0.02, 0x302f2a);
          for (let i = 0; i < 5; i++)
            box(
              x,
              y - 0.142 + i * 0.071,
              0.243,
              w - 0.04,
              0.038,
              0.037,
              0x8a8d88,
            );
        }
        // A shallow menu frame only when the actual counter has space
        // beside it. Art comes from the same generated display texture.
        if (
          planks &&
          b - a > 1.56 &&
          (a === -half ? offset > 0 : offset <= 0) &&
          (kind === "cafe" || kind === "bread" || kind === "treat")
        ) {
          const xc = (a + b) / 2,
            yc = sill + 1.28;
          box(xc, yc, 0.226, 0.67, 0.91, 0.05, 0x493a30);
          box(xc, yc, 0.251, 0.616, 0.85, 0.012, 0xf0e6cd);
          const uv = kind === "cafe" ? 1 : 2;
          sign.quad(
            pos(xc - 0.287, yc - 0.39, 0.26),
            pos(xc + 0.287, yc - 0.39, 0.26),
            pos(xc + 0.287, yc + 0.39, 0.26),
            pos(xc - 0.287, yc + 0.39, 0.26),
            0xe8ddc1,
            uv + 0.145,
            -1.985,
            uv + 0.855,
            -1.015,
          );
        }
      }
    }
    // Rain canopy with drip edge, supports and a single illuminated fascia.
    const level = lintel + band * 0.5;
    box(0, level, beam * 0.5, span, band, beam, surround);
    box(0, lintel + 0.04, beam * 0.5, span + 0.04, 0.078, beam + 0.025, metal);
    box(0, h - 0.025, beam * 0.5, span + 0.04, 0.069, beam + 0.04, 0x716e64);
    box(0, lintel + 0.078, beam + 0.013, span, 0.079, 0.051, colour);
    const x =
      Math.sign(offset) *
      Math.min(Math.abs(offset), (span - f.signWidth) / 2 - 0.06);
    const sw = f.signWidth;
    const elevated = upperSign(f);
    const sleeve = projectingSign(f, high, available);
    if (elevated) {
      // Move a single large wordmark to the roof screen, using the actual
      // eaves as the limit. The canopy keeps a continuous colour band.
      highSigns++;
      const { x: cx, y: cy, width: w, height: rise } = elevated;
      const left = cx - w * 0.5,
        right = cx + w * 0.5,
        foot = cy - rise * 0.5,
        head = cy + rise * 0.5;
      const [u, v, r, t] = headerUV(kind);
      box(0, level, beam + 0.045, span, band * 0.48, 0.102, colour);
      box(0, level - band * 0.105, beam + 0.1, span, 0.027, 0.021, 0xe1d5b3);
      // Galvanised flashing, top cap and recessed return below the box.
      box(cx, cy, 0.108, w + 0.061, rise + 0.075, 0.247, metal);
      box(cx, head + 0.028, 0.129, w + 0.15, 0.056, 0.319, 0x8d928d);
      box(cx, foot - 0.03, 0.121, w + 0.135, 0.042, 0.273, 0x484f51);
      sign.quad(
        pos(left, foot, 0.238),
        pos(right, foot, 0.238),
        pos(right, head, 0.238),
        pos(left, head, 0.238),
        colour,
        u + 1,
        v,
        r + 1,
        t,
      );
    } else {
      box(x, level, beam + 0.056, sw + 0.075, band - 0.057, 0.13, metal);
      sign.quad(
        pos(x - sw / 2, lintel + 0.06, beam + 0.128),
        pos(x + sw / 2, lintel + 0.06, beam + 0.128),
        pos(x + sw / 2, h - 0.043, beam + 0.128),
        pos(x - sw / 2, h - 0.043, beam + 0.128),
        colour,
        ...headerUV(kind),
      );

      if (sleeve) {
        sleeves++;
        const { x: u, top, bottom, inner, outer, reverse } = sleeve;
        const mid = (top + bottom) * 0.5,
          reach = (inner + outer) * 0.5;
        // Two steel arms screwed to the wall, double-faced box, rolled
        // aluminium perimeter and cap. No duplicate shadow from lettering.
        for (const y of [bottom + 0.21, top - 0.21]) {
          box(u, y, 0.022, 0.195, 0.198, 0.055, 0x4a5254);
          box(u, y, inner * 0.51, 0.065, 0.074, inner + 0.055, 0x606565);
        }
        box(u, mid, reach, 0.16, top - bottom, outer - inner, metal);
        box(
          u,
          top + 0.012,
          reach,
          0.203,
          0.045,
          outer - inner + 0.04,
          0x6a706e,
        );
        box(
          u,
          bottom + 0.003,
          reach,
          0.192,
          0.042,
          outer - inner + 0.035,
          0x4c5256,
        );
        for (const z of [inner + 0.008, outer - 0.008]) {
          box(u, mid, z, 0.193, top - bottom, 0.018, 0x727773);
        }
        const uv = sleeveUV(storeKinds.indexOf(kind), reverse);
        for (const side of [1, -1] as const) {
          const { x, left, right, base, head } = signFace(sleeve, side);
          sign.quad(
            pos(x, base, left),
            pos(x, base, right),
            pos(x, head, right),
            pos(x, head, left),
            colour,
            ...uv,
          );
        }
      }
    }
    for (const side of [-1, 1]) {
      const start = side < 0 ? -half : x + sw / 2 + 0.05;
      const end = side < 0 ? x - sw / 2 - 0.05 : half;
      if (!elevated && end - start > 0.22)
        box(
          (end + start) / 2,
          level,
          beam + 0.02,
          end - start,
          band * (f.main ? 0.45 : 0.25),
          0.045,
          colour,
        );
      if (f.main)
        box(
          offset + side * (inset * 0.5 - 0.07),
          frameY,
          0.182,
          0.125,
          lintel - sill,
          0.29,
          metal,
        );
    }
    if (f.blinds) {
      const stripes = kind === "cafe" || kind === "bread" ? 13 : 1;
      const front = Math.min(shade, 0.995);
      for (let i = 0; i < stripes; i++) {
        const a = l + (inset * i) / stripes,
          b = l + (inset * (i + 1)) / stripes;
        const cloth = i % 2 === 0 ? colour : 0xeee4c8;
        trim.quad(
          pos(a, lintel - 0.19, front),
          pos(b, lintel - 0.19, front),
          pos(b, lintel + 0.012, 0.204),
          pos(a, lintel + 0.012, 0.204),
          cloth,
        );
        trim.quad(
          pos(a, lintel - 0.29, front),
          pos(b, lintel - 0.29, front),
          pos(b, lintel - 0.19, front),
          pos(a, lintel - 0.19, front),
          cloth,
        );
      }
      for (const u of [l + 0.06, r - 0.06])
        box(u, lintel - 0.194, front * 0.5, 0.028, 0.037, front, metal);
    }
    if (f.tubes) {
      lantern ??= lanterns(group, trim, night, (paper ??= lanternPaper()));
      for (const x of [l + 0.32, r - 0.32])
        lantern.place(
          pos,
          angle,
          kind === "pub" ? 0 : 1,
          x,
          Math.min(0.55, shadeEdge + 0.09),
        );
    }
    if (kind === "fruit" && inset > 4.75 && shade > 0.82) {
      const centre = offset + inset * 0.295,
        size = Math.min(1.9, inset * 0.314);
      box(centre, 0.54, 0.46, size, 0.947, 0.687, 0x865a3c);
      box(centre, 1.004, 0.46, size + 0.02, 0.039, 0.726, 0xc29965);
      stock(pos, angle, centre, size, 0.84);
      boundary(
        pos(centre - size / 2, 0, 0.85),
        pos(centre + size / 2, 0, 0.85),
      );
    }
    boundary(pos(-half, 0, 0.41), pos(half, 0, 0.41));
    counts.set(kind, 1 + (counts.get(kind) ?? 0));
    return true;
  }
  return {
    fit,
    signTypes: () => ({ sleeves, highSigns }),
    finish() {
      if (!counts.size) return "";
      lantern?.finish();
      const baked = hasRooms
        ? streetImage("street/shop-stock.webp", "#636969", redraw)
        : doors;
      // The metal casing and recess backing in the trim batch already
      // cast these silhouettes. Neither the paint nor the thin glass
      // should cast a second opaque shadow on the same opening.
      const panels = glass.mesh(shopGlass(doors, baked), group, false);
      panels?.geometry.setAttribute(
        "stockRoom",
        new T.Float32BufferAttribute(rooms, 4),
      );
      const print = sign.mesh(lightbox(baked, redraw), group, false);
      if (panels) panels.name = "shop-glazing";
      if (print) print.name = "shop-fascia";
      return [...counts]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, n]) => k + "=" + n)
        .join(",");
    },
  };
}
