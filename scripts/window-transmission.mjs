// Manufacture a *material channel*. WebP carries this losslessly next to
// the original, untouched VP8 colour bitstream. A=255 means opaque, clear
// glazing approaches 127, and small light bulbs are below 64. Non-zero
// alpha avoids destroying colour in decoders that premultiply the pixels.
// Regenerate with Node + ImageMagick / libwebp. No encoder in the app.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

export const surfaces = {
  facades: [
    1024,
    "20fef9235678dbefe1c891074ecb906ac38c35938165eaef8ba289b018e0bd5b",
  ],
  entrances: [
    1254,
    "7697b1a50aefa619a17d1387fef5d0f56c34aa496c8d32cc29d3cd47d87d1a31",
  ],
};

export function transmission(name, rgb) {
  const size = surfaces[name][0];
  const scale = name === "entrances" ? size / 900 : 1;
  const plane = Buffer.alloc(size * size, 255);
  function rect(left, top, right, bottom, amount = 1) {
    const [l, t, r, b] = [left, top, right, bottom].map((x) =>
      Math.round(x * scale),
    );
    const value = 255 - Math.round(128 * amount);
    for (let y = t; y < b; y++) plane.fill(value, y * size + l, y * size + r);
  }
  const blank = (l, t, r, b) => rect(l, t, r, b, 0);
  // Search only the planted strips, not the entire wall. Local chroma
  // separates individual leaves, dark twigs and red blooms from the glazing.
  // Quantising the silhouette also keeps the lossless auxiliary plane small.
  function planter(x, y, w, h) {
    if (!rgb) return;
    const lo = Math.max(0, Math.round((x - w - 3) * scale));
    const hi = Math.min(size, Math.round((x + w + 3) * scale));
    const top = Math.round((y - h - 3) * scale);
    const bottom = Math.round((y + h + 3) * scale);
    for (let j = top; j < bottom; j++)
      for (let i = lo; i < hi; i++) {
        const at = i + j * size;
        if (plane[at] === 255) continue;
        const k = at * 3;
        const r = rgb[k],
          g = rgb[k + 1],
          b = rgb[k + 2];
        const leaf = Math.max(g - b - 1, r - b - 4, 26 - Math.max(r, g, b));
        if (leaf > 10) plane[at] = 255;
        else if (leaf > 0) plane[at] = 214;
      }
  }
  function oval(x, y, w, h, k) {
    for (let i = -h; i < h; i++) {
      const r = w * Math.sqrt(1 - ((i + 0.5) / h) ** 2);
      rect(x - r, y + i, x + r, y + i + 1, k);
    }
  }
  if (name === "facades") {
    // RC apartments, complete frame and both leaves per door. Thin
    // railings, sashes, flower pots and both condenser casings stay opaque.
    for (const [x, m, r, y, b] of [
      [53, 109, 166, 101, 219],
      [207, 263, 318, 101, 219],
      [359, 415, 469, 101, 219],
      [53, 109, 166, 331, 465],
      [209, 263, 319, 331, 465],
      [359, 415, 469, 331, 465],
      [553, 612, 668, 94, 185],
      [714, 772, 830, 94, 185],
      [878, 934, 991, 94, 185],
      [553, 612, 667, 328, 433],
      [714, 772, 830, 328, 433],
      [878, 934, 991, 328, 433],
    ]) {
      rect(x, y, m - 2, b, 0.83);
      rect(m + 2, y, r, b, 0.94);
      const rail =
        (x > 512 ? 166 : 168) + (y > 220 ? (x > 512 ? 245 : 247) : 0);
      blank(x, rail - 2, r, rail + 4);
      blank(x, rail + 11, r, rail + 16);
      for (let f = x + 4; f < r; f += 10.4) blank(f - 1, rail, f + 1, b);
    }
    blank(166, 310, 221, 350);
    blank(429, 54, 487, 107);
    for (const p of [
      [63, 175, 33, 47],
      [451, 222, 35, 27],
      [68, 399, 41, 45],
      [295, 426, 37, 35],
      [564, 148, 30, 37],
      [743, 142, 32, 44],
      [777, 144, 22, 26],
      [962, 155, 36, 36],
      [575, 406, 31, 34],
      [742, 397, 28, 43],
      [950, 428, 37, 30],
    ])
      planter(...p);
    // Office curtain walls. Leave transoms, concrete, ACs and frames dark.
    for (const off of [0, 253])
      for (const [l, m, r] of [
        [40, 99, 158],
        [205, 260, 317],
        [363, 419, 477],
      ]) {
        rect(l, 599 + off, m - 2, 702 + off, 0.74);
        rect(m + 3, 599 + off, r, 702 + off, 0.95);
      }
    for (const off of [0, 246])
      for (const [l, m, r] of [
        [537, 602, 668],
        [707, 771, 835],
        [875, 939, 1004],
      ]) {
        rect(l, 558 + off, m - 2, 738 + off, 0.79);
        rect(m + 3, 558 + off, r, 738 + off, 0.93);
        blank(l, 597 + off, r, 602 + off);
      }
    planter(757, 695, 36, 45);
    planter(753, 937, 35, 41);
  } else {
    // Canopied shop. Keep posters and the opaque part of the awning dark.
    for (const [x, r] of [
      [54, 194],
      [202, 302],
      [317, 379],
      [386, 442],
      [456, 511],
      [519, 580],
      [596, 696],
      [704, 847],
    ])
      rect(x, 74, r, 210, 0.87);
    for (const p of [
      [111, 152, 144, 211],
      [147, 117, 191, 184],
      [206, 130, 249, 168],
      [398, 117, 435, 169],
      [464, 121, 503, 169],
      [760, 107, 817, 182],
    ])
      blank(...p);
    planter(127, 136, 42, 37);
    planter(617, 165, 23, 36);
    for (const [x, y] of [
      [346, 106],
      [412, 105],
      [555, 105],
      [623, 106],
      [642, 98],
      [652, 91],
    ])
      oval(x, y, 9, 2, 1.56);
    // Mail boxes, hedge and gates are outside the lobby. Recessed downlight.
    rect(399, 294, 438, 427, 0.69);
    rect(460, 294, 501, 427, 0.72);
    oval(445, 265, 7, 2, 1.64);
    // Red-tile veranda, timber leaves, pendant lights and plants.
    for (const [x, r] of [
      [146, 199],
      [206, 255],
      [261, 295],
      [324, 363],
      [383, 420],
      [439, 473],
      [490, 525],
      [603, 640],
      [647, 691],
      [701, 747],
      [753, 788],
    ])
      rect(x, 527, r, x >= 324 && x < 480 ? 658 : x < 300 ? 623 : 631, 0.84);
    for (const p of [
      [160, 607, 28, 18],
      [189, 588, 18, 23],
      [522, 552, 22, 30],
      [514, 615, 28, 27],
      [625, 536, 25, 32],
      [778, 533, 18, 29],
    ])
      planter(...p);
    for (const x of [231, 669]) oval(x, 545, 16, 4, 1.6);
    // Clear office lobby, no light on aluminium columns or spandrels.
    for (const [l, r] of [
      [31, 76],
      [85, 168],
      [178, 267],
      [325, 371],
      [385, 442],
      [460, 513],
      [528, 573],
      [633, 727],
      [736, 827],
      [834, 869],
    ]) {
      const middle = l > 300 && l < 600;
      rect(l, middle ? 761 : 731, r, middle ? 886 : 846, 0.8);
    }
    planter(242, 807, 29, 44);
    planter(674, 817, 43, 51);
  }
  return plane;
}

