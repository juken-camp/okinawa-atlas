import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { walkRows, selectSides } from "../../drive/roads/walk-plan.ts";
import files from "../../drive/roads/tiles.json" with { type: "json" };
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { courses } from "../../scripts/roads/courses.mjs";

const load = (name) => gunzipSync(readFileSync("public/" + name + ".bin"));
test("歩道の左右の索引を全区画の元行と照合し、他区画や不正な行を拒否", () => {
  const parents = new Map();
  assert.deepEqual(
    readdirSync("public/roads/a1").sort(),
    files.a1.map((id) => id + ".bin"),
  );
  for (const id of files.a1) {
    const packet = JSON.parse(load("roads/a1/" + id));
    const parent = id
      .split("-")
      .map((x) => Math.floor(+x / 2))
      .join("-");
    if (!parents.has(parent)) {
      const raw = load("lanes/" + parent);
      parents.set(parent, {
        hash: createHash("sha256").update(raw).digest("hex"),
        rows: JSON.parse(raw),
        seen: new Set(),
      });
    }
    const { hash, rows, seen } = parents.get(parent);
    assert.equal(hash, packet[2]);
    const votes = walkRows(id, packet);
    assert.ok(votes?.length, id);
    for (const [i, side, x, z, a, b] of votes) {
      assert.ok(!seen.has(i));
      seen.add(i);
      const row = rows[i];
      assert.equal(x, row[1]);
      assert.equal(z, row[2]);
      if (side) {
        assert.ok(row[0] > 0);
        assert.equal(x + a, row[3]);
        assert.equal(z + b, row[4]);
      } else assert.ok(row[0] < 0);
    }
    assert.equal(walkRows(id + "9", packet), undefined);
    for (const invalid of [
      [1, 4, 0, 0, 3, 2],
      [0, 0, 0, 0, 180],
      [3, 1, 0, 0, 0, 0],
      [0, -1, 0, 0, 1.2, 1],
    ])
      assert.equal(walkRows(id, [1, id, hash, [invalid]]), undefined);
  }
});
test("歩道記録が途切れても直進。反対側に連続する根拠と横断位置が揃えば移る", () => {
  const e = new Int8Array(520).fill(1),
    b = new Uint8Array(e.length);
  e.fill(0, 210, 260);
  e.fill(-1, 260);
  let p = selectSides(e, b, 1.5);
  assert.ok(p.every((s) => s === p[0]));
  b[238] = 1;
  p = selectSides(e, b, 1.5);
  assert.equal(p[237], 1);
  assert.equal(p[238], -1);
  e.fill(1, 400, 415);
  b[400] = b[415] = 1;
  assert.deepEqual(selectSides(e, b, 1.5), p);
  e.fill(-3, 155, 158);
  b.fill(0);
  assert.ok(selectSides(e, b, 1.5).every((d) => d === -1));
});
test("同じ経路のシークで索引を再取得せず、車では転送ゼロ", async () => {
  for (const id of ["shuri", "chatan"]) {
    const c = courses.find((c) => c.id === id);
    await inspectCourse(c, async ({ g, update, requests }) => {
      const pages = () =>
        requests.filter((p) => p.startsWith("roads/a1/")).length;
      const initial = pages(),
        side = g.userData.walkSides;
      if (c.mode === "car") assert.equal(initial, 0);
      else {
        assert.equal(g.userData.walkPlanStatus, "ready");
        assert.ok(initial > 0 && initial <= 4);
      }
      for (const f of [0, 0.25, 0.72, 0.5, 1, 0]) await update(f);
      assert.equal(pages(), initial);
      assert.equal(side, g.userData.walkSides);
    });
  }
});
