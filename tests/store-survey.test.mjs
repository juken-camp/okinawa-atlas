import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import {
  attachStores,
  storeAt,
  storeKinds,
  entranceOn,
  doorwayStrip,
} from "../drive/store-survey.ts";
import { roomFor, displayPane, serviceRoom } from "../drive/shop-interior.ts";
import {
  upperSign,
  projectingSign,
  signFace,
  sleeveUV,
  verticalCopy,
  verticalCols,
  verticalRows,
} from "../drive/projecting-sign.ts";
import {
  copy,
  counterPlan,
  displayLamps,
  fitFront,
} from "../drive/storefront-plan.ts";
import {
  markSurvey,
  appearance,
  combine,
  attachSurvey,
} from "../drive/frontage.ts";
import { fingerprint } from "../drive/roof-finish.ts";
import { buildingSeed, elevation } from "../drive/elevations.ts";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url));
const json = (path) => JSON.parse(read(path));
const directory = json("drive/store-survey.json");
const audit = json("scripts/store-audit.json");
const settlements = json("drive/settlements.json");
const packed = (kind, key) =>
  gunzipSync(read("public/" + kind + "/" + key + ".bin"));

test("地図・PLATEAU・地理院の登録棟を全照合。階数補完はOSMの外形一致に限定", () => {
  assert.deepEqual(storeKinds, audit.categories);
  assert.equal(
    createHash("sha256").update(read("drive/store-survey.json")).digest("hex"),
    audit.outputSha256,
  );
  const method = {},
    matchedTo = {},
    counts = {};
  let loaded = 0,
    parapets = 0,
    vertices = 0,
    doors = 0;
  const inc = (o, k) => (o[k] = (o[k] ?? 0) + 1);
  for (const [key, groups] of Object.entries(directory)) {
    const base = JSON.parse(packed("blocks", key));
    const extra = JSON.parse(packed("frontage", key));
    assert.equal(base.length, extra[0], key);
    markSurvey(key, base);
    combine(base, extra);
    attachStores(key, 1, extra[1]);
    const village = settlements[key]
      ? attachSurvey(Uint8Array.from(packed("settlements", key)).buffer, key)
      : [];
    const batches = [base, extra[1], village];
    for (let i = 0; i < 3; i++) {
      const batch = batches[i];
      const part = groups[i];
      if (part) assert.equal(part[0], batch.length, key);
      let count = 0;
      for (const b of batch) {
        const store = storeAt(b);
        if (!store) continue;
        assert.ok(part);
        count++;
        loaded++;
        const seed = buildingSeed(b);
        const face = appearance(b, seed);
        const dataset = face.plateau
          ? "PLATEAU"
          : face.surveyed
            ? "GSI"
            : "OSM";
        inc(matchedTo, dataset);
        inc(method, store.match);
        inc(counts, store.kind);
        assert.ok(Object.hasOwn(copy, store.kind));
        // A generic painted shop door must not double up with the
        // evidence-backed entrance on a different bay.
        assert.equal(face.entrance, 0);
        if (store.match === "exact") assert.equal(dataset, "OSM", key);
        if (store.door >= 0) {
          assert.equal(face.edge, store.door);
          assert.ok(store.door < (b.length - 1) / 2);
          const ring = [];
          for (let k = 1; k < b.length; k += 2)
            ring.push({
              x: (b[k] * 8832) / 16384,
              y: (b[k + 1] * 8832) / 16384,
            });
          if (store.anchor === 0) vertices++;
          const strip = doorwayStrip(store, ring, 1);
          assert.ok(strip, key + " " + store.door);
          const a = ring[store.door],
            c = ring[(store.door + 1) % ring.length];
          assert.ok(
            Math.abs(strip.x - a.x - (c.x - a.x) * store.anchor) < 1e-7,
          );
          assert.ok(
            Math.abs(strip.z - a.y - (c.y - a.y) * store.anchor) < 1e-7,
          );
          assert.ok(strip.width >= 3.2 && strip.width <= 15.52);
          assert.ok(Math.abs(Math.hypot(strip.nx, strip.nz) - 1) < 1e-7);
          const plan = counterPlan(
            store,
            seed,
            strip.width - 0.12,
            2.5,
            4,
            0.24,
          );
          if (plan) assert.equal(plan.offset, 0);
          doors++;
        }
        if (store.parapet) {
          assert.equal(dataset, "OSM");
          assert.ok(face.parapet);
          assert.equal(store.match, "exact");
          assert.ok(["market", "local", "pharmacy"].includes(store.kind));
          assert.ok(b[0] >= 3 && b[0] <= 10);
          const wall = elevation(face, seed, 0, 10, b[0]);
          assert.equal(wall.stories, 1);
          assert.equal(wall.role, 6);
          parapets++;
        }
      }
      assert.equal(count, part ? part.length / 2 - 1 : 0, key + " group " + i);
    }
  }
  assert.equal(loaded, audit.records);
  assert.equal(doors, audit.entranceEdge);
  assert.equal(vertices, audit.entranceVertex);
  assert.equal(parapets, audit.inferredParapet);
  assert.deepEqual(method, audit.method);
  assert.deepEqual(counts, audit.types);
  assert.deepEqual(matchedTo, audit.matchedTo);
  const { all, consider, ...filtered } = audit.filter;
  assert.equal(
    all,
    loaded + Object.values(filtered).reduce((a, b) => a + b, 0),
  );
  assert.equal(Object.keys(directory).length, audit.tiles);
});

