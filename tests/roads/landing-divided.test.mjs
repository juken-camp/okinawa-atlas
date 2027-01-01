import assert from "node:assert/strict";
import { test } from "node:test";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { landingAt, approachSeats } from "../../drive/roads/landings.ts";
import { network } from "../../drive/roads/network.ts";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { roadEnds, roadJoin } from "../../scripts/roads/short-road-check.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { depart } from "../../scripts/roads/divided-trips.mjs";
const route = bridgeRoutes().find((c) => c.id === "bridge-sesoko-car");
for (const trip of [
  ...roadEnds(route, [31.8, 33.75, 34.5, 39, 55, 92], 128).filter(
    (q) => q.side === "from",
  ),
  ...depart(route, [31.8, 34.5, 35.5, 55, 92]),
]) {
  const leave = trip.side === "to";
  test(`瀬底本部側 ${leave ? "橋から" : "橋へ"} ${trip.d} mで指定車線と橋台がつながる`, async () => {
    await inspectCourse(
      trip.short,
      async (ctx) => {
        for (const f of [0.1, 0.88, 0.1]) {
          await ctx.update(f);
          const row = roadJoin(ctx, trip);
          assert.ok(
            row.step < 0.07 &&
              !row.missing &&
              !row.soil &&
              !row.above &&
              !row.loose,
            JSON.stringify(row),
          );
          assert.equal(ctx.g.userData.bridgeCount, 0);
        }
        const { p, route, visible, branches, details } = localSurfaces(
          ctx,
          leave ? 0 : ctx.length,
          18,
        );
        // Interpolate the actual cross-sections. A central chord at
        // the very end can cut across the bend beyond the live ribbon.
        const v = ctx.g.attributes.position,
          n = v.count / 2 - 1;
        function onRow(i, side) {
          const dx = v.getX(i + 1) - v.getX(i),
            dz = v.getZ(i + 1) - v.getZ(i);
          const w = Math.hypot(dx, dz) * 69;
          const u = 0.5 + Math.sign(side) * Math.min(0.4, Math.abs(side) / w);
          return [
            (v.getX(i) + dx * u - p.x) * 69,
            (v.getZ(i) + dz * u - p.z) * 69,
          ];
        }
        let seen = 0,
          peak = -Infinity;
        for (let j = 1; j <= 96; j++) {
          const row = n * (leave ? j / 8 / ctx.length : 1 - j / 8 / ctx.length);
          const i = Math.floor(row),
            t = row - i;
          for (const side of [-1.75, 0, 1.75]) {
            const [a, b] = onRow(2 * i, side),
              [u, v] = onRow(2 * i + 2, side);
            const x = a + (u - a) * t,
              z = b + (v - b) * t;
            const active = route(x, z, visible);
            if (!Number.isFinite(active)) continue;
            seen++;
            peak = Math.max(
              peak,
              (branches(x, z) ?? -Infinity) - active,
              (details(x, z) ?? -Infinity) - active,
            );
          }
        }
        assert.ok(seen === 288 && peak < 0.02, JSON.stringify({ seen, peak }));
      },
      { sharedHeight: leave },
    );
  });
}

test("分離道路を一方通行の方向と実経路で確かめ、別の車線・合流・無標識交差点を棄却する", () => {
  const span = {
    way: 22,
    section: [7, 1, 1, 0, 0],
    line: [
      [0, 0, 0],
      [128, 0, 69],
    ],
    grade: [
      [0, 8, 0],
      [69, 7, 0],
    ],
  };
  const u = -35 / 69,
    v = -47 / 69;
  const rows = [
    [7, 0, 0, 1, 0, 65, { layer: 1 }, { span, start: 0, end: 69 }],
    [7, 0, 0, u, 0, 64],
    [7, u, 0, v, 0, 80],
    [8, u, 1, u, 0, 66],
    [8, u, 0, u, -1, 66],
    [8, v, -1, v, 0, 66],
    [8, v, 0, v, 1, 66],
  ];
  function hit(change = () => {}, reverse = false, side = 1, shift = 0) {
    const g = new BufferGeometry(),
      p = [],
      edges = rows.map((e) => e.slice());
    for (let i = 0; i <= 10; i++)
      for (const a of [-3, 3])
        p.push(
          u + (a + shift) / 69,
          0,
          (side * (12 + (reverse ? i : 10 - i))) / 69,
        );
    g.setAttribute("position", new Float32BufferAttribute(p, 3));
    g.userData.relief = new Float32Array(11);
    change(edges, g);
    return landingAt(g, span, network(edges), reverse ? 0 : 10, 1);
  }
  const tip = hit();
  assert.ok(Math.abs(tip?.setback - 47) < 0.001);
  assert.ok(Math.abs(hit(undefined, true, -1)?.setback - 47) < 0.001);
  // Reversing the stored coordinates with the traffic direction
  // retained must identify the same approach in the same lane.
  const mirrored = hit((r) => {
    r[3] = [8, u, 0, u, 1, 66, { reverse: 1 }];
  });
  assert.ok(Math.abs(mirrored?.setback - 47) < 0.001);
  const seats = [];
  approachSeats(network(rows), tip, (e, d) =>
    seats.push([e.kind, Math.round(d)]),
  );
  assert.deepEqual(seats, [
    [7, 47],
    [8, -12],
  ]);
  assert.equal(hit(undefined, true), undefined);
  assert.equal(
    hit((r, g) => {
      g.userData.walk = true;
    }),
    undefined,
  );
  assert.equal(
    hit((r) => {
      r[2][5] = 48;
    }),
    undefined,
  );
  assert.equal(
    hit((r) => {
      r[3][6] = { reverse: 1 };
    }),
    undefined,
  );
  assert.equal(hit(undefined, false, 1, 0.7), undefined);
  assert.equal(
    hit((r) => r.pop()),
    undefined,
  );
  assert.equal(
    hit((r) => (r[2][5] = 64)),
    undefined,
  );
  assert.equal(
    hit((r) => (r[4][5] = 64)),
    undefined,
  );
  assert.equal(
    hit((r) => (r[5][6] = { layer: 1 })),
    undefined,
  );
  assert.equal(
    hit((r) => (r[3][6] = { foot: 1 })),
    undefined,
  );
  assert.equal(
    hit((r) => (r[2][6] = { end: 9 })),
    undefined,
  );
  assert.equal(
    hit((r) => (r[4] = [8, u, -1, u, 0, 66])),
    undefined,
  );
  assert.equal(
    hit((r) => (r[5] = [8, v, 1, v, 0, 66])),
    undefined,
  );
  assert.equal(
    hit((r, g) => (g.userData.under = new Array(11).fill(1))),
    undefined,
  );
  assert.equal(
    hit((r, g) => (g.userData.relief = undefined)),
    undefined,
  );
});
