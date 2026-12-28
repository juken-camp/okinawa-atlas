import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  network,
  connection,
  pathClear,
  visitSpan,
} from "../drive/utility-network.ts";
import { distribution, lattice, monopole } from "../drive/utility-support.ts";
import lookup from "../drive/power-kinds.json" with { type: "json" };

const source = readFileSync(new URL("../public/power.json", import.meta.url));
const data = JSON.parse(source);
const scene = network(data);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " vs " + b);
test("既存の架線2配列を保ったままOSMの支点属性を照合", () => {
  assert.equal(
    createHash("sha256").update(source).digest("hex"),
    lookup.source,
  );
  assert.deepEqual(
    data.map((a) => a.length),
    [445, 1638],
  );
  assert.equal(scene.posts.length, 1706);
  assert.equal(scene.posts.length, lookup.labels.length);
  assert.equal(scene.lines.length, data[1].length);
  assert.deepEqual(
    scene.posts.reduce((a, p) => {
      a[p.kind] = (a[p.kind] ?? 0) + 1;
      return a;
    }, {}),
    { T: 1115, P: 445, "-": 142, X: 3, G: 1 },
  );
  assert.ok(scene.posts.filter((p) => p.kind === "T").every((p) => p.h === 22));
  for (const [i, { a, b }] of scene.lines.entries()) {
    assert.deepEqual([a.x, a.z, b.x, b.z, a.h], data[1][i]);
    assert.equal(b.h, a.h);
  }
  for (const [x, z] of data[0])
    assert.ok(
      scene.posts.some((p) => p.x === x && p.z === z && p.kind === "P"),
    );
  assert.deepEqual(data, JSON.parse(source));
  assert.ok(network([[[2, 3]], []]).posts.every((p) => p.kind === "-"));
});

test("支柱の腕は直線と折れ点で電線に直交、逆向きの地物でも3本の順序を維持", () => {
  for (const axis of [0, 0.47, 1.57, 2.49, Math.PI, -1.16]) {
    const x = Math.sin(axis),
      z = Math.cos(axis);
    const line = [0, 0, x, z, 10],
      rev = [x, z, 0, 0, 10],
      bend = [x, z, x + Math.sin(axis + 0.4), z + Math.cos(axis + 0.4), 10];
    const a = network([[], [line, bend]], "PPP").posts;
    const b = network([[], [bend, rev]], "PPP").posts;
    const u = connection(a[0], 1),
      v = connection(a[0], -1);
    close(x * (u.x - v.x) + z * (u.z - v.z), 0);
    close(Math.abs(Math.cos(a[1].angle - b[0].angle)), 1);
    close(Math.abs(Math.cos(a[1].angle - axis - 0.2)), 1);
  }
});
test("1,638区間の両端が接続金具に一致し、たるみを付けた各分割点で線の間隔を保つ", () => {
  for (const span of scene.lines) {
    const wires = [];
    visitSpan(span, 0.1, 0.14, wires);
    const len = span.steps * 6;
    assert.equal(wires.length, len * (span.single ? 1 : 3));
    const phases = span.single ? [0] : [-1, 0, 1];
    for (const [i, phase] of phases.entries()) {
      const start = connection(span.a, phase),
        end = connection(span.b, span.flip ? -phase : phase);
      const j = i * len;
      close(wires[j], start.x);
      close(wires[j + 1], 0.1 + start.h);
      close(wires[j + 2], start.z);
      close(wires[j + len - 3], end.x);
      close(wires[j + len - 2], 0.14 + end.h);
      close(wires[j + len - 1], end.z);
      close(wires[j + len / 2 + 1], 0.12 + 0.5 * (start.h + end.h) - span.drop);
      for (let k = j; k < j + len; k += 6) {
        if (k > j)
          assert.deepEqual(wires.slice(k - 3, k), wires.slice(k, k + 3));
        if (i) {
          const u = wires[k] - wires[k - len],
            v = wires[k + 2] - wires[k - len + 2];
          assert.ok(Math.hypot(u, v) * 69 > 0.42);
        }
      }
    }
  }
});
test("塔の広い脚が通行帯や歩道に近づくときは細い支柱を優先", () => {
  const p = {
    count: 2002,
    getX: (i) => ((i % 2) * 6 - 3) / 69,
    getZ: (i) => ((Math.floor(i / 2) - 500) * 2) / 69,
  };
  const w = { count: 2002, getX: () => 6 };
  assert.equal(pathClear(8 / 69, 1 / 69, p, w, 0.5), false);
  assert.equal(pathClear(8 / 69, 1 / 69, p, w, 0.3), false);
  assert.equal(pathClear(10 / 69, 1 / 69, p, w, 0.5), true);
  assert.equal(
    pathClear(10 / 69, 1 / 69, p, { ...w, getX: () => 12 }, 0.5),
    false,
  );
  assert.equal(pathClear(10 / 69, 1 / 69, p, { ...w, count: 0 }, 0.5), false);
});

test("Blenderで軽量化した金物と鋼材は有限で、遠景では面を削減", () => {
  function measure(build) {
    let count = 0;
    let high = 0;
    function point(p) {
      assert.ok(p.length === 3 && p.every(Number.isFinite));
      high = Math.max(high, p[1]);
    }
    const color = (v) =>
      assert.ok(Number.isInteger(v) && v >= 0 && v <= 0xffffff);
    const recorder = {
      tri(a, b, c, tint) {
        [a, b, c].forEach(point);
        color(tint);
        count++;
      },
      quad(a, b, c, d, tint) {
        [a, b, c, d].forEach(point);
        color(tint);
        count += 2;
      },
      box(x, y, z, w, h, d, tint) {
        point([x, y + h / 2, z]);
        assert.ok(w * h * d > 0);
        color(tint);
        count += 12;
      },
    };
    build(recorder);
    return { count, high };
  }
  const small = (detail, drum) =>
    measure((b) => distribution(b, [0, 0, 0], 0.37, drum, detail, true));
  assert.ok(small(true, true).count < 1600 && small(true, true).count > 1000);
  assert.ok(small(false, true).count < small(true, true).count * 0.25);
  assert.ok(small(true, false).high > 9.8 && small(true, false).high < 10.1);
  const steel = measure((b) => lattice(b, true));
  assert.ok(steel.high <= 22.1 && steel.high > 21.95 && steel.count < 1300);
  assert.ok(measure((b) => lattice(b, false)).count < steel.count * 0.65);
  assert.ok(measure((b) => monopole(b, false)).high >= 21.9);
});
