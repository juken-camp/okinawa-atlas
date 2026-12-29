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
import { serviceDetail } from "../drive/service-detail.ts";
import { capProfile } from "../drive/vessel.ts";
import { unpackLayer } from "../drive/surface-array.ts";
import { workShell, serviceID } from "../drive/work-shell.ts";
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
    (x, y, z, color, u, v, id, grade = 0) => {
      const tag = Math.fround(serviceID(id, grade));
      const recovered = Math.floor(tag + 0.5);
      assert.equal(recovered, id);
      assert.ok(Math.abs((tag - recovered) * 128 - grade) < 0.001);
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
  let details = 0;
  const parts = new Set();
  serviceDetail(
    shape,
    model,
    h[0],
    buildingSeed(b),
    (x, y, z, colour, u, v, id) => {
      assert.ok(
        Number.isFinite(
          x + y + z + u + v + id + colour.r + colour.g + colour.b,
        ),
      );
      assert.ok(y <= h[0] + use.height / 69 + 0.000001);
      assert.ok(id === -71 || id === -72 || id === -73);
      details++;
      parts.add(id);
    },
  );
  assert.equal(details % 3, 0);
  if (use.kind === 1) assert.equal(details, 0);
  return { ...model, details, parts };
}

test("全域の補足外観と高さを照合し、連棟屋根と斜めの敷地で面積を保つ", () => {
  let domes = 0,
    detailCount = 0,
    shutters = 0,
    vents = 0,
    vertices = 0,
    peak = 0;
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
      const form = verifyGeometry(b, use, appearance(b, buildingSeed(b)).edge);
      if (form.cap) {
        domes++;
        assert.ok(use.kind === 4 && !use.flat);
        assert.ok(Math.abs(form.cap.eave + form.cap.rise - use.height) < 1e-6);
      }
      if (form.details) {
        detailCount++;
        vertices += form.details;
        peak = Math.max(peak, form.details);
        if (form.parts.has(-72)) vents++;
        if (form.parts.has(-73)) shutters++;
      }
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
  assert.deepEqual(
    { domes, detailCount, shutters, vents },
    { domes: 172, detailCount: 450, shutters: 232, vents: 195 },
  );
  assert.ok(vertices < 850000 && peak < 9000);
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

test("タンクの屋根は平屋根指定・扁平な輪郭・自己交差で推定しない", () => {
  const circle = Array.from(
    { length: 11 },
    (_, i) =>
      new Vector2(
        0.14 * Math.cos((i * 2 * Math.PI) / 11),
        0.14 * Math.sin((i * 2 * Math.PI) / 11),
      ),
  );
  assert.ok(capProfile(circle, 6, false));
  assert.ok(capProfile(circle.toReversed(), 6, false));
  assert.equal(capProfile(circle, 6, true), undefined);
  assert.equal(capProfile(circle, 1.8, false), undefined);
  assert.equal(
    capProfile(
      circle.map((v) => new Vector2(v.x * 2, v.y)),
      6,
      false,
    ),
    undefined,
  );
  assert.equal(
    capProfile(
      circle.map((_, i) => circle[(i * 2) % 11]),
      6,
      false,
    ),
    undefined,
  );
});
test("地盤高の差と水平な基礎を別に保ち、極端な斜面でも別の材質にならない", () => {
  for (let i = -73; i <= -61; i++)
    for (const v of [-904, -60.1, -1.35, 0, 0.24, 1, 3.3, 14, 60, 95]) {
      const packed = Math.fround(serviceID(i, v));
      assert.equal(Math.floor(packed + 0.5), i);
      assert.ok(
        Math.abs(128 * (packed - i) - Math.max(-60, Math.min(v, 60))) < 0.001,
      );
    }
  const use = { kind: 4, height: 6, flat: false };
  const shape = Array.from({ length: 18 }, (_, i) =>
    new Vector2(
      Math.cos((i * Math.PI) / 9),
      Math.sin((i * Math.PI) / 9),
    ).multiplyScalar(10 / 69),
  );
  const grade = shape.map((p) => 1.442 - p.x / 11);
  const datum = [];
  workShell(
    use,
    shape,
    grade,
    0,
    -1,
    55,
    undefined,
    (x, y, z, c, u, v, id, ground) => {
      if (id !== -68) return;
      const at = 1.442 - x / 11;
      assert.ok(Math.abs(v - ground - (y - at) * 69) < 1e-6);
      datum.push(y * 69 - v);
    },
  );
  assert.ok(datum.length >= shape.length * 6);
  const bearing = Math.max(...grade) * 69 + 0.29;
  for (const level of datum) assert.ok(Math.abs(level - bearing) < 1e-6);
});

test("外装材の出所・画像・WebGLの16層への並べ替えを照合する", () => {
  const info = json("scripts/weather-sheets.json");
  assert.equal(info.license, "CC0-1.0");
  assert.equal(info.layers.length, 8);
  for (const { id, source, artists, files } of info.layers) {
    assert.ok(artists.length);
    assert.equal(files.length, 3);
    assert.equal(source, "https://polyhaven.com/a/" + id);
    for (const { url, sha256 } of files) {
      assert.equal(new URL(url).hostname, "dl.polyhaven.org");
      assert.match(sha256, /^[a-f0-9]{64}$/);
    }
  }
  const archive = readFileSync("public/surfaces.webp");
  assert.equal(createHash("sha256").update(archive).digest("hex"), info.sha256);
  assert.ok(archive.length < 280000);
  const out = new Uint8Array(256 * 256 * 16 * 4);
  const data = new Uint8ClampedArray(768 * 256 * 4);
  for (let j = 0; j < 256; j++)
    for (let i = 0; i < 768; i++) {
      data[4 * (j * 768 + i)] = [i % 256, j, 255 - j][Math.floor(i / 256)];
    }
  for (let n = 0; n < 16; n++) {
    unpackLayer(data, n, out);
    const offset = (n * 256 * 256 + 21 * 256 + 32) * 4;
    assert.deepEqual([...out.subarray(offset, offset + 4)], [32, 21, 234, 255]);
  }
  assert.throws(() => unpackLayer(data, 16, out));
  assert.throws(() => unpackLayer(data.slice(4), 0, out));
  assert.throws(() => unpackLayer(data, 0, out.subarray(1)));
});
