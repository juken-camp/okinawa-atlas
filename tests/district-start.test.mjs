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
