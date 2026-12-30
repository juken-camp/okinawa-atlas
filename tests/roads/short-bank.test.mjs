import test from "node:test";
import assert from "node:assert/strict";
import { joinBanks } from "../../drive/roads/bank-gaps.ts";
import { network } from "../../drive/roads/network.ts";
import { BRIDGE } from "../../drive/street-profile.ts";

// A dry road on a hillside can momentarily level off. The two
// approaches are still visible in the same set of road stations.
function slope(obstacle, direction = 1) {
  const line = (x, z, u, v, bits = 0) => [
    3,
    x / 69,
    z / 69,
    u / 69,
    v / 69,
    bits,
  ];
  const main = line(-20, 0, 85, 0, obstacle === "bridge" ? BRIDGE : 0);
  const side = line(29, -14, 29, 14);
  const ways = [line(-45, 0, -20, 0), main, line(85, 0, 104, 0)];
  if (obstacle === "road") ways.push(side);
  if (obstacle === "junction") ways.push(line(85, 0, 85, 15));
  const graph = network(ways);
  const e = graph.links.get(main);
  const paths = obstacle === "path" ? network([side]) : undefined;
  const a = 12,
    b = obstacle === "long" ? 26 : 20,
    n = obstacle === "pair" ? 49 : b + 13;
  const samples = Array.from({ length: n }, (_, i) => ({
    index: i,
    m: i * 1.5,
    x: (4 + i * 1.5) / 69,
    z: 0,
    nx: 0,
    nz: -1,
    width: 3,
    vergeL: 0.38,
    vergeR: 0.38,
    link: e,
    bits: e.bits,
  }));
  if (obstacle === "layer") e.detail = { layer: 1 };
  if (obstacle === "span") samples[a - 5].span = {};
  const lift = new Float32Array(n);
  if (obstacle === "lift") lift[b + 3] = 4.2;
  if (obstacle === "sparse") for (let i = 0; i < a; i++) samples[i].m -= 4;
  const under = new Uint8Array(n);
  if (obstacle === "tunnel") under[b + 3] = 1;
  const soil = Float32Array.from(samples, (_, i) =>
    i === a || i === b ? 4.2 : i < a || i > b ? 2.9 : 0,
  );
  if (obstacle === "missing") soil[a - 6] = 0;
  if (obstacle === "shallow") soil[b + 4] = 0.1;
  if (obstacle === "pair") {
    soil[28] = soil[36] = 4.2;
    soil.fill(0, 29, 36);
  }
  const levels = Array.from(soil);
  const ground = (s) => (obstacle === "gap" && s.index === a + 3 ? 0 : 5);
  function y(s) {
    const approach = obstacle === "flat" ? 0.013 : 0.11;
    const front = approach * Math.min(0, s.m - samples[a].m);
    const middle =
      0.023 *
      Math.min(Math.max(0, s.m - samples[a].m), samples[b].m - samples[a].m);
    const rear =
      (obstacle === "turn" ? -0.012 : approach) *
      Math.max(0, s.m - samples[b].m);
    const pocket =
      obstacle === "pair"
        ? (approach - 0.023) * Math.max(0, Math.min(12, s.m - samples[28].m))
        : 0;
    return 52 + direction * (front + middle + rear - pocket);
  }
  const runs = joinBanks(
    {
      graph,
      paths,
      under,
      sea: () => (obstacle === "wet" ? -7 : -90),
      walls: obstacle === "wall" ? [[29 / 69, -8 / 69, 29 / 69, 8 / 69]] : [],
    },
    samples,
    y,
    soil,
    levels,
    ground,
    lift,
  );
  if (obstacle === "pair") return runs;
  return levels.slice(a + 1, b);
}
test("急坂の途中で勾配が緩む短い区間は前後の乾いた路床につなぐ", () => {
  for (const sign of [-1, 1]) assert.ok(slope("", sign).every((v) => v === 5));
});
test("十分に続く同じ向きの坂と両側の安全な路床がなければ保留する", () => {
  for (const obstacle of [
    "flat",
    "turn",
    "missing",
    "shallow",
    "long",
    "span",
    "sparse",
    "lift",
    "tunnel",
    "layer",
    "junction",
    "bridge",
    "path",
    "road",
    "wet",
    "wall",
    "gap",
  ])
    assert.ok(
      slope(obstacle).every((v) => v === 0),
      obstacle,
    );
});
test("隣り合う短い区間の法面を、共通の路床で重ねない", () => {
  const runs = slope("pair");
  assert.equal(runs.length, 2);
  const [[first, a], [b, last]] = runs;
  assert.ok(first < 12 && last > 36);
  assert.ok(a >= 20 && a <= b && b <= 28);
});
