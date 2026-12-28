import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fittings, wallIndex } from "../drive/wall-span.ts";

function panel(index, x1, x2, y1, y2, y3 = y2, z = 0) {
  const a = [x1, y1, z],
    b = [x2, y1, z],
    c = [x2, y3, z],
    d = [x1, y2, z];
  index.add(a, b, c);
  index.add(a, c, d);
}

test("Only the connected wall supports a fitting at a setback or an opening", () => {
  const walls = wallIndex(),
    at = walls.register(0, 1, 0, 18, 0);
  panel(walls, -10, -2, 0, 20);
  panel(walls, -2, -1, 0, 3);
  panel(walls, -1, 10, 0, 15);
  panel(walls, -2, -1, 4, 20);
  panel(walls, -10, 10, 0, 24, 24, -0.5);
  assert.equal(at(-3, 0.1), 19);
  assert.equal(at(2, 0.1), 14);
  assert.equal(at(0, 15), 2);
  assert.equal(at(11, 0.1), 0);
  const f = fittings(at, 18, 28, 1);
  assert.equal(f.pipe, 14 - 0.12);
  assert.equal(f.sign, true);
  assert.equal(f.balcony, 1.88);
});
test("Fittings must fit across their width under a sloping roof, even across grid bins", () => {
  const walls = wallIndex(),
    at = walls.register(2, 0, 11, 42, Math.PI / 2);
  const a = [2, 0, 35],
    b = [2, 0, -13],
    c = [2, 16, -13],
    d = [2, 4, 35];
  walls.add(a, b, d);
  walls.add(b, c, d);
  assert.ok(Math.abs(at(-14, 4) - 6) < 0.00001);
  assert.equal(fittings(at, 42, 38, -1).sign, false);
  assert.ok(fittings(at, 42, 38, 1).pipe < 16);
  assert.ok(at(0, 12) >= 8.49);
  assert.ok(at(0, 12) <= 8.51);
});
test("PLATEAU pilot attachments follow the actual facade triangles, not the highest storey", () => {
  const dir = new URL("../public/kokusai/", import.meta.url);
  const data = JSON.parse(readFileSync(new URL("city.json", dir)));
  const raw = gunzipSync(readFileSync(new URL("city.bin", dir)));
  const rows = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  const n = rows.length / 6;
  const walls = wallIndex();
  const lookup = data.walls.map(([x, s, dx, ds, y, h]) => {
    const sample = (s + 100) / 5,
      i = Math.floor(sample);
    const axis =
      data.profile[i][0] * (1 + i - sample) +
      data.profile[i + 1][0] * (sample - i);
    const d = x < axis ? 1 : -1,
      w = Math.hypot(dx, ds) - 0.14;
    return {
      s,
      w,
      h,
      d,
      at: walls.register(x, y, -s, w, -Math.atan(dx / ds) + (d * Math.PI) / 2),
    };
  });
  const pos = (i) => [
    rows[i] * 0.01 - 300,
    rows[i + n] * 0.01 - 10,
    rows[i + n * 2] * 0.02 - 940,
  ];
  for (let i = 0; i < n; i += 3) {
    const a = pos(i),
      b = pos(i + 1),
      c = pos(i + 2);
    const u = b.map((x, j) => x - a[j]),
      v = c.map((x, j) => x - a[j]);
    const t = u.map(
      (x, j) =>
        u[(j + 1) % 3] * v[(j + 2) % 3] - u[(j + 2) % 3] * v[(j + 1) % 3],
    );
    if (Math.abs(t[1]) < Math.hypot(...t) * 0.08) walls.add(a, b, c);
  }
  const samples = lookup.map(({ s, w, h, d, at }) => ({
    s,
    w,
    h,
    ...fittings(at, w, h, d),
  }));
  const pipes = samples.filter((s) => s.w > 5);
  const clipped = pipes.filter((s) => s.pipe < s.h * 0.98 - 0.01);
  const bend = pipes.find((s) => s.s === 98.94);
  assert.equal(lookup.length, 136);
  assert.equal(
    n,
    data.buildings.reduce((n, b) => n + b[2], 0),
  );
  assert.equal(pipes.length, 107);
  assert.equal(clipped.length, 70);
  assert.equal(samples.filter((s) => !s.sign).length, 12);
  assert.ok(samples.every((s) => s.balcony > 0));
  assert.ok(Math.abs(bend.h * 0.98 - 26.96) < 0.01);
  assert.ok(pipes.every((s) => s.pipe > 0 && s.pipe <= s.h * 0.98));
  assert.ok(Math.abs(bend.pipe - 18.69) < 0.02);
});
