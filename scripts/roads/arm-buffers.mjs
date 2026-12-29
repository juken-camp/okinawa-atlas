// Run in both trees, then compare their JSONL. The route order, large
// seeks and direction reversals are identical. Hash actual typed bytes,
// including the side street's markings and any adaptive subdivisions.
import { createHash } from "node:crypto";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";

for (const c of selected()) {
  await inspectCourse(c, async ({ g, scene, update, length, t }) => {
    const spans = [t, Math.min(1, t + 72 / length), 0.5, 1, 0, t];
    for (const k of spans) {
      await update(k);
      const arms = scene.children.find((o) => o.geometry?.attributes.carriage);
      if (!arms) throw Error(c.id + " missing arm mesh");
      const meshes = [g, arms.geometry];
      for (const key of ["road-pavement", "road-details", "road-steel"]) {
        const part = scene.getObjectByName(key);
        if (part?.visible) meshes.push(part.geometry);
      }
      const digest = createHash("sha256");
      let bytes = 0;
      for (const mesh of meshes) {
        for (const [key, a] of Object.entries({
          ...mesh.attributes,
          index: mesh.index,
        })) {
          if (!a) continue;
          digest.update(
            key +
              " " +
              a.itemSize +
              " " +
              a.count +
              " " +
              a.array.constructor.name,
          );
          digest.update(a.array);
          bytes += a.array.byteLength;
        }
      }
      console.log(
        JSON.stringify([
          c.id,
          +length.toFixed(2),
          +(k * length).toFixed(3),
          meshes.length,
          arms.geometry.index?.count ?? 0,
          bytes,
          digest.digest("hex"),
        ]),
      );
    }
  });
}
