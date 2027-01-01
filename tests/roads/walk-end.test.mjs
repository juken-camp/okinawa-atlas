import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { plan, pathAt, project } from "../../scripts/roads/courses.mjs";
import { winding } from "../../scripts/roads/model.mjs";
import { checkSpanWalk } from "../../scripts/roads/span-walk-audit.mjs";
import { roadGeometry } from "../../drive/roads/ribbon.ts";

test("来間の終点手前2mmでも、歩行位置とその両側に案内面が続く", async () => {
  const course = {
    id: "kurima-endpoint",
    area: 2,
    mode: "walk",
    way: 1135091056,
    metres: 69,
    from: {
      lon: 125.25675842404351,
      lat: 24.720948381430794,
      name: "取付歩道",
    },
    to: { lon: 125.25739394510981, lat: 24.72118452857448, name: "来間大橋" },
  };
  const { route } = plan(course);
  assert.ok(route.length > 70.875 && route.length < 70.877);
  const tip = pathAt(route).at(1);
  assert.ok(Number.isFinite(tip.x));
  const audit = await checkSpanWalk(course, false);
  assert.ok(audit.count >= 25 && audit.tagged);
  assert.deepEqual(audit.problems, {});
});

// Synthetic chords at seven island-scale origins. Trip endpoints here
// are inputs to float conversion, not validation against survey data.
test("7地域相当の座標の直線で、端の丸めで両足の下を欠かず、断面と向きを保つ", (t) => {
  let seed = 241085;
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const origins = [
    [128.001, 26.589],
    [127.82, 26.389],
    [127.681, 26.239],
    [126.81, 26.33],
    [125.29, 24.8],
    [124.165, 24.365],
    [122.991, 24.46],
  ];
  const errors = [];
  let missing = 0,
    flipped = 0;
  for (const [lon, lat] of origins) {
    const centre = project({ lon, lat });
    for (let i = 0; i < 700; i++) {
      const from = centre
        .clone()
        .add(new Vector3(random() * 12, 0, random() * 12));
      const a = random() * Math.PI * 2,
        d = new Vector3(Math.cos(a), 0, Math.sin(a)),
        length = 3 + random() * 42;
      const at = (t) => from.clone().addScaledVector(d, (t * length) / 69);
      const g = roadGeometry(at, length, true, () => 0.9),
        pos = g.attributes.position;
      const w = winding(g);
      flipped += w.flipped + w.flat;
      assert.equal(g.index.count, 6 * (pos.count / 2 - 1));
      for (const j of [0, pos.count - 2]) {
        const sign = j ? 1 : -1,
          centre = at(+!!j).setY(pos.getY(j));
        const u = new Vector3().fromBufferAttribute(pos, j);
        const v = new Vector3().fromBufferAttribute(pos, j + 1);
        errors.push(69000 * u.clone().lerp(v, 0.5).distanceTo(centre));
        // Check at actual ground coordinates, independently of the
        // UV width and the projected length of the endpoint pair.
        const edge = v.clone().sub(u);
        for (const r of [-0.6, 0, 0.6]) {
          const x = centre.x - u.x + (r * d.z) / 69,
            z = centre.z - u.z - (r * d.x) / 69;
          if (sign * (x * edge.z - z * edge.x) < -1e-10) {
            missing++;
            break;
          }
        }
      }
      g.dispose();
    }
  }
  errors.sort((a, b) => a - b);
  const p = (q) => errors[Math.round(q * (errors.length - 1))];
  t.diagnostic(
    JSON.stringify({
      n: errors.length,
      missing,
      flipped,
      medianMm: p(0.5),
      p95Mm: p(0.95),
      maxMm: p(1),
    }),
  );
  assert.equal(missing, 0);
  assert.equal(flipped, 0);
  assert.ok(p(0.95) < 12 && p(1) < 20);
});
