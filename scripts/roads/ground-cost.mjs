// CPU component of the terrain draw only. Alternate camera turns with
// crossings of the inner cell boundary. WebGL is timed by capture.mjs.
import { PerspectiveCamera, Matrix4 } from "three";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { streetGrid } from "../../drive/verge.ts";
import { focusTerrain } from "../../drive/roads/visibility.ts";
import { groundWindow } from "../../drive/roads/ground-window.ts";
const runs = Number(process.env.RUNS ?? 128);
if (!Number.isInteger(runs) || runs < 16)
  throw Error("Expected at least 16 samples");
function stats(a) {
  const b = a.toSorted((x, y) => x - y);
  return [0.5, 0.95, 1].map((q) => +b[Math.ceil(b.length * q) - 1].toFixed(3));
}
for (const c of selected()) {
  const m = +(process.env.STATION ?? c.metres);
  await inspectCourse({ ...c, metres: m }, async (ctx) => {
    const { g, at, length, height, update } = ctx;
    const t = m / length;
    await update(t);
    const { deck } = g.userData;
    const p = at(t),
      left = Math.floor(p.x / 128) * 128,
      top = Math.floor(p.z / 128) * 128;
    const field = streetGrid(
      left,
      top,
      Math.round(p.x / 2) * 2,
      Math.round(p.z / 2) * 2,
      height,
      { at, deck, length, t },
    );
    const crop = groundWindow(field);
    const model = new Matrix4().makeTranslation(left, 0, top);
    const cam = new PerspectiveCamera(83, 393 / 852, 0.002, 12);
    const stable = [],
      rebuild = [],
      frames = [],
      sent = [],
      uploaded = [];
    const original = field.index.count / 3;
    for (let k = -24; k < runs; k++) {
      const from = p.clone();
      // 20 m arc, eye at the same height as a seated passenger.
      const a = Math.floor(k / 4) * 0.72;
      from.x += 0.28 * Math.cos(a);
      from.z += 0.28 * Math.sin(a);
      cam.position.copy(from);
      cam.position.y = deck(t) + 1.55 / 69;
      cam.rotation.set(-0.11 + 0.1 * Math.cos(0.12 * k), k * 0.115, 0, "YXZ");
      cam.aspect = k % 3 === 0 ? 852 / 393 : 393 / 852;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
      const v = field.index.version;
      focusTerrain(deck, from);
      const changed = field.index.version !== v;
      const start = performance.now();
      crop.draw(cam, model);
      const count = Math.min(original, field.drawRange.count / 3);
      crop.restore();
      const elapsed = performance.now() - start;
      if (k >= 0) {
        frames.push(elapsed);
        (changed ? rebuild : stable).push(elapsed);
        sent.push(count);
        uploaded.push(count * 3 * field.index.array.BYTES_PER_ELEMENT);
      }
    }
    console.log(
      JSON.stringify({
        id: c.id,
        frames: runs,
        n: rebuild.length,
        ms: stats(frames),
        stable: stats(stable),
        rebuild: rebuild.length ? stats(rebuild) : null,
        original,
        sent: stats(sent),
        bytes: stats(uploaded),
      }),
    );
    field.dispose();
  });
}
