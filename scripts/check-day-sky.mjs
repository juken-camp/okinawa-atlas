// Run on the standard public demo routes. Keep these small windows clear
// of the HUD, trees and buildings and only compare 960×540 ground views.
// Uses ImageMagick like the dome baker. sRGB values are display metrics.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const regions = new Map([
  ["2w-5350-sun", [400, 2, 280, 128, "那覇市"]],
  ["5w-3400-sun", [245, 2, 310, 98, "名護市"]],
  ["7c-1700-sun", [405, 2, 215, 103, "久米島町"]],
]);
const seen = new Set();
for (const dir of process.argv.slice(2)) {
  const shots = JSON.parse(readFileSync(join(dir, "stations.json")));
  for (const { name, width, height, address, eye } of shots) {
    if (!regions.has(name)) continue;
    const [x, y, w, h, town] = regions.get(name);
    assert.equal(width, 960);
    assert.equal(height, 540);
    assert.ok(address.startsWith(town) && eye?.length === 3);
    const rgb = execFileSync("convert", [
      join(dir, name + ".jpg"),
      "-crop",
      `${w}x${h}+${x}+${y}`,
      "+repage",
      "-depth",
      "8",
      "rgb:-",
    ]);
    assert.equal(rgb.length, w * h * 3);
    const l = [];
    let clipped = 0;
    for (let i = 0; i < rgb.length; i += 3) {
      if (rgb[i + 2] >= 250) clipped++;
      l.push(0.2126 * rgb[i] + 0.7152 * rgb[i + 1] + 0.0722 * rgb[i + 2]);
    }
    l.sort((a, b) => a - b);
    const val = (p) => l[Math.floor(p * l.length)];
    const spread = val(0.9) - val(0.1);
    console.log(name, {
      blue250: clipped / l.length,
      median: val(0.5),
      spread,
    });
    assert.ok(clipped / l.length < 0.06, name + " 青が飽和");
    assert.ok(
      spread > 24 && val(0.5) > 90 && val(0.5) < 232,
      name + " 空の濃淡と明るさを確認",
    );
    seen.add(name);
  }
}
assert.deepEqual(
  seen,
  new Set(regions.keys()),
  "3地点の晴天を撮影してください",
);
