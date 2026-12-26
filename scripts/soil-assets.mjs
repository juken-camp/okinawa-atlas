// Pack four CC0 surfaces for a single look-up of albedo*AO and a second
// look-up of tangent-space XY and roughness. Rebuild with ImageMagick 6+.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const cache = resolve(process.argv[2] || "/tmp/soils");
mkdirSync(cache, { recursive: true });
const base = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k";
const atlas = [
  "concrete_floor_damaged_01",
  "gravel_ground_01",
  "leafy_grass",
  "grass_path_3",
];
const file = (n, k) => resolve(cache, n + "-" + k + ".jpg");
for (const n of atlas) {
  for (const k of ["diff", "nor_gl", "arm"]) {
    const target = file(n, k);
    if (!existsSync(target))
      execFileSync("curl", [
        "-fsSL",
        base + "/" + n + "/" + n + "_" + k + "_1k.jpg",
        "-o",
        target,
      ]);
  }
  const channel = (map, ch) => [
    "(",
    file(n, map),
    "-channel",
    ch,
    "-separate",
    "+channel",
    ")",
  ];
  execFileSync("convert", [
    file(n, "diff"),
    ...channel("arm", "R"),
    "-compose",
    "multiply",
    "-composite",
    resolve(cache, n + "-ao.png"),
  ]);
  execFileSync("convert", [
    ...channel("nor_gl", "R"),
    ...channel("nor_gl", "G"),
    ...channel("arm", "G"),
    "-set",
    "colorspace",
    "sRGB",
    "-combine",
    resolve(cache, n + "-n.png"),
  ]);
}
for (const [kind, dst] of [
  ["ao", "soil"],
  ["n", "soil-normal"],
]) {
  execFileSync("montage", [
    ...atlas.map((n) => resolve(cache, n + "-" + kind + ".png")),
    "-tile",
    "2x2",
    "-geometry",
    "384x384+0+0",
    "-quality",
    kind === "ao" ? "91" : "94",
    "public/street/" + dst + ".webp",
  ]);
}
