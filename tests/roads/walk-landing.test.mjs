import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";

// Public walking graph. Reference heights are measured on the same
// alignment on trips continuing across the whole bridge.
const cases = [
  [
    "平安座海中大橋 東",
    127.91806136819588,
    26.331543572000967,
    127.9175484,
    26.3315465,
    8.3941,
    0,
  ],
  [
    "平安座海中大橋 西の屈曲",
    127.91421049422098,
    26.33175114588792,
    127.91473358898685,
    26.331749969412456,
    8.4862,
    1,
  ],
  [
    "瀬底大橋 本部",
    127.88094142641205,
    26.650189759871218,
    127.88056590621795,
    26.650369105462108,
    7.5424,
    0,
  ],
  [
    "古宇利大橋 3.25 m",
    128.01252,
    26.678202,
    128.01283079977225,
    26.678735563261437,
    6.9749,
    0,
  ],
  [
    "古宇利大橋 5.50 m",
    128.01252,
    26.678202,
    128.0128412327066,
    26.67875358379396,
    7.0283,
    0,
  ],
];
for (const [name, x, z, u, v, y, deck] of cases)
  for (const rev of [false, true]) {
    test(
      name + " 独立歩道の終端から橋上まで舗装が続く " + (rev ? "復" : "往"),
      async () => {
        const a = { lon: x, lat: z, name },
          b = { lon: u, lat: v, name };
        const c = {
          id: "near-walk",
          area: 0,
          mode: "walk",
          metres: 3,
          from: rev ? b : a,
          to: rev ? a : b,
        };
        await inspectCourse(
          c,
          async (ctx) => {
            const { g, at, length, update } = ctx;
            const t = (d) => (rev ? d / length : 1 - d / length);
            for (const focus of [3, 32, 3]) {
              await update(t(focus));
              assert.ok(Math.abs(g.userData.deck(t(0)) * 69 - y) < 0.05);
              assert.equal(g.userData.bridgeCount, deck);
              const { p, route, details, branches, ground, visible } =
                localSurfaces(ctx, rev ? 3 : length - 3, 15);
              const tip = at(t(0)),
                dir = tip
                  .clone()
                  .sub(at(t(0.5)))
                  .normalize();
              for (const h of [-0.26, 0, 0.26]) {
                let prev;
                for (let j = -8; j <= 32; j++) {
                  const d = j / 8;
                  const x = (tip.x - p.x) * 69 + dir.x * d + dir.z * h,
                    z = (tip.z - p.z) * 69 + dir.z * d - dir.x * h;
                  const guide = route(x, z, visible),
                    top = details(x, z);
                  const seen = Math.max(
                    top ?? -Infinity,
                    guide ?? -Infinity,
                    branches(x, z) ?? -Infinity,
                    ground(x, z),
                  );
                  if (j < 0) assert.equal(seen, guide);
                  if (j > 0) assert.ok(Number.isFinite(top));
                  if (prev !== undefined)
                    assert.ok(
                      Math.abs(seen - prev) < 0.05,
                      JSON.stringify({ h, d, seen, prev }),
                    );
                  prev = seen;
                }
              }
            }
          },
          { sharedHeight: rev },
        );
      },
    );
  }
