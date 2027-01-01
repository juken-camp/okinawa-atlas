import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { walkingRoom } from "../drive/walk-yield.ts";
import { walkingLine } from "../drive/walk-flow.ts";
import { passOffset } from "../drive/street-life.ts";

const step = 1.5, n = 72, length = step * n;
const metres = 69, ox = 832, oz = -2103;
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Only the public pair midpoints and widths are inputs. No triangles,
// materials, edge ordering or private road metadata are needed here.
function strip({ turn = false, swap = false, change = false } = {}) {
  const g = new BufferGeometry();
  const vertices = [], widths = [];
  const room = walkingRoom();
  const at = (d) => turn && d > 0 ? [0, d] : [d, 0];
  function sample(d) {
    const [x, z] = at(d), [x0, z0] = at(d - 1), [x1, z1] = at(d + 1);
    const r = Math.hypot(x1 - x0, z1 - z0);
    const m = length / 2 + d;
    const w = change ? (Math.round(m / step) <= n / 2 ? 5 : 8) : 6;
    return { m, w, x, z, dx: (x1 - x0) / r, dz: (z1 - z0) / r };
  }
  for (let j = 0; j <= n; j++) {
    const p = sample(step * (j - n / 2));
    const span = 7 + j % 4;
    for (const s of swap ? [-span, span] : [span, -span]) {
      vertices.push((ox + p.x + s * p.dz) / metres, 0, (oz + p.z - s * p.dx) / metres);
      widths.push(p.w);
    }
  }
  g.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  g.setAttribute("roadWidth", new Float32BufferAttribute(widths, 1));
  const follow = (d, side = -1, dir = 1, ex = 100, ez = 100) =>
    room.follow(sample(d), side, dir, 8, ex, ez, g, length, ox, oz, metres);
  return { g, room, sample, follow };
}

test("交差点の内側で足が逆走せず、向きも連続して幅の異なる歩道を曲がる", () => {
  const { follow, g } = strip({ turn: true, change: true });
  const reversed = strip({ turn: true, change: true, swap: true });
  const { position, roadWidth } = g.attributes;
  const before = [position.array.slice(), roadWidth.array.slice()];
  const fixed = follow(0.75);
  for (const side of [-1, 1]) {
    for (const dir of [-1, 1]) {
      let last;
      for (let i = -320; i <= 320; i++) {
        const d = i / 40;
        const next = follow(d, side, dir);
        const mirrored = reversed.follow(d, side, dir);
        assert.deepEqual(mirrored, next);
        if (last) {
          const step = distance(next, last);
          const forward = dir * ((next.x - last.x) * Math.sin(next.yaw) +
            (next.z - last.z) * Math.cos(next.yaw));
          assert.ok(step < 0.07, `step ${d} ${side} ${dir} ${step}`);
          assert.ok(forward > -0.002, `reverse ${d} ${side} ${dir} ${forward}`);
          assert.ok(Math.abs(angle(next.yaw - last.yaw)) < 0.135, `yaw ${d}`);
        }
        last = next;
      }
    }
  }
  assert.deepEqual(fixed, follow(0.75));
  assert.deepEqual(before, [position.array, roadWidth.array]);
});

test("直線の幅の切替と追い越し時の進路変更が連続し、近い障害物は避ける", () => {
  const { follow } = strip({ change: true });
  const before = follow(0.75 - 1e-6), after = follow(0.75 + 1e-6);
  assert.ok(distance(before, after) < 1e-4);
  const f = strip();
  let previous;
  for (let i = -150; i <= 150; i++) {
    const q = f.follow(0, -1, 1, 1, 3.925 + i / 100);
    assert.ok(q.z >= 3.35 && q.z <= 4.5);
    if (previous) assert.ok(distance(q, previous) < 0.04);
    previous = q;
  }
  const open = f.follow(0);
  f.room.reset([], [0, open.z]);
  assert.ok(f.follow(0).z > open.z + 0.5);
  f.room.reset([], []);
  assert.deepEqual(f.follow(0), open);
});

test("別方式の歩道や欠落した地物では以前の配置を正確に維持する", () => {
  const { follow, sample, room, g } = strip({ change: true, turn: true });
  const d = 0.749, p = sample(d), line = walkingLine(p.w, 1, p.m, 8);
  const eyeX = p.x - p.dz * line + 1.2 * p.dx;
  const eyeZ = p.z + p.dx * line + 1.2 * p.dz;
  const gap = Math.hypot(eyeX - p.x + line * p.dz, eyeZ - p.z - line * p.dx);
  const lateral = -((eyeX - p.x) * p.dz - (eyeZ - p.z) * p.dx);
  const amount = room.nudge(p, -1, passOffset(p.w, gap, lateral, line));
  const original = { x: p.x - amount * p.dz, z: p.z + amount * p.dx, yaw: Math.atan2(p.dx, p.dz) };
  const value = () => follow(d, -1, 1, eyeX, eyeZ);
  assert.notDeepEqual(value(), original);
  g.userData.footLift = () => 0.13;
  assert.deepEqual(value(), original);
  delete g.userData.footLift;
  const widths = g.getAttribute("roadWidth");
  widths.setX(n + 1, NaN);
  assert.deepEqual(value(), original);
  g.deleteAttribute("roadWidth");
  assert.deepEqual(value(), original);
  g.deleteAttribute("position");
  assert.deepEqual(value(), original);
});
