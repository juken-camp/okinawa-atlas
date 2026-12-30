// Offline wall-to-floor calibration. Uses the same measured footprints,
// front, height, pitch and layout as the general street renderer. This is
// a count of *modelled* storeys, not of surveyed or visible balconies.
import { gunzipSync } from "node:zlib";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { attachFinishes, readFinishes } from "../drive/roof-finish.ts";
import { regionalHeight } from "../drive/settlements.ts";
import { roofPlan } from "../drive/roof-pitch.ts";
import {
  appearance,
  attachSurvey,
  combine,
  markSurvey,
} from "../drive/frontage.ts";
import { buildingSeed, elevation, shellHeight } from "../drive/elevations.ts";
import {
  galleryType,
  bandAboveBase,
  bandThickness,
} from "../drive/gallery-plan.ts";
import { gallery } from "../drive/gallery.ts";
import survey from "../drive/settlements.json" with { type: "json" };
import finish from "../drive/roof-finish.json" with { type: "json" };

const read = (folder, key) =>
  gunzipSync(readFileSync(`public/${folder}/${key}.bin`));
const data = (folder, key) => JSON.parse(read(folder, key));
const result = {
  cells: 0,
  footprints: 0,
  fitted: 0,
  plateau: 0,
  gsi: 0,
  pitched: 0,
  storeys: 0,
  types: [0, 0, 0],
  maxRiseError: 0,
  maxProjection: 0,
  maxTriangles: 0,
};
const vertices = new Array(3);
for (const name of readdirSync("public/blocks").sort()) {
  if (!name.endsWith(".bin")) continue;
  const key = name.slice(0, -4);
  const base = data("blocks", key),
    extra = data("frontage", key);
  const local = survey[key]
    ? attachSurvey(Uint8Array.from(read("settlements", key)).buffer, key)
    : [];
  markSurvey(key, base);
  const all = combine(base, extra, key).concat(local);
  if (finish[key]) {
    const row = readFinishes(key, data("roof-finish", key));
    [base, extra[1], local].forEach((x, i) => attachFinishes(row, i, x));
  }
  let any = false;
  for (const b of all) {
    result.footprints++;
    const seed = buildingSeed(b),
      style = appearance(b, seed),
      h = shellHeight(regionalHeight(b));
    const pitch = roofPlan(b),
      total = h - (pitch?.rise ?? 0);
    const lengths = [];
    for (let i = 1; i < b.length; i += 2) {
      const j = i + 2 < b.length ? i + 2 : 1;
      lengths.push((Math.hypot(b[i] - b[j], b[i + 1] - b[j + 1]) * 69) / 128);
    }
    const longest = lengths.indexOf(Math.max(...lengths));
    let fitted = false;
    for (let i = 0; i < lengths.length; i++) {
      const w = lengths[i];
      const wall = elevation(style, seed, i, w, h);
      const kind = galleryType(style, wall, seed, i, longest, w, total);
      if (!kind) continue;
      assert.ok(!style.schoolArea && style.family >= 2 && !style.industrial);
      assert.equal(wall.slabStep, 1);
      let n = 0;
      gallery(w, wall, kind, seed, (x, y, z) => {
        assert.ok(
          x >= 0 &&
            x <= w &&
            y >= 0 &&
            y <= 1.1 &&
            z >= 0 &&
            z <= wall.projection,
        );
        vertices[n % 3] = [x, y, z];
        n++;
        result.maxProjection = Math.max(z, result.maxProjection);
        if (n % 3 === 0) {
          const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = vertices;
          const a = bx - ax,
            c = by - ay,
            d = bz - az,
            e = cx - ax,
            f = cy - ay,
            g = cz - az;
          assert.ok(
            Math.hypot(c * g - d * f, d * e - a * g, a * f - c * e) > 1e-6,
          );
        }
      });
      assert.equal(n % 3, 0);
      result.maxTriangles = Math.max(result.maxTriangles, n / 3);
      const step = total / wall.stories;
      for (let floor = 1; floor < wall.stories; floor++) {
        const sill = bandAboveBase(total, wall.stories, floor) / 69;
        const top = sill + bandThickness(wall.layout, false) / 69;
        assert.ok(top * 69 + 1.1 < step * (floor + 1));
        result.maxRiseError = Math.max(
          result.maxRiseError,
          Math.abs(top * 69 - (floor * step + 0.2139)),
        );
        result.storeys++;
        result.types[kind - 1]++;
      }
      fitted = any = true;
    }
    if (fitted) {
      result.fitted++;
      result.plateau += +style.plateau;
      result.gsi += +style.surveyed;
      result.pitched += +!!pitch;
    }
  }
  if (any) result.cells++;
}
console.log(JSON.stringify(result));
assert.ok(result.maxRiseError < 1e-8);
assert.ok(result.maxTriangles <= 40);
assert.ok(result.plateau > 0 && result.gsi > 0 && result.pitched > 0);