test("壊れた付加データや別世代の外形には１棟も店を貼らない", () => {
  const rows = [
    [7, 0, 0, 3, 0, 3, 9, 0, 9],
    [7, 0, 0, 4, 0, 4, 9, 0, 9],
  ];
  const n = fingerprint(rows);
  for (const suffix of [
    [1],
    [1, 0],
    [0, 3],
    [1, 1.5],
    [1, 31],
    [1, 97],
    [1, 1 + (5 << 7)],
    [1, 1 + (2 << 7)],
    [1, 1 + (1 << 16)],
    [1, 1 + (1025 << 16) + (2 << 7)],
    [1, 0x8001],
    [1, 0x8023],
    [2, 3],
    [1, -3],
  ]) {
    assert.equal(attachStores("", 0, rows, [2, n, 0, 1, ...suffix]), 0);
    assert.ok(rows.every((b) => !storeAt(b)));
  }
  const pack = [2, n, 0, 3 + 0x8000, 1, 1 + (3 << 7) + (1 << 16)];
  const moved = rows.map((r) => [r[0] + 0.2, ...r.slice(1)]);
  assert.equal(attachStores("", 0, moved, pack), 0);
  assert.equal(attachStores("", 2, rows, pack), 0);
  assert.equal(attachStores("", 0, rows, pack), 2);
  assert.deepEqual(storeAt(rows[0]), {
    match: "exact",
    kind: "local",
    door: -1,
    parapet: true,
  });
  assert.ok(entranceOn(storeAt(rows[1]), 2, 1));
  assert.ok(!entranceOn(storeAt(rows[1]), 1, 1));
  assert.ok(!entranceOn(storeAt(rows[0]), 3, 2));
});

test("店先は間口・庇・高さの範囲内。傾斜や狭い余地では設置しない", () => {
  for (const kind of storeKinds)
    for (const seed of [1, 2, 15, 217, 32169]) {
      const shop = { kind, door: -1, match: "point", parapet: false };
      for (const args of [
        [2.95, 1, 4, 0.2],
        [5, 0.3, 4, 0.1],
        [5, 1, 2.65, 0.1],
        [5, 1, 3, 0.9],
        [Infinity, 1, 3, 0.2],
      ])
        assert.equal(counterPlan(shop, seed, ...args), undefined);
      for (const w of [3.13, 6.5, 12, 28])
        for (const clear of [0.48, 0.72, 1, 4]) {
          const plan = counterPlan(shop, seed, w, clear, 4, 0.14);
          assert.equal(plan.kind, kind);
          assert.ok(plan.span <= w && plan.h < 4 && plan.band <= plan.h - 2.25);
          assert.ok(plan.inset + 2 * Math.abs(plan.offset) <= plan.span);
          assert.ok(plan.signWidth < plan.span && plan.beam + 0.128 < clear);
          assert.ok(plan.shade <= clear && plan.glass !== 1);
        }
    }
});

test("登録業種だけを補い、入口の引込みで室内の種類や柄が切り替わらない", () => {
  const kinds = ["shops", "barber", "bank", "post", "dive", "gift", "flower", "dry"];
  assert.deepEqual(storeKinds.filter(k => !roomFor(k)).sort(), [...kinds].sort());
  for (const kind of storeKinds) {
    const unique = new Set();
    for (let i = 0; i < 64; i++) {
      const key = Math.fround(serviceRoom(kind, i << 19));
      unique.add(key);
      if (roomFor(kind)) {
        assert.equal(key, 0);
        continue;
      }
      assert.equal(Math.floor(-key), kinds.indexOf(kind) + 1);
      assert.ok(-key % 1 >= .125 && -key % 1 < .625);
      const coords = [];
      for (const [l, r, door] of [[-3, -.9, false], [-.9, 0, true], [0, .9, true], [.9, 3, false]])
        displayPane(coords, l, r, 2.24, 3, door, key);
      assert.equal(coords.length, 96);
      assert.ok(coords.every((v, j) => j % 4 !== 3 || v === key));
    }
    assert.equal(unique.size, roomFor(kind) ? 1 : 64);
  }
});

