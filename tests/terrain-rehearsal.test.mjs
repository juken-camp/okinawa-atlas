import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { attachReserve } from "../scripts/rehearse-island.mjs";

const host = readFileSync(new URL("../drive/scene.ts", import.meta.url), "utf8");
const start = "const island = makeIsland(ride.area, scene, samples);";
const ready = "const terrain = await island;";
const serial = "const terrain = await makeIsland(ride.area, scene, samples);";
const cancel = "if (ended) return;";

test("仮統合だけの標高補完は地図の先読みを残し、島の二重生成や終了後の取得をしない", () => {
  const after = attachReserve(host);
  const prep = host.slice(host.indexOf(start), host.indexOf(ready));
  assert.ok(prep.includes("prepareArrival("));
  assert.ok(after.includes(prep + ready));
  const former = host.replace(prep + ready, serial);
  for (const code of [after, attachReserve(former)]) {
    assert.equal(code.split("makeIsland(").length, 2);
    assert.equal(code.split("await unified(").length, 2);
    assert.ok(code.includes("ride.pilot ? rawHeight : await unified("));
    const phase = code.slice(code.indexOf("const terrain = await"), code.indexOf('inform("terrain")'));
    const [before, finish] = phase.split("await unified(");
    assert.ok(before.includes(cancel));
    assert.ok(finish.trimEnd().endsWith(cancel));
  }
});

test("未知の初期化順・二重取得・中断判定の欠落を検証ビルドで拒否", () => {
  for (const unsafe of [
    host.replace(ready, ""),
    host.replace(start, ""),
    host.replace(ready, ready + "\n" + ready),
    host.replace(start, "swap").replace(ready, start).replace("swap", ready),
    host.replace(start, start + "\nmakeIsland(ride.area, scene, samples);"),
    host.replace(ready + "\n  " + cancel, ready),
    host.replace(ready, serial),
    attachReserve(host),
  ]) assert.throws(() => attachReserve(unsafe), /startup changed/);
});
