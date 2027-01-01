import assert from "node:assert/strict";
import { test } from "node:test";
import { Ray, Vector3 } from "three";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { roadEnds, roadJoin } from "../../scripts/roads/short-road-check.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { coord } from "../../scripts/roads/courses.mjs";

// The road under the final bay of Aka Bridge. Reuse the two actual
// three-way nodes in the open road data (© OpenStreetMap contributors).
const a = { x: -997.84375, z: 390.2890625 },
  b = { x: -997.171875, z: 390.9140625 };
const upper = bridgeRoutes().find((c) => c.id === "bridge-aka-car");
const cross = roadEnds(upper, [29]).find((q) => q.side === "to");
const pin = (p, name) => ({ ...coord(p), name });
const metres = Math.hypot(b.x - a.x, b.z - a.z) * 69;

for (const mode of ["car", "walk"])
  for (const reverse of [false, true])
    test(
      "阿嘉島の斜めの下道を上の橋へ吸着しない " +
        mode +
        (reverse ? " 復" : " 往"),
      async () => {
        const c = {
          id: "aka-below-" + mode,
          mode,
          area: upper.area,
          metres: reverse ? 10 : 51,
          from: pin(reverse ? b : a, "起点"),
          to: pin(reverse ? a : b, "終点"),
        };
        await inspectCourse(
          c,
          async ({ g, length, update }) => {
            assert.ok(Math.abs(length - metres) < 0.6);
            assert.equal(g.userData.bridgeCount ?? 0, 0);
            const levels = [];
            for (let i = 0; i <= length * 4; i++) {
              const y =
                g.userData.deck(reverse ? 1 - i / 4 / length : i / 4 / length) *
                69;
              if (i)
                assert.ok(
                  Math.abs(y - levels[i - 1]) < 0.032,
                  "段差 " + i / 4 + " m",
                );
              if (i / 4 > 47) assert.ok(y > 1.5 && y < 3.5, "下道の高さ " + y);
              levels.push(y);
            }
            await update(0);
            await update(1);
            for (const [i, y] of levels.entries())
              assert.equal(
                g.userData.deck(reverse ? 1 - i / 4 / length : i / 4 / length) *
                  69,
                y,
              );
          },
          { sharedHeight: reverse },
        );
      },
    );

for (const through of [false, true])
  test(
    "阿嘉大橋の橋台と盛土が下の道を塞がない " + (through ? "通過" : "29m手前"),
    async () => {
      const c = through ? { ...cross.outer, metres: cross.m } : cross.short;
      await inspectCourse(
        c,
        async (ctx) => {
          const { p, branches, details, batch } = localSurfaces(
            ctx,
            c.metres,
            72,
          );
          const arm = batch.userData.arms.find(
            ({ e }) =>
              e.a.x === a.x && e.a.z === a.z && e.b.x === b.x && e.b.z === b.z,
          );
          assert.ok(arm);
          const ids = new Set();
          for (let k = arm.first; k < arm.last; k++)
            ids.add(batch.index.getX(k));
          let visible = 0;
          const mesh = ctx.scene.getObjectByName("road-details"),
            pos = mesh.geometry.attributes.position;
          for (let j = 0; j <= 80; j++)
            for (const offset of [-2.3, 0, 2.3]) {
              const m = 41 + j * 0.25;
              const x =
                (a.x - p.x) * 69 +
                (69 * ((b.x - a.x) * m + (b.z - a.z) * offset)) / metres;
              const z =
                (a.z - p.z) * 69 +
                (69 * ((b.z - a.z) * m - (b.x - a.x) * offset)) / metres;
              const y = branches(
                x,
                z,
                (i, j, k) => ids.has(i) && ids.has(j) && ids.has(k),
              );
              assert.ok(y > 1.5 && y < 3.5, "下道の高さ " + y);
              details(x, z, (i, j, k, u, v, w) => {
                const h =
                  (pos.getY(i) * u + pos.getY(j) * v + pos.getY(k) * w) *
                    mesh.scale.y *
                    69 +
                  mesh.position.y * 69;
                // The abutment footing projects below zero. An uncut bank also
                // intrudes into the model clearance even when no foot is present.
                assert.ok(
                  h > 0.01 && (h < y + 0.1 || h > y + 4),
                  "橋台・盛土 " + [m, offset, h, y],
                );
                if (h > y + 4) visible++;
                return false;
              });
            }
          assert.ok(visible >= 120, "橋桁を保持 " + visible);
          if (!through) {
            // Vertical probes miss a hanging skirt facing the driver.
            // Test across the bay, below the beam and ahead of the wall.
            const { e } = batch.userData.arms.find(
              ({ e }) =>
                !e.structure &&
                e.a.links.some((t) => t.structure?.span.way === upper.way),
            );
            const { index } = mesh.geometry;
            const get = (i) =>
              new Vector3().fromBufferAttribute(pos, index?.getX(i) ?? i);
            const eye = new Vector3(
              69 * (e.a.x - mesh.position.x) + 3 * e.dx,
              6.3,
              69 * (e.a.z - mesh.position.z) + 3 * e.dz,
            );
            const ray = new Ray(eye, new Vector3(e.dz, 0, -e.dx));
            const hit = new Vector3();
            for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
              const a = get(i),
                b = get(i + 1),
                c = get(i + 2);
              if (
                Math.min(a.y, b.y, c.y) > eye.y ||
                Math.max(a.y, b.y, c.y) < eye.y
              )
                continue;
              if (ray.intersectTriangle(a, b, c, false, hit))
                assert.ok(eye.distanceTo(hit) > 4, "取付け下面の垂れ壁 " + i);
            }
            const q = roadJoin(ctx, cross);
            assert.ok(
              !(q.missing || q.soil || q.above || q.loose) && q.step < 0.05,
              JSON.stringify(q),
            );
          }
        },
        { trackArms: true },
      );
    },
  );
