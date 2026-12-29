import test from "node:test";
import assert from "node:assert/strict";
import { appearance, combine } from "../drive/frontage.ts";
import { elevation, shellHeight, buildingSeed } from "../drive/elevations.ts";
import {
  planterShelf,
  galleryType,
  bandAboveBase,
  bandThickness,
  entranceCut,
  unitSite,
  hasBands,
} from "../drive/gallery-plan.ts";
import { gallery } from "../drive/gallery.ts";
import { mountUnit } from "../drive/split-system.ts";
import { Batch } from "../drive/palm.ts";
import { readFileSync } from "node:fs";

test("斜面に合わせるのは１階だけ。上階の窓、スラブ、庇の高さ基準は揃える", () => {
  for (const levels of [1, 2, 3, 7, 15]) {
    const height = 3.2 * levels;
    for (const a of [-3, -0.44, -0.11, -0.099, 0, 1.2, 3]) {
      const c = entranceCut(a, -0.05, height, levels);
      assert.ok(Math.abs(c.first - 3.2) < 1e-9);
      assert.equal(c.split, levels > 1 && Math.abs(a) > 0.1);
      for (const base of [c.a, c.b]) {
        assert.ok(c.first - base >= 2.2 - 1e-6);
        const bottom = Math.min(-0.1, base) - 3.795;
        const low = ((bottom - base) * 0.5) / (c.first - base);
        const upper = c.split ? c.first : height;
        const high = c.split ? 0.5 : levels / 2;
        const at = (ordinate) =>
          low + ((high - low) * (ordinate - bottom)) / (upper - bottom);
        assert.ok(Math.abs(at(base)) < 1e-10);
        assert.ok(Math.abs(at(c.first) - 0.5) < 1e-10);
      }
      assert.equal(bandAboveBase(height, levels, levels), height);
    }
  }
});

test("手すりは既存の床に載り、建物の庇を越えず経路方向に張り出さない", () => {
  const count = new Map();
  let deck = 0,
    mounted = 0;
  for (let i = 0; i < 2400; i++) {
    const width = 3.5 + (i % 35) * 0.55;
    const b = [3 + (i % 29), i * 32 + 1, 400, 119, 400, 119, 516];
    combine([b], [1, [], [8 + 2], []]);
    const seed = buildingSeed(b),
      use = appearance(b, seed);
    const h = shellHeight(b[0]),
      envelope = h - (i % 11 === 0 && h > 13 ? 0.75 : 0);
    const wall = elevation(use, seed, 0, width, h);
    const kind = galleryType(use, wall, seed, 0, 1, width, envelope);
    count.set(kind, (count.get(kind) || 0) + 1);
    const ac = unitSite(use, wall, seed, width, envelope, -0.12, 1.5, kind);
    if (ac) {
      assert.ok(Math.abs(ac.u) + 0.416 < width / 2);
      assert.ok(ac.y + 0.612 < envelope - 0.12);
      if (ac.onDeck) {
        assert.ok(kind > 0);
        deck++;
        const upper =
          bandAboveBase(envelope, wall.stories, 1) +
          bandThickness(wall.layout, false);
        assert.ok(Math.abs(ac.y + 0.12 - upper) < 1e-10);
        assert.ok(0.376 < wall.projection - 0.125);
      } else mounted++;
    }
    if (kind === 0) continue;
    assert.equal(
      galleryType(
        { ...use, schoolArea: true },
        wall,
        seed,
        0,
        1,
        width,
        envelope,
      ),
      0,
    );
    assert.equal(galleryType(use, wall, seed, 3, 1, width, envelope), 0);
    assert.ok(wall.stories >= 2 && wall.slabStep === 1 && hasBands(h, width));
    assert.ok([1, 4].includes(wall.layout));
    const packed = wall.id + 2097152;
    assert.equal(Math.fround(packed), packed);
    assert.equal(Math.floor(packed / 262144) % 8, wall.layout);
    assert.equal(packed % 262144, wall.id % 262144);
    const v = [];
    gallery(width, wall, kind, seed, (...p) => v.push(p));
    assert.ok(v.length <= 120 && v.length % 3 === 0);
    assert.equal(Math.min(...v.map((p) => p[1])), 0);
    for (const [x, y, z, u, t, id] of v) {
      assert.ok(
        x >= 0 &&
          x <= width &&
          y >= 0 &&
          y <= 1.1 &&
          z >= 0 &&
          z <= wall.projection,
      );
      assert.ok(Number.isFinite(u + t) && id <= -46 && id >= -49);
    }
    for (let j = 0; j < v.length; j += 3) {
      const vec = (a, b) => a.slice(0, 3).map((p, k) => p - b[k]);
      const [a, b, c] = vec(v[j + 1], v[j]),
        [d, e, f] = vec(v[j + 2], v[j]);
      assert.ok(
        Math.hypot(b * f - c * e, c * d - a * f, a * e - b * d) > 0.000001,
      );
    }
  }
  assert.deepEqual([...count.keys()].sort(), [0, 1, 2, 3]);
  assert.ok(deck > 100 && mounted > 100);
});

