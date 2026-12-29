import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { Vector2, ShapeUtils } from "three";
import { markSurvey, appearance } from "../drive/frontage.ts";
import { fingerprint } from "../drive/roof-finish.ts";
import {
  farmGroup,
  structure,
  attachStructures,
} from "../drive/structure-use.ts";
import { workShell } from "../drive/work-shell.ts";
import { buildingSeed } from "../drive/elevations.ts";

const json = (path) => JSON.parse(readFileSync(path));
const index = json("drive/structure-uses.json");
const survey = json("scripts/plateau-audit.json");
const evidence = json("scripts/structure-audit.json");
const read = (key) =>
  JSON.parse(gunzipSync(readFileSync("public/blocks/" + key + ".bin")));

test("温室や工業施設の用途は一致した棟だけに割り当て、PLATEAU・隣接区画と混同しない", () => {
  const sample = [
    [7, 0, 0, 12, 0, 12, 22, 0, 22],
    [10, 20, 20, 70, 20, 70, 48, 20, 48],
  ];
  const n = fingerprint(sample);
  for (const data of [
    [2, n, 0, 1],
    [2, n, 1, 1, 2, 4],
    [2, n, 1, 1, 1, 1],
    [2, n, 1, 0],
    [2, n, 1, 9],
    [2, n + 0.5, 1, 1],
    [2, n, 1, NaN],
    [2, n, 1, 1 << 28],
    [2, n, 1, 1 + 3 * (1 << 25)],
    [2, n, 1, 1 | (1 << 27)],
    [2, n, 1, 2 | (1 << 27) | (5 << 6) | (10 << 10)],
    [2, n, 1, 1 | 16 | (1 << 27) | (5 << 6) | (10 << 10)],
    [2, n, 1, 1 | 32 | (3 << 6)],
    [2, n, 1, 4 | (13 << 10)],
    [2, n, 1, 2 | 32],
    [3, n, 1, 1],
    [2, n, 1],
  ]) {
    assert.equal(attachStructures("demo", sample, 1, data), 0);
    assert.equal(structure(sample[1]), undefined);
  }
  const data = [2, n, 1, 1];
  const modified = sample.map((row) => [...row]);
  modified[1][4]++;
  assert.equal(attachStructures("demo", modified, 1, data), 0);
  assert.equal(attachStructures("demo", sample, 1, data), 1);
  assert.equal(structure(sample[0]), undefined);
  assert.equal(structure(sample[1]).kind, 1);
  assert.ok(structure(sample[1]).height < 4.3);
  assert.equal(sample[1][0], 10);
  assert.equal(structure([...sample[1]]), undefined);
});

function verifyGeometry(b, use, front = -1) {
  const shape = [];
  for (let j = 1; j < b.length; j += 2)
    shape.push(new Vector2(b[j] / 128, b[j + 1] / 128));
  const lengths = shape.map((q, i) =>
    q.distanceTo(shape[(i + 1) % shape.length]),
  );
  const longest = lengths.indexOf(Math.max(...lengths));
  const h = shape.map((v, i) => 0.56 + 0.004 * Math.sin(i));
  const roof = [],
    walls = [];
  const model = workShell(
    use,
    shape,
    h,
    longest,
    front,
    buildingSeed(b),
    undefined,
    (x, y, z, color, u, v, id) => {
      for (let q of [x, y, z, u, v, id, color.r, color.g, color.b])
        assert.ok(Number.isFinite(q));
      assert.ok(y <= h[0] + use.height / 69 + 1e-7);
      assert.ok(id <= -61 && id >= -70);
      ([-61, -64, -69].includes(id) ? roof : walls).push([x, y, z]);
    },
  );
  const groundArea = Math.abs(ShapeUtils.area(shape));
  function projected(rows) {
    let twice = 0;
    assert.equal(rows.length % 3, 0);
    for (let i = 0; i < rows.length; i += 3) {
      const [[ax, , az], [bx, , bz], [cx, , cz]] = rows.slice(i, i + 3);
      twice += Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
    }
    return 0.5 * twice;
  }
  const error = Math.abs(projected(roof) - groundArea);
  assert.ok(
    error < 1e-7,
    "projected roof outside footprint " +
      [error, groundArea, use.kind, b.slice(0, 8)],
  );
  assert.ok(projected(walls) < 1e-8);
  assert.ok(walls.length && roof.length);
  return model;
}

