import { gzipSync } from "node:zlib";
import { primaryFacades, district } from "../drive/frontage.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("ドライブと場所一覧で1回だけ行政界を開き、欠損時は次の読込で戻せる", async (t) => {
  const { district, loadDistricts } =
    await import("../locality.ts?district-retry");
  const location = { lat: 26.2125, lon: 127.687 };
  const bytes = readFileSync("./public/districts.bin");
  let called = 0;
  t.mock.method(globalThis, "fetch", async (path) => {
    assert.equal(path, "./districts.bin");
    return new Response(++called === 1 ? bytes.subarray(0, 41) : bytes);
  });
  const first = loadDistricts();
  assert.equal(first, loadDistricts());
  await assert.rejects(first);
  assert.equal(district(location), "");
  const again = loadDistricts();
  assert.equal(loadDistricts(), again);
  await again;
  assert.equal(district(location), "那覇市");
  await loadDistricts();
  assert.equal(called, 2);
});

test("出発区画がダウンロード中でも、外形と付加形状は各1回だけ取得する", async (t) => {
  const captured = [];
  const response = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async (url) => {
    captured.push(url);
    await response.promise;
    const rows = url.includes("blocks") ? [[6, 12, 10]] : [1, [[5, 21, 8]], [8, 0], [[1, 2]]];
    return new Response(gzipSync(JSON.stringify(rows)));
  });
  const early = primaryFacades("test-pier");
  const prepared = district("test-pier", undefined, early);
  response.resolve();
  const result = await prepared;
  assert.deepEqual(result.rows, [[6, 12, 10], [5, 21, 8]]);
  assert.deepEqual(result.lots, [[1, 2]]);
  assert.deepEqual(captured, ["./blocks/test-pier.bin", "./frontage/test-pier.bin"]);
});

test("先読みの破損は通常読込で回復し、付加形状の欠損でも建物は表示する", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("frontage")) return new Response(null, { status: 404 });
    count++;
    return new Response(count === 1 ? "x" : gzipSync("[[3,4]]"));
  });
  const early = primaryFacades("test-point");
  assert.equal(await early, undefined);
  assert.deepEqual((await district("test-point", undefined, early)).rows, [[3, 4]]);
  assert.equal(count, 2);
});

test("先読みしない区画でデータが欠けたら要求を増やさず通常のエラーを返す", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async () => {
    count++;
    throw new Error("offline");
  });
  await assert.rejects(district("test-missing"), /test-missing/);
  assert.equal(count, 2);
});
