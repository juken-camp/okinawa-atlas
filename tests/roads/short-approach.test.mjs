import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
const shores = [
  [
    "ワルミ大橋・今帰仁",
    127.99307745049782,
    26.668239751719053,
    127.99353090392515,
    26.668034915819778,
    55.94,
  ],
  [
    "ワルミ大橋・屋我地",
    127.99684667064122,
    26.666551173748484,
    127.99638839040472,
    26.6667471631607,
    42.92,
  ],
  [
    "野甫大橋・伊平屋",
    127.93325512239375,
    26.997793344022057,
    127.9327619742125,
    26.997906562185513,
    9.2,
  ],
  // A stop before the bend. The bridge tangent must be checked
  // against the first approach segment, not the distant terminal.
  [
    "伊計大橋・曲線の手前",
    127.98894904647483,
    26.38651678663821,
    127.98897323634998,
    26.386327527210042,
    9.31,
  ],
  [
    "ワルミ大橋・屋我地島の取付",
    127.99684667064122,
    26.666551173748484,
    127.99651499063884,
    26.666691978464073,
    41.98,
    18,
  ],
];
for (const [name, x, z, u, v, target, run = 4] of shores) {
  const a = { name, lon: x, lat: z },
    b = { name, lon: u, lat: v };
  for (const rev of [false, true])
    test(
      name +
        " 橋の直前に発着しても橋台の壁に突き当たらない " +
        (rev ? "復" : "往"),
      async () => {
        const c = {
          id: "short-landing",
          area: 0,
          from: rev ? b : a,
          to: rev ? a : b,
          metres: 4,
          mode: rev ? "walk" : "car",
        };
        await inspectCourse(
          c,
          async (ctx) => {
            const { at, length, g, update } = ctx;
            const t = (d) => (rev ? d / length : 1 - d / length);
            for (const m of [4, Math.min(32, length - 2), 4]) {
              await update(t(m));
              const { p, branches, ground, base } = localSurfaces(
                ctx,
                rev ? 4 : length - 4,
                24,
              );
              const tip = at(t(0)),
                dir = tip
                  .clone()
                  .sub(at(t(2)))
                  .normalize();
              const y = g.userData.deck(t(0)) * 69;
              assert.ok(
                Math.abs(y - target) < 0.13,
                JSON.stringify({ y, target }),
              );
              assert.equal(g.userData.bridgeCount, 0);
              let missing = 0,
                step = 0,
                loose = 0,
                soil = 0;
              for (const h of [-1.7, 0, 1.7]) {
                let prev;
                for (let k = 0; k <= run * 8; k++) {
                  const x = (tip.x - p.x) * 69 + dir.z * h + dir.x * k * 0.125,
                    z = (tip.z - p.z) * 69 - dir.x * h + dir.z * k * 0.125;
                  const road = branches(x, z),
                    earth = ground(x, z);
                  if (!Number.isFinite(road)) {
                    missing++;
                    continue;
                  }
                  if (prev !== undefined)
                    step = Math.max(step, Math.abs(road - prev));
                  if (earth > road + 0.005) soil++;
                  if (base(x, z, road, earth) > 0.16) loose++;
                  prev = road;
                }
              }
              assert.ok(
                !missing && step < 0.06 && !loose && !soil,
                JSON.stringify({ missing, step, loose, soil }),
              );
            }
          },
          { sharedHeight: rev },
        );
      },
    );
}
test("手前で止める道路は橋端に実際につながる一本の舗装だけを採用する", async () => {
  const { BufferGeometry, Float32BufferAttribute } = await import("three");
  const { landingAt } = await import("../../drive/roads/landings.ts");
  const { network } = await import("../../drive/roads/network.ts");
  const span = {
    way: 42,
    section: [6, 0.5, 1, 1, 0],
    line: [
      [0, 0, 0],
      [128, 0, 69],
    ],
  };
  const bridge = [
    7,
    0,
    0,
    1,
    0,
    1,
    { start: 8, layer: 1 },
    { span, start: 0, end: 69 },
  ];
  const road = [7, 0, 0, -1, 0, 0, { start: 8 }];
  const ribbon = (d = 1.5, offset = 0) => {
    const p = [],
      g = new BufferGeometry();
    for (let i = 0; i < 8; i++)
      for (const side of [-1, 1])
        p.push(-(i + d) / 69, 0, (offset + side * 3) / 69);
    g.setAttribute("position", new Float32BufferAttribute(p, 3));
    return g;
  };
  const at = (edges, g = ribbon()) =>
    landingAt(g, span, network([bridge, ...edges]), 0, 1);
  assert.ok(Math.abs(at([road]).setback - 1.5) < 1e-5);
  const e = [7, 0, 0, -3 / 69, 0, 0, { start: 8, end: 9 }];
  const f = [7, -3 / 69, 0, -1, 0, 0, { start: 9 }];
  assert.ok(Math.abs(at([e, f], ribbon(6)).setback - 6) < 1e-5);
  assert.equal(at([road], ribbon(2, 0.72)), undefined);
  assert.equal(at([road], ribbon(26)), undefined);
  assert.equal(
    at([e, f, [7, -3 / 69, 0, -1, 1, 0, { start: 9 }]], ribbon(6)),
    undefined,
  );
  for (const info of [
    { start: 8, foot: 1 },
    { start: 8, layer: 1 },
    { start: 8, layer: -1 },
    { start: 8, dm: 1 },
    { start: 10 },
  ])
    assert.equal(at([[...road.slice(0, 6), info]]), undefined);
  assert.equal(at([[...road.slice(0, 5), 256, road[6]]]), undefined);
  const under = ribbon();
  under.userData.under = [1];
  assert.equal(at([road], under), undefined);
});
