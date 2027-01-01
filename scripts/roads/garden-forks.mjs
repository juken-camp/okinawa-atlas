// Run from the project root, with the actor assets actually used in the scene.
// Intersect the opaque trunk mesh with a 1.81 m plane instead of testing only
// vertices. The low fork of the older example contains sparse long triangles.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
function measure(file, material, variants, scaleFactor) {
  const bytes = readFileSync(file);
  const end = 20 + bytes.readUInt32LE(12);
  const model = JSON.parse(bytes.toString("utf8", 20, end));
  const { translation, scale, mesh } = model.nodes[0];
  const primitives = model.meshes[mesh].primitives;
  const parts = primitives.map((p) => model.accessors[p.attributes.POSITION]);
  const lo = Math.min(...parts.map((a) => a.min[1]));
  const height = (Math.max(...parts.map((a) => a.max[1])) - lo) * scale[1];
  function read(id, count) {
    const a = model.accessors[id],
      b = model.bufferViews[a.bufferView];
    assert.ok(a.componentType === 5123 && !a.normalized);
    const base = end + 8 + (b.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Array.from({ length: a.count }, (_, i) =>
      Array.from({ length: count }, (_, j) =>
        bytes.readUInt16LE(base + i * (b.byteStride ?? count * 2) + j * 2),
      ),
    );
  }
  const part = primitives.find(
    (p) => model.materials[p.material].name === material,
  );
  assert.ok(part);
  const vertices = read(part.attributes.POSITION, 3).map((v) =>
    v.map(
      (x, i) =>
        (i === 1 ? (x - lo) * scale[i] : x * scale[i] + translation[i]) /
        height,
    ),
  );
  const index = read(part.indices, 1).flat();
  const dip = /h\s*\*\s*0\.0165/.test(readFileSync("drive/props.ts", "utf8"))
    ? 0.0165
    : 0;
  const forks = [
    [1.11, 0.13, -0.94],
    [1.31, 0.13, -0.61],
    [1.62, 0.11, -0.75],
    [1.37, 0.09, -0.27],
    [1.7, 0.06, -0.3],
    [1.51, 0.06, 0.15],
  ];
  for (const k of variants) {
    const h = (4.4 + 0.12 * (k % 9)) * scaleFactor;
    const [base, coefficient, station] = forks[k / 3];
    for (const seed of [-1, 0, 1]) {
      const points = vertices.map(([x, y, z]) => {
        x *= h * (1 + 0.115 * seed);
        z *= h * (1 - 0.085 * seed);
        return [
          x * Math.cos(k) + z * Math.sin(k),
          h * (y * (1 + dip) - dip),
          z * Math.cos(k) - x * Math.sin(k),
        ];
      });
      let reach = [-Infinity];
      for (let i = 0; i < index.length; i++) {
        const a = points[index[i]];
        const b = points[index[i % 3 === 2 ? i - 2 : i + 1]];
        if (a[1] >= 0.14 && a[1] <= 1.81 && a[0] > reach[0]) reach = a;
        for (const level of [0.14, 1.81]) {
          if (a[1] > level === b[1] > level) continue;
          const fraction = (level - a[1]) / (b[1] - a[1]);
          const p = a.map((x, j) => x + (b[j] - x) * fraction);
          if (p[0] > reach[0]) reach = p;
        }
      }
      const room = base + coefficient * seed;
      assert.ok(room + 1e-6 >= reach[0] && Math.abs(station - reach[2]) <= 0.4);
      console.log(
        JSON.stringify({
          k,
          n: vertices.length,
          dip,
          seed,
          reach,
          room,
          station,
        }),
      );
    }
  }
}
measure("public/tree.glb", "island_tree_01", [0, 6, 12], 1.12);
measure("public/kokusai/tree.glb", "island_tree_02", [3, 9, 15], 1.25);
