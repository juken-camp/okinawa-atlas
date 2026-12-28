// Bound the horizontal reach of the low branches in the EXISTING tree.glb
// used by scenery.ts. No textures, changes to the model or distribution.
// Normalization and yaw/scale variations follow the player's props.ts.
import { readFileSync } from "node:fs";
const glb = readFileSync("public/tree.glb");
const end = 20 + glb.readUInt32LE(12);
const model = JSON.parse(glb.toString("utf8", 20, end));
const { translation: T, scale: S, mesh } = model.nodes[0];
const parts = model.meshes[mesh].primitives.map(
  (p) => model.accessors[p.attributes.POSITION],
);
const min = Math.min(...parts.map((a) => a.min[1]));
const height = (Math.max(...parts.map((a) => a.max[1])) - min) * S[1];
const coords = [];
for (const a of parts) {
  const b = model.bufferViews[a.bufferView];
  if (a.componentType !== 5123 || a.type !== "VEC3" || !b.byteStride)
    throw Error("Unexpected tree format");
  for (let i = 0; i < a.count; i++) {
    const p =
      end + 8 + (b.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * b.byteStride;
    coords.push(
      T.map(
        (v, k) =>
          (glb.readUInt16LE(p + k * 2) * S[k] + (k === 1 ? -min * S[1] : v)) /
          height,
      ),
    );
  }
}
for (const k of [0, 6, 12]) {
  const h = (4.4 + 0.12 * (k % 9)) * 1.12;
  const near = coords.filter((v) => v[1] * h <= 1.92);
  const values = [];
  for (const sign of [-1, 1])
    for (const seed of [-1, 1]) {
      const reach = ([x, , z]) =>
        sign *
        h *
        (x * (1 + 0.115 * seed) * Math.cos(k) +
          z * (1 - 0.085 * seed) * Math.sin(k));
      values.push(+Math.max(...near.map(reach)).toFixed(3));
    }
  console.log({
    variant: k,
    height: +h.toFixed(3),
    lowVertices: near.length,
    reach: values,
  });
}