test("売り場の棚と掲示は一枚の画像。窓・扉の継ぎ目を同じメートル座標で結ぶ", () => {
  const image = read("public/street/shop-stock.webp");
  assert.equal(image.toString("ascii", 8, 12), "WEBP");
  assert.equal(image.toString("ascii", 12, 16), "VP8 ");
  assert.equal(image.readUInt16LE(26) & 0x3fff, 1024);
  assert.equal(image.readUInt16LE(28) & 0x3fff, 768);
  assert.ok(image.byteLength < 190 * 1024);
  for (const k of ["post", "bank", "dive", "barber", "shops", "dry"])
    assert.equal(roomFor(k), 0);
  for (const k of storeKinds) {
    const id = roomFor(k);
    assert.ok(Number.isInteger(id) && id >= 0 && id <= 10);
    const coords = [];
    for (const [l, r, door] of [
      [-3, -0.9, false],
      [-0.9, 0, true],
      [0, 0.9, true],
      [0.9, 3, false],
    ]) {
      const at = coords.length;
      displayPane(coords, l, r, 2.24, 3, door, id);
      const next = coords.slice(at);
      assert.equal(next.length, 24);
      assert.deepEqual(
        next.filter((_, i) => i % 4 === 0),
        [l, r, r, l, r, l],
      );
      assert.deepEqual(
        next.filter((_, i) => i % 4 === 1),
        [0.035, 0.035, 2.24, 0.035, 2.24, 2.24],
      );
      assert.ok(
        next.every((v, i) =>
          i % 4 === 2
            ? v === (door ? -3 : 3)
            : i % 4 === 3
              ? v === id
              : Number.isFinite(v),
        ),
      );
    }
  }
});

test("照明は設置したガラスの範囲に収まる。斜めの向きとずれた入口にも追従", () => {
  for (const kind of ["local", "pub", "gift", "market", "cafe"]) {
    for (const w of [3.14, 6.23, 13, 21]) {
      for (const angle of [0, Math.PI / 2, -0.341, Math.PI]) {
        const plan = counterPlan(
          { kind, match: "point", door: -1, parapet: false },
          13,
          w,
          2.2,
          5,
          0.14,
        );
        const slots = displayLamps(plan, -8, 1.1, 12, angle);
        assert.ok(slots.length >= 1 && slots.length <= 3);
        let mean = 0;
        for (const p of slots) {
          const a = p.x + 8,
            b = p.z - 12;
          const s = a * p.nz - b * p.nx;
          assert.ok(Math.abs(s - plan.offset) < plan.inset * 0.5);
          assert.ok(Math.abs(a * p.nx + b * p.nz - 0.23) < 1e-8);
          assert.ok(
            p.y < 1.1 + plan.h - plan.band && p.power > 0 && p.power <= 1,
          );
          mean += s;
        }
        assert.ok(Math.abs(mean / slots.length - plan.offset) < 1e-8);
        assert.equal(displayLamps(plan, -96, 1.1, 12, angle).length, 0);
      }
    }
  }
});

test("輪郭の先頭にある入口も隣接２辺の長さで収め、直角・短辺を除外", () => {
  const ring = [
    { x: 0, y: 0 },
    { x: 9, y: 0 },
    { x: 9, y: 8 },
    { x: -3, y: 8 },
    { x: -3, y: 0 },
  ];
  const shop = {
    door: 0,
    anchor: 0,
    kind: "cafe",
    match: "exact",
    parapet: false,
  };
  const right = doorwayStrip(shop, ring, 1),
    left = doorwayStrip(shop, [ring[0], ...ring.slice(1).reverse()], -1);
  assert.equal(right.width, 6);
  assert.equal(right.nz, -1);
  assert.equal(left.nz, -1);
  assert.equal(right.x, left.x);
  assert.equal(doorwayStrip({ ...shop, door: 1 }, ring, 1), undefined);
  assert.equal(doorwayStrip({ ...shop, anchor: 0.1 }, ring, 1), undefined);
  const t = doorwayStrip({ ...shop, anchor: 0.7 }, ring, 1);
  assert.ok(Math.abs(t.x - 6.3) < 1e-7);
  assert.ok(Math.abs(t.width - 5.4) < 1e-7);
  const bent = doorwayStrip(
    shop,
    [...ring.slice(0, -1), { x: -3, y: 0.42 }],
    1,
  );
  assert.ok(bent.width > 3.2 && bent.width < 6);
  assert.ok(Math.abs(bent.nx) * bent.width * 0.5 <= 0.16001);
});

