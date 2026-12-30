import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { markSurvey, combine } from "../drive/frontage.ts";
import { regionalHeight } from "../drive/settlements.ts";
import { attachStructures, structure } from "../drive/structure-use.ts";
import { attachStores, storeAt } from "../drive/store-survey.ts";
import {
  attachFinishes,
  readFinishes,
  roofFinish,
  fingerprint,
} from "../drive/roof-finish.ts";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const json = (file) => JSON.parse(readFileSync(file));
const unpack = (key, name) =>
  JSON.parse(gunzipSync(readFileSync("public/" + name + "/" + key + ".bin")));
const target = "drive/firm-buildings.json";
const sheet = json(target);
const audit = json("scripts/firm-audit.json");
const source = json("scripts/plateau-audit.json");

function area(row) {
  let twice = 0;
  for (let i = 1, j = row.length - 2; i < row.length; j = i, i += 2)
    twice += row[i] * row[j + 1] - row[j] * row[i + 1];
  return Math.abs(twice) * 0.5 * (69 / 128) ** 2;
}

test("堅ろう建物の入力版と区画別コードを確認する", () => {
  const first = json("scripts/settlements-audit.json").inputs;
  const extra = json("scripts/firm-extra-tiles.json");
  const inputs = { ...first, ...extra };
  assert.equal(
    Object.keys(inputs).length,
    Object.keys(first).length + Object.keys(extra).length,
  );
  assert.equal(Object.keys(inputs).length, audit.tiles);
  assert.equal(
    hash(JSON.stringify(inputs, Object.keys(inputs).sort())),
    audit.inputsSha256,
  );
  assert.equal(json("scripts/structure-audit.json").pbfSha256, audit.osm);
  assert.equal(hash(readFileSync(target)), audit.outputSha256);
  assert.equal(Object.keys(sheet).length, audit.counts.districts);
  assert.ok(audit.counts.selected > 0);
});

test("元の全行に対応し、校舎などの別用途・店舗・PLATEAUを除いた補正候補", () => {
  const keys = new Set(json("map-index.json"));
  const roof = json("drive/roof-finish.json");
  const uses = json("drive/structure-uses.json");
  const shops = json("drive/store-survey.json");
  const totals = { osm: [0, 0, 0], legacy: [0, 0, 0], school: [0, 0, 0] };
  const signatures = new Set();
  let count = 0,
    groups = 0;
  for (const [key, pair] of Object.entries(sheet)) {
    assert.ok(keys.has(key));
    assert.ok(Array.isArray(pair) && pair.length === 2 && pair.some(Boolean));
    const original = unpack(key, "blocks");
    const [n, extra, styles, , recent = 0] = unpack(key, "frontage");
    const prefix = source[key]?.rows ?? 0;
    assert.equal(n, original.length);
    assert.equal(n + extra.length, styles.length);
    assert.ok(recent >= 0 && recent <= extra.length);
    const survey = roof[key] && readFinishes(key, unpack(key, "roof-finish"));
    markSurvey(key, original);
    const model = combine(original, [n, extra, styles, [], recent], key);
    assert.equal(model.length, n + extra.length);
    const typed = attachStructures(key, original, prefix);
    assert.equal(typed, uses[key] ? (uses[key].length - 2) / 2 : 0);
    for (const group of [0, 1]) {
      const codes = pair[group];
      const selected = group ? extra : original;
      assert.equal(
        selected.filter((row) => regionalHeight(row) !== row[0]).length,
        codes ? codes.length - 2 : 0,
      );
      if (codes === null) continue;
      const rows = group ? extra : original;
      assert.ok(Array.isArray(codes) && codes.length >= 3);
      assert.equal(codes[0], rows.length);
      assert.equal(codes[1], fingerprint(rows));
      const signature = codes.slice(0, 2).join("-");
      assert.ok(!signatures.has(signature));
      signatures.add(signature);
      groups++;
      const part = survey?.[group + 2];
      if (part)
        assert.equal(
          attachFinishes(survey, group, rows).length,
          part[2].length / 4,
        );
      const shown = shops[key]?.[group];
      assert.equal(
        attachStores(key, group, rows),
        shown ? (shown.length - 2) / 2 : 0,
      );
      let previous = -1;
      for (const value of codes.slice(2)) {
        assert.ok(Number.isSafeInteger(value) && value > 0);
        const index = Math.floor(value / 4),
          band = value % 4;
        assert.ok(index > previous && index < rows.length && band >= 1);
        if (group === 0) assert.ok(index >= prefix);
        previous = index;
        const row = rows[index],
          size = area(row);
        assert.equal(regionalHeight(row), [10.6, 11.2, 13.1][band - 1]);
        assert.ok(size >= 17 && size <= 2400);
        assert.equal(band, size < 85 ? 1 : size < 305 ? 2 : 3);
        if (group === 0) assert.ok([3, 7, 10].includes(row[0]));
        else assert.ok(Math.abs(row[0] - 3.3 * band) < 1e-6);
        assert.ok(!structure(row) && !storeAt(row));
        assert.ok((roofFinish(row)?.form ?? 0) < 2);
        assert.ok(![1, 4, 7].includes(styles[index + (group ? n : 0)] & 7));
        const kind =
          group === 0
            ? "osm"
            : index < extra.length - recent
              ? "legacy"
              : "school";
        totals[kind][band - 1]++;
        count++;
      }
      // An edit anywhere, including an untargeted row, must invalidate the group.
      const outside = rows.findIndex(
        (_, i) => !codes.slice(2).some((v) => Math.floor(v / 4) === i),
      );
      if (outside >= 0) {
        const changed = rows.slice();
        changed[outside] = [...rows[outside]];
        changed[outside][1] += 0.5;
        assert.notEqual(fingerprint(changed), codes[1]);
      }
    }
  }
  assert.deepEqual(totals, audit.bands);
  assert.equal(count, audit.counts.selected);
  assert.equal(groups, audit.counts.groups);
});
