// Pair the same graph and the same cuts. Keep all holes in the
// denominator and fail closed if either model dropped or moved a pin.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function load(file) {
  const data = new Map();
  for (const { id, station, unit, arms } of readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse)) {
    for (const { key, rows } of arms) {
      const label = [id, station, key].join("/");
      assert.ok(!data.has(label), "duplicate " + label);
      data.set(label, { id, unit, rows });
    }
  }
  assert.ok(data.size, "empty survey");
  return data;
}
function pair(errors) {
  const d = errors.sort((a, b) => a - b);
  return [0.5, 0.95].map((q) =>
    d.length ? +d[Math.ceil(q * d.length) - 1].toFixed(3) : null,
  );
}
const [base, after] = process.argv.slice(2).map(load);
assert.deepEqual(new Set(base.keys()), new Set(after.keys()));
const groups = new Map();
for (const [key, a] of base) {
  const b = after.get(key);
  assert.equal(a.unit, b.unit);
  assert.equal(a.rows.length, b.rows.length);
  for (const id of ["all", a.id]) {
    if (!groups.has(id))
      groups.set(id, { links: 0, paired: 0, rows: 0, pairs: [] });
    const group = groups.get(id);
    group.links++;
    group.rows += a.rows.length;
    if (a.rows.some((r) => r.gsi)) group.paired++;
    for (const [i, first] of a.rows.entries()) {
      const second = b.rows[i];
      assert.equal(first.d, second.d);
      assert.deepEqual(first.gsi, second.gsi);
      if (first.gsi) group.pairs.push([first, second]);
    }
  }
}
for (const [id, { links, paired, rows, pairs }] of groups) {
  const metric = (...keys) =>
    [0, 1].map((j) =>
      pair(
        pairs.flatMap((r) =>
          keys.map((k) => {
            const error = Math.abs(r[j][k] - r[j].gsi[k]);
            assert.ok(Number.isFinite(error));
            return error;
          }),
        ),
      ),
    );
  console.log(
    JSON.stringify({
      id,
      links,
      paired,
      rows,
      count: pairs.length,
      centre: metric("centre"),
      edge: metric("left", "right"),
      width: metric("width"),
    }),
  );
}