test("全域の補足外観と高さを照合し、連棟屋根と斜めの敷地で面積を保つ", () => {
  let total = 0,
    tagged = 0,
    covered = 0,
    cues = 0,
    sheds = 0,
    tanks = 0,
    low = 0,
    inferred = 0;
  for (const [key, info] of Object.entries(index)) {
    const rows = read(key);
    const original = fingerprint(rows);
    markSurvey(key, rows);
    let used = 0;
    for (const [i, b] of rows.entries()) {
      const use = structure(b);
      if (!use) continue;
      used++;
      total++;
      assert.ok(i >= (survey[key]?.rows ?? 0));
      assert.equal(appearance(b, 0).plateau, false);
      if (use.tagged) {
        tagged++;
        assert.equal(use.height, b[0]);
      }
      if (use.inferredUse) {
        inferred++;
        assert.equal(use.kind, 1);
        assert.equal(use.tagged, false);
        assert.ok(use.measuredBays >= 3 && use.tint);
      }
      if (use.kind === 4) tanks++;
      if (use.kind === 1) {
        sheds++;
        if (!use.tagged && b[0] >= 7) {
          assert.ok(use.height <= 4.2);
          low++;
        }
      }
      if (use.tint) covered++;
      if (use.measuredBays) {
        assert.equal(use.kind, 1);
        assert.ok(use.tint > 0);
        cues++;
      }
      const form = verifyGeometry(b, use);
      if (use.measuredBays) assert.equal(form.bays, use.measuredBays);
    }
    assert.equal(fingerprint(rows), original);
    assert.equal(used, (info.length - 2) / 2, key);
  }
  assert.deepEqual(
    { total, sheds, tanks, tagged, low, covered, cues, inferred },
    {
      total: 2794,
      sheds: 2237,
      tanks: 215,
      tagged: 74,
      low: 2198,
      covered: 2098,
      cues: 364,
      inferred: 4,
    },
  );
  assert.equal(evidence.total, total);
  assert.equal(evidence.osm, total - inferred);
  assert.equal(evidence.counts.greenhouse, sheds - inferred);
  assert.equal(evidence.counts.stripes, cues);
  assert.equal(evidence.counts.cover, covered);
  assert.equal(evidence.groups, Object.keys(index).length);
  assert.equal(
    evidence.outputSha256,
    createHash("sha256").update(JSON.stringify(index)).digest("hex"),
  );
});

test("屋根に機器のある建物や曖昧な列を温室にしない。判別できる段状の棟だけに推定を明示する", () => {
  const probes = [
    ["3500-1739", 10433, 0],
    ["3501-1739", 3664, 0],
    ["3473-1757", 4220, 6],
    ["3500-1739", 11834, 4],
  ];
  for (const [key, i, n] of probes) {
    const rows = read(key);
    markSurvey(key, rows);
    const use = structure(rows[i]);
    if (!n) {
      assert.equal(use, undefined);
      continue;
    }
    assert.ok(use.inferredUse);
    assert.equal(use.measuredBays, n);
    assert.ok(use.height < 4.3);
  }
});

test("長い温室の中ほどでも複数棟を判定し、孤立棟と離れた住宅街に影響させない", () => {
  const a = [
    { x: -90, y: 4 },
    { x: 80, y: 4 },
    { x: 80, y: 11 },
    { x: -90, y: 11 },
  ];
  const b = a.map((p) => ({ ...p, y: p.y + 10 }));
  assert.equal(farmGroup([a, b], 0, 0), true);
  assert.equal(farmGroup([[...b].reverse(), [...a].reverse()], 0, 0), true);
  assert.equal(farmGroup([a], 0, 0), false);
  assert.equal(farmGroup([a, b], 0, -22), false);
  assert.equal(farmGroup([a, b], 110, 2), false);
  assert.equal(farmGroup([a, b], 83, 18), true);
});
