import assert from "node:assert/strict";
import { test } from "node:test";
import { Vector3 } from "three";
import { tunnelRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { inspectCourse, terrain } from "../../scripts/roads/geometry.mjs";
import { surfaceAt, foundationGap } from "../../scripts/roads/contact.mjs";
import { installSpace } from "../../scripts/roads/space.mjs";

// The uncut terrain can be above an uphill edge. The rendered cut is
// below it. Check the actual support without treating that hill as a pad.
function checkSlab(scene, g, p) {
  const { spans, cap } = g.userData.boreRoof;
  const pad = foundationGap(scene, p, 35, "road-details");
  const pos = g.attributes.position;
  let n = 0;
  for (let i = 0; i < spans.length; i += 2)
    for (let k = spans[i]; k < spans[i + 1]; k += 3) {
      const ids = [0, 1, 2].map((j) => g.index.getX(k + j));
      if (!ids.every((id) => cap.has(id))) continue;
      const c = new Vector3();
      for (const id of ids) c.add(new Vector3().fromBufferAttribute(pos, id));
      c.multiplyScalar(1 / 3);
      const x = (c.x - p.x) * 69,
        z = (c.z - p.z) * 69;
      if (Math.hypot(x, z) > 20) continue;
      assert.ok(pad(x, z, c.y * 69, -Infinity) < 0.1, JSON.stringify({ x, z }));
      n++;
    }
  assert.ok(n >= 8, n);
}

const tools = {};
installSpace(tools);
for (const sharedHeight of [false, true]) {
  for (const [id, m, limit = 6.95] of [
    ["okita", 38.98, 7.5],
    ["bangoe", 212],
    ["nishihara-n", 76.24],
    ["nishihara-s", 163.26],
    ["shikina-w", 560.86],
    ["shikina-e", 116.98],
  ]) {
    const label = sharedHeight ? "共有標高" : "通常標高";
    test(
      label + " " + id + " 坑内の有効幅を確保し、上空でも地上路を残す",
      async () => {
        const c = tunnelRoutes().find((q) => q.id === "pass-" + id + "-car");
        await inspectCourse(
          { ...c, metres: m },
          async ({ at, g, length, scene, update }) => {
            const main = scene.children.find((x) => x.geometry === g);
            const overhead = (main.material.userData.overhead = { value: 0 });
            const t = m / length;
            if (id === "okita") {
              const i = Math.round(t * (g.attributes.position.count / 2 - 1));
              assert.equal(g.userData.boreFit?.[i], 1);
            }
            const p = at(t);
            const base = g.userData.deck(t) * 69;
            const road = { at, length, t, deck: g.userData.deck };
            const camera = { position: new Vector3(), userData: { road } };
            let level;
            await update(1);
            for (const value of [0, 1, 0]) {
              overhead.value = value;
              await update(t);
              scene.updateMatrixWorld(true);
              const lining = scene.getObjectByName("road-lining");
              assert.equal(lining.visible, !value);
              const branch = scene.children.find(
                (x) => x.geometry?.attributes.carriage,
              );
              assert.ok(branch.visible);
              if (!value && id === "okita")
                checkSlab(scene, branch.geometry, p);
              const y = surfaceAt(branch.geometry, p.x, p.z, 0, 0, 12)(0, 0);
              assert.ok(
                y - base > 6.35 && y - base < limit,
                JSON.stringify({ y, base }),
              );
              if (level === undefined) level = y;
              assert.equal(y, level);
              assert.equal(g.userData.deck(t) * 69, base);
              if (value) continue;
              const range = [Math.floor(2 * m) - 46, Math.ceil(2 * m) + 46];
              const space = tools.inspectRoadSpace(scene, main, camera, range);
              assert.ok(space.bore > 55);
              assert.equal(space.contacts, 0, JSON.stringify(space.groups));
              assert.equal(space.overlap, 0, JSON.stringify(space.groups));
            }
          },
          {
            ...(sharedHeight ? {} : { height: terrain(c.area) }),
            sharedHeight,
            portalPairs: true,
            hillside: false,
          },
        );
      },
    );
  }
}