test("低い平屋や傾斜地では登録入口の周辺に限って再計測。屋根と地形を動かさない", () => {
  const shop = {
    kind: "cafe",
    door: 2,
    anchor: 0,
    parapet: false,
    match: "point",
  };
  const levels = (u) => (0.6282 * u) / 15.4;
  const cafe = fitFront(shop, 43, 15.4, 3.71, 2.69, levels, () => true);
  assert.equal(cafe.span, 5.2);
  assert.equal(cafe.offset, 0);
  assert.ok(cafe.h < 2.69 && cafe.h - cafe.band >= 2.25);
  assert.equal(
    fitFront(
      { ...shop, anchor: undefined },
      43,
      15.4,
      3.71,
      2.69,
      levels,
      () => true,
    ),
    undefined,
  );
  assert.equal(
    fitFront(shop, 43, 15.4, 3.71, 2.1, levels, () => true),
    undefined,
  );
  assert.equal(
    fitFront(
      shop,
      43,
      15.4,
      3.71,
      2.69,
      (u) => u * 0.4,
      () => true,
    ),
    undefined,
  );
  const visited = [];
  fitFront(shop, 43, 5.2, 3.71, 4, levels, (p) => {
    visited.push(p.span);
    return false;
  });
  assert.deepEqual(visited, [5.2, 3.48]);
});

test("袖看板は左右で文字を裏返さず、窓や庇の外で上端・路端・床の余裕を検査する", () => {
  const seen = new Set();
  assert.deepEqual(Object.keys(verticalCopy).sort(), [...storeKinds].sort());
  assert.ok(storeKinds.length <= verticalCols * verticalRows);
  for (const [index, kind] of storeKinds.entries()) {
    const store = { kind, match: "point", door: -1, parapet: false };
    for (const seed of [0, 32, 1536, 19890, 27169]) {
      const form = counterPlan(store, seed, 9, 1.47, 7, 0.11);
      const sign = projectingSign(form, 0.2, () => true);
      assert.ok(sign, kind);
      const { x, inner, outer, bottom, top, reverse } = sign;
      assert.ok(Math.abs(x) + 0.11 < form.span * 0.5);
      assert.ok(
        bottom > form.h && bottom - 0.2 > 2.76 && top + 0.05 < form.top,
      );
      assert.ok(inner > 0.18 && outer + 0.05 < form.clear);
      const [u, v, r, t] = sleeveUV(index, reverse);
      assert.ok(
        u >= (reverse ? 2 : 3) && u < r && Math.floor(u) === Math.floor(r),
      );
      assert.ok(v > 0 && v < t && t < 1);
      const cell = [
        Math.floor((u % 1) * verticalCols),
        Math.floor((1 - t) * verticalRows),
      ];
      assert.deepEqual(cell, [
        Math.floor((r % 1) * verticalCols),
        Math.floor((1 - v) * verticalRows),
      ]);
      seen.add(cell.join("/"));
      for (const side of [1, -1]) {
        const face = signFace(sign, side);
        // Direction of cross((right-left)z,(head-base)y) on both fronts.
        assert.equal(
          Math.sign((face.left - face.right) * (face.head - face.base)),
          side,
        );
        assert.ok((face.x - x) * side > 0.08);
      }
      assert.equal(projectingSign(form, 0.2, (pos) => pos !== x).x, -x);
      assert.equal(
        projectingSign(form, 0.2, () => false),
        undefined,
      );
      for (const overrides of [
        { top: 3.6 },
        { clear: 0.75 },
        { span: 3.4 },
        { parapet: true },
      ]) {
        assert.equal(
          projectingSign({ ...form, ...overrides }, 0.2, () => true),
          undefined,
        );
      }
      assert.equal(
        projectingSign(form, NaN, () => true),
        undefined,
      );
      assert.equal(upperSign(form), undefined);
    }
  }
  assert.equal(seen.size, storeKinds.length);
});
test("大型店の上部表示は独立した壁面内に１つだけ。低い屋根・狭い壁では従来の入口帯を使う", () => {
  for (const width of [5, 6.7, 8, 12, 19, 40]) {
    for (const top of [3.9, 5.3, 5.9, 7.4, 9, 10]) {
      const form = counterPlan(
        { kind: "market", match: "exact", door: -1, parapet: true },
        2231,
        width,
        1.78,
        top,
        0.15,
      );
      const plate = upperSign(form);
      assert.equal(!!plate, width >= 6.7 && top >= 5.9);
      if (!plate) continue;
      const { x, y, height, width: w } = plate;
      assert.ok(Math.abs(x) + w * 0.5 + 0.08 < form.span * 0.5);
      assert.ok(
        y - height * 0.5 - 0.08 > form.h && y + height * 0.5 + 0.08 < top,
      );
      assert.equal(
        projectingSign(form, 0, () => true),
        undefined,
      );
    }
  }
});
