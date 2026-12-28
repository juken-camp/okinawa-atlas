import { test } from "node:test";
import assert from "node:assert/strict";
import {
  runModel,
  centre,
  segment,
  testPath,
} from "../../scripts/roads/model.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { streetGrid } from "../../drive/verge.ts";

const height = (x, z) => (x - centre) * 0.12 + (z - centre) * 0.045;
const roads = [
  segment(5, -45, 0, 0, 0),
  segment(5, 0, 0, 45, 0),
  segment(5, 0, 0, 0, -30),
];

test("12 % の本線に接する枝道で、路面の上下差を小さく保つ", async () => {
  // The same T junction on an uphill and downhill, including the outside
  // of the branch. No other carriageway above the crossing.
  for (const sign of [-1, 1]) {
    await runModel({
      rows: roads,
      height: (x, z) => sign * height(x, z),
      inspect: ({ scene, g }) => {
        const branch = scene.children.find(
          (m) => m.geometry?.attributes.carriage,
        );
        assert.ok(branch);
        const cross = surfaceAt(branch.geometry, centre, centre);
        const main = surfaceAt(g, centre, centre);
        let worst = 0;
        for (let x = -2.3; x <= 2.31; x += 0.1) {
          const y = cross(x, -2.5),
            deck = main(x, -2.5);
          assert.ok(Number.isFinite(y + deck), "The road edges should meet");
          worst = Math.max(worst, Math.abs(y - deck));
        }
        assert.ok(worst < 0.045, "Vertical seam (m) " + worst);
      },
    });
  }
});

test("坂で後方の標本が前方の地形を過度に削らず、歩行面を覆わない", async () => {
  await runModel({
    rows: roads,
    height,
    inspect: ({ g }) => {
      const route = { deck: g.userData.deck, at: testPath, t: 0.5, length: 90 };
      const ground = streetGrid(0, 0, centre, centre, height, route);
      const ray = surfaceAt(ground, centre, centre);
      let high = -Infinity,
        low = Infinity;
      for (let m = -29; m <= 29; m++) {
        for (const d of [0, 0.8, 2, 4]) {
          const delta = ray(m, d) - route.deck(0.5 + m / 90) * 69;
          high = Math.max(high, delta);
          low = Math.min(low, delta);
        }
      }
      ground.dispose();
      assert.ok(high < -0.005, "Terrain above road (m) " + high);
      assert.ok(low > -0.32, "Excavation along uphill (m) " + low);
    },
  });
});