function chunks(file) {
  assert.equal(file.toString("ascii", 8, 12), "WEBP");
  assert.equal(file.readUInt32LE(4) + 8, file.length);
  const result = new Map();
  for (let i = 12; i < file.length;) {
    const n = file.readUInt32LE(i + 4);
    const end = i + 8 + n + (n % 2);
    assert.ok(end <= file.length);
    result.set(file.toString("ascii", i, i + 4), file.subarray(i, end));
    i = end;
  }
  return result;
}
function container(...chunks) {
  const file = Buffer.concat([Buffer.from("RIFF    WEBP"), ...chunks]);
  file.writeUInt32LE(file.length - 8, 4);
  return file;
}
export function verifyImage(file, name) {
  const parts = chunks(file);
  const vp8 = parts.get("VP8 ");
  assert.ok(vp8);
  const [w, sha] = surfaces[name];
  assert.equal(createHash("sha256").update(container(vp8)).digest("hex"), sha);
  const header = parts.get("VP8X");
  if (header) {
    assert.equal(header.readUIntLE(12, 3) + 1, w);
    assert.equal(header.readUIntLE(15, 3) + 1, w);
    assert.equal(header[8], 16);
  }
  return parts;
}
function pack(name) {
  const path = new URL("../public/" + name + ".webp", import.meta.url);
  const before = readFileSync(path);
  const vp8 = verifyImage(before, name).get("VP8 ");
  const size = surfaces[name][0];
  const rgb = execFileSync("convert", ["webp:-", "-depth", "8", "rgb:-"], {
    input: container(vp8),
    maxBuffer: size * size * 3 + 512,
  });
  assert.equal(rgb.length, size * size * 3);
  const alpha = transmission(name, rgb);
  const rgba = Buffer.alloc(size * size * 4);
  for (let i = 0; i < alpha.length; i++) rgba[4 * i + 3] = alpha[i];
  const encoded = execFileSync(
    "convert",
    [
      "-size",
      size + "x" + size,
      "-depth",
      "8",
      "rgba:-",
      "-quality",
      "74",
      "-define",
      "webp:alpha-quality=100",
      "webp:-",
    ],
    { input: rgba },
  );
  const out = chunks(encoded);
  const file = container(out.get("VP8X"), out.get("ALPH"), vp8);
  verifyImage(file, name);
  const unpack = execFileSync(
    "convert",
    ["webp:-", "-alpha", "extract", "-depth", "8", "gray:-"],
    { input: file, maxBuffer: alpha.length + 512 },
  );
  assert.ok(unpack.equals(alpha));
  if (!file.equals(before)) writeFileSync(path, file);
  console.log(
    name,
    file.length,
    "material bytes",
    file.length - vp8.length - 12,
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const name of Object.keys(surfaces)) pack(name);