test("校地、工場、ガラス、低すぎる１階、狭い前面には室外機を足さない", () => {
  const seed = 1931;
  const style = { ...appearance([7, 2, 3], seed), entrance: 2, family: 2 };
  const fit = (s = {}, p = {}, width = 6, h = 7, base = 0, clear = 0.58) =>
    unitSite(
      { ...style, ...s },
      { ...elevation(style, seed, 0, 6, 7), layout: 4, ...p },
      seed,
      width,
      h,
      base,
      clear,
      1,
    );
  assert.ok(fit());
  for (const s of [
    { industrial: true },
    { entrance: 1 },
    { entrance: 3 },
    { schoolArea: true },
  ])
    assert.equal(fit(s), undefined);
  assert.equal(fit({}, { layout: 3 }), undefined);
  assert.equal(fit({}, {}, 3.2), undefined);
  assert.equal(fit({}, {}, 7, 6, -2), undefined);
  assert.equal(fit({}, {}, 7, 6, 0, 0.39), undefined);
});

test("鉢は窓の段・端の設備・歩く空間に飛び出さず低い手すりから見える", () => {
  let trays = 0;
  for (let i = 0; i < 5000; i++) {
    const w = 4 + (i % 70) * 0.54;
    const b = [9 + (i % 14), i * 17, 421, 51, 79, 322, 1];
    combine([b], [1, [], [10], []]);
    const seed = buildingSeed(b),
      use = appearance(b, seed);
    const wall = elevation(use, seed, 0, w, b[0]);
    const kind = galleryType(use, wall, seed, 0, 1, w, b[0]);
    assert.equal(planterShelf(wall, kind, seed, w, b[0], 0), undefined);
    assert.equal(
      planterShelf(wall, kind, seed, w, b[0], wall.stories),
      undefined,
    );
    for (let k = 1; k < wall.stories; k++) {
      const a = planterShelf(wall, kind, seed, w, b[0], k);
      if (!a) continue;
      assert.ok(kind);
      trays++;
      assert.deepEqual(a, planterShelf(wall, kind, seed, w, b[0], k));
      assert.ok(
        a.depth * 0.5 < a.centre &&
          a.depth * 0.5 + a.centre < wall.projection - 0.124,
      );
      assert.ok(Math.abs(a.u) + a.length * 0.5 < w / 2 - 1.449);
      const deck =
        bandAboveBase(b[0], wall.stories, k) +
        bandThickness(wall.layout, false);
      assert.ok(Math.abs(deck - a.floorY) < 1e-8);
      assert.ok(
        a.floorY + a.ledge + 1.48 < bandAboveBase(b[0], wall.stories, k + 1),
      );
    }
  }
  assert.ok(trays > 1800);
});

test("室外機の７面・脚・受け金具の実メッシュと新旧それぞれのUV範囲", () => {
  const b = readFileSync("public/street/split.webp");
  assert.equal(b.toString("ascii", 8, 16), "WEBPVP8 ");
  assert.equal(b.readUInt16LE(26) & 0x3fff, 640);
  assert.equal(b.readUInt16LE(28) & 0x3fff, 512);
  assert.ok(b.length < 90000);
  for (const rust of [false, true])
    for (const onDeck of [false, true]) {
      const model = new Batch();
      mountUnit(model, { u: 0, side: 1, y: 0, onDeck, rust }, (...p) => p, 0);
      const p = model.p,
        uv = model.uv;
      const x = p.filter((_, i) => i % 3 === 0),
        y = p.filter((_, i) => i % 3 === 1),
        z = p.filter((_, i) => i % 3 === 2);
      assert.equal(x.length * 2, uv.length);
      assert.ok(p.length / 9 <= 150);
      assert.ok(Math.min(...x) > -0.417 && Math.max(...x) < 0.417);
      assert.ok(Math.abs(Math.min(...y)) < 0.0001 && Math.max(...y) <= 0.611);
      assert.ok(Math.abs(Math.min(...z)) < 0.003 && Math.max(...z) <= 0.377);
      if (!onDeck) assert.ok(z.some((v, i) => v < 0 && y[i] > 0.25));
      const textured = x.flatMap((_, i) => (uv[2 * i] > 1 ? [i] : []));
      assert.equal(textured.length, 7 * 6);
      for (const i of textured) {
        assert.ok(uv[2 * i] > 2 && uv[2 * i] < 3);
        assert.ok(
          uv[2 * i + 1] > +rust * 0.5 && uv[2 * i + 1] < (1 + +rust) * 0.5,
        );
      }
    }
});

test("柱のない長い側面でも一段40三角形以内で両端を閉じる", () => {
  for (const piers of [true, false])
    for (const kind of [1, 2, 3]) {
      const v = [];
      gallery(34.7, { projection: 0.79, piers }, kind, 465, (...p) =>
        v.push(p),
      );
      assert.ok(v.length <= 120);
      if (!piers) {
        assert.ok(v.some(([x, h, d]) => x < 0.05 && h > 0.6 && d === 0));
        assert.ok(v.some(([x, h, d]) => x > 34.65 && h > 0.6 && d === 0));
      }
    }
});
