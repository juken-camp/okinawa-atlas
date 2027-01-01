import assert from "node:assert/strict";
import { test } from "node:test";
import { BufferGeometry } from "three";
import { BRIDGE, UNPAVED } from "../../drive/street-profile.ts";
import { network } from "../../drive/roads/network.ts";
import { skewSeats, terminalSeat } from "../../drive/roads/skew-seat.ts";

function fixture(g, opt = {}) {
  const end = 34.5,
    level = opt.low ? 6 : 9;
  const span = {
    way: 3,
    section: [5.5, 0.5, 0.5, 1.5, 0],
    line: [
      [-64, 0, 0],
      [0, 0, end],
    ],
    grade: [
      [0, level, 0],
      [end, level, 0],
    ],
    supports: [end],
    ...opt.design,
  };
  const upper = [
    7,
    -0.5,
    0,
    0,
    0,
    BRIDGE,
    { layer: opt.layer ?? 1 },
    { span, start: 0, end },
  ];
  const road = [7, 0, 0, (opt.run ?? 27) / 69, 0, 64];
  const cross = [
    5,
    ((opt.x ?? -7) - 14) / 69,
    -10 / 69,
    ((opt.x ?? -7) + 14) / 69,
    10 / 69,
    opt.bits ?? 0,
    { layer: opt.under },
  ];
  if (opt.reverse) {
    upper.splice(1, 4, 0, 0, -0.5, 0);
    upper[7] = { span, start: end, end: 0 };
    road.splice(1, 4, 27 / 69, 0, 0, 0);
    cross.splice(1, 4, 7 / 69, 10 / 69, -21 / 69, -10 / 69);
  }
  const rows = [upper, road, cross];
  if (opt.fork) rows.push([5, 0, 0, 0, 0.5, 0]);
  const result = skewSeats(network(rows), g);
  return { result, seat: terminalSeat(g, span, end) };
}

test("橋台を実際の取付け上に限って移し、原線の向き・読込順で変えない", () => {
  const g = new BufferGeometry();
  const a = fixture(g),
    b = fixture(g, { reverse: true });
  assert.equal(a.result.length, 1);
  assert.ok(a.seat.x * 69 > 3 && a.seat.x * 69 < 10);
  assert.equal(a.seat.z, 0);
  for (const k of ["x", "z", "nx", "nz", "top", "width"])
    assert.ok(Math.abs(a.seat[k] - b.seat[k]) < 1e-9, k);
});
test("交差が不明、支点が既知、または新しいグラフから根拠が消えたら橋台を動かさない", () => {
  for (const opt of [
    { layer: 0 },
    { x: 5 },
    { x: -24 },
    { bits: BRIDGE },
    { bits: UNPAVED },
    { under: 1 },
    { fork: true },
    { run: 6 },
    { low: true },
    { design: { bearings: [1, 33.5] } },
    { design: { banks: [{}] } },
    { design: { pair: { mate: 4 } } },
  ]) {
    const g = new BufferGeometry();
    assert.ok(fixture(g).seat);
    const q = fixture(g, opt);
    assert.equal(q.result.length, 0, JSON.stringify(opt));
    assert.equal(q.seat, undefined);
  }
});
