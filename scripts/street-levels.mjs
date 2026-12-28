// Offline secondary index streams for the exact models loaded by the browser.
// Quantized vertices and the mirrored fronts have already been resolved by
// the shared loader. No replacement shapes or duplicate vertex attributes.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { MeshoptSimplifier as opt } from "meshoptimizer";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Vector3 } from "three";
import { modelParts } from "../drive/model-parts.ts";
import { identity, readSilhouettes } from "../drive/silhouette.ts";

// No raster sampling in this pipeline. Avoid requiring an image decoder.
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
await opt.ready;
const out = new Map();
for (const name of [
  "tree",
  "kokusai/tree",
  "street/kei",
  "street/taxi",
  "street/hatch",
  "street/road-lamp",
  "street/reservoir",
  "street/condenser",
  "street/solar",
]) {
  const raw = readFileSync("public/" + name + ".glb");
  const { scene } = await new GLTFLoader().parseAsync(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
    "",
  );
  const parts = modelParts(scene);
  const v = new Vector3();
  let total = 0,
    saved = 0;
  const tree = name.endsWith("tree"),
    maxHeight = tree ? 10 : name.includes("lamp") ? 9 : 2.3;
  for (const { mesh, base, steering } of parts) {
    const g = mesh.geometry;
    const n = g.attributes.position.count;
    const k = g.index.count / 3;
    const copies = steering ? 2 : 1;
    total += k * copies;
    if (
      k < 300 ||
      mesh.material.alphaTest > 0 ||
      mesh.material.name.endsWith("leaves")
    )
      continue;
    const key = identity(g);
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++)
      v.fromBufferAttribute(g.attributes.position, i)
        .applyMatrix4(base)
        .multiplyScalar(maxHeight)
        .toArray(a, i * 3);
    const indices = Uint32Array.from(g.index.array);
    const goal = Math.max(70, Math.round(k * (tree ? 0.24 : 0.165)));
    const max = tree ? 0.055 : 0.018;
    const [faces, err] = opt.simplify(indices, a, 3, goal * 3, max, [
      "ErrorAbsolute",
    ]);
    if (faces.length > indices.length * 0.8 || faces.length === 0) continue;
    assert.ok(err <= max && faces.length < 65536 && n < 65536);
    saved += (k - faces.length / 3) * copies;
    const chunk = Buffer.alloc(8 + faces.length * 2);
    chunk.writeUInt32LE(key);
    chunk.writeUInt16LE(n, 4);
    chunk.writeUInt16LE(faces.length, 6);
    faces.forEach((v, j) => chunk.writeUInt16LE(v, 8 + 2 * j));
    if (out.has(key)) assert.deepEqual(chunk, out.get(key));
    out.set(key, chunk);
    if (process.env.DETAIL)
      console.log(
        name,
        mesh.material.name,
        k,
        faces.length / 3,
        Math.round(err * 1000) + "mm",
      );
  }
  console.log(name, total, total - saved);
}
const data = Buffer.concat([...out.values()]);
assert.equal(
  readSilhouettes(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
  ).size,
  out.size,
);
console.log(data.length + " bytes / " + out.size + " parts");
writeFileSync("public/street/silhouettes.bin", data);
