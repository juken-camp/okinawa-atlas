import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { hedgeSites, parkCluster, parkSites } from "../drive/shrub-sites.ts";
import { PARK, CAMPUS } from "../drive/green-spaces.ts";

test("県庁前・泉崎の生け垣は OSM の線上を保ち、本体に地点特例を置かない", () => {
  const rows = JSON.parse(
    gunzipSync(readFileSync("public/wayside/3500-1738.bin")),
  );
  const lat = 26.213,
    lon = 127.681;
  const x = (((lon + 180) / 360) * 4096 - 3504) * 8832,
    z =
      ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 2048 -
        1736) *
      8832;
  const sites = hedgeSites(rows, x, z, 120);
  assert.ok(sites.length > 25);
  const segments = rows.filter((r) => r[0] === "hedge");
  assert.deepEqual(hedgeSites(segments, x, z, 120), sites);
  assert.ok(
    sites.every((p, i) => p.d <= 120 ** 2 && (!i || sites[i - 1].d <= p.d)),
  );
  for (const p of sites) {
    const u = p.x + x,
      v = p.z + z;
    assert.ok(p.source === "hedge" && p.h > 0.64 && p.h < 1.22);
    assert.ok(
      segments.some(
        ([, a, b, c, d]) =>
          Math.abs((u - a) * (d - b) - (v - b) * (c - a)) < 0.00001 &&
          Math.min(a, c) - 1e-7 <= u &&
          Math.max(a, c) + 1e-7 >= u &&
          Math.min(b, d) - 1e-7 <= v &&
          Math.max(b, d) + 1e-7 >= v,
      ),
    );
  }
});

test("長い生け垣は途中から見てもズレず、向きや原点による段差がない", () => {
  const a = hedgeSites([["hedge", 1003, 508, -998, 508]], 217, 502, 37);
  const b = hedgeSites([["hedge", -998, 508, 1003, 508]], 231, 499, 40);
  assert.ok(a.length > 70 && a.length < 88);
  for (const p of a) {
    if (p.d > 22 ** 2) continue;
    const q = b.find((b) => b.seed === p.seed);
    assert.ok(q);
    assert.equal(p.x + 217, q.x + 231);
    assert.equal(p.h, q.h);
    assert.equal(p.angle, q.angle);
  }
  assert.deepEqual(
    hedgeSites(
      [
        ["tree", 3, 4],
        ["hedge", 1, 1, 1, 1],
        ["hedge", 4, 3],
      ],
      0,
      0,
      20,
    ),
    [],
  );
});

test("建物・競技面・学校・水面・写真欠測・緑の孤立点・平らな芝を低木に変えない", () => {
  for (const n of [0, 255, 1, 2, 3]) {
    assert.equal(
      parkCluster(0, 0, () => n, 0),
      false,
    );
  }
  assert.equal(
    parkCluster(0, 0, (x, z) => (x || z ? 255 : 2), 64),
    false,
  );
  assert.equal(
    parkCluster(0, 0, (x, z) => (x || z ? 1 : 0), 64),
    false,
  );
  assert.equal(
    parkCluster(0, 0, () => 1, 64),
    true,
  );
  assert.equal(
    parkCluster(0, 0, (x, z) => (x > 0 ? 0 : 3), 0),
    true,
  );
  const ring = (use, plot, land, photo = 1, code = 64) =>
    parkSites(
      -7431,
      614,
      47,
      () => use,
      () => plot,
      () => land,
      () => photo,
      () => code,
    );
  const allowed = ring(PARK, 0, 30);
  assert.ok(allowed.length > 80);
  for (const id of [0, CAMPUS, 3, 4, 5]) assert.deepEqual(ring(id, 0, 30), []);
  for (const p of [3, 4, 7, 8, 9]) assert.deepEqual(ring(PARK, p, 30), []);
  assert.deepEqual(ring(PARK, 0, 80), []);
  assert.deepEqual(ring(PARK, 0, 30, 1, 0), []);
  assert.deepEqual(ring(PARK, 0, 30, 255), []);
  assert.equal(ring(0, 6, 30).length, allowed.length);
  assert.ok(allowed.every((p) => p.source === "patch" && p.d <= 47 ** 2));
});
