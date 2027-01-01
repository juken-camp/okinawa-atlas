import { inspectCourse } from "./geometry.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { coord, plan, pathAt } from "./courses.mjs";
// Actual junctions on the two sides of the lower street at Aka Bridge,
// © OpenStreetMap contributors. Re-search both ways, including trips
// ending in the opening. The sides of a walker can lie off the main
// ribbon, so report absent ribbon hits separately from obstructions.
const N = {
  n: { x: -998.1328125, z: 390.015625 },
  w: { x: -998.3671875, z: 390.5625 },
  s: { x: -997.421875, z: 391.21875 },
  e: { x: -997.0390625, z: 390.7578125 },
  a: { x: -997.84375, z: 390.2890625 },
  b: { x: -997.171875, z: 390.9140625 },
};
const centre = { x: -997.2481073228955, z: 390.76141394269433 };
const metres = Math.hypot(N.a.x - N.b.x, N.a.z - N.b.z) * 69;
for (const k of [39, 48, 51, 55, 58])
  N[k] = {
    x: N.a.x + ((N.b.x - N.a.x) * k) / metres,
    z: N.a.z + ((N.b.z - N.a.z) * k) / metres,
  };
const h = (v) => (Number.isFinite(v) ? +v.toFixed(4) : undefined);
const cases = (
  process.env.PAIRS ?? "ab,as,ae,se,ns,ws,we,ne,nb,wb,a39,a48,a51,a55,a58"
).split(",");
const modes = (process.env.MODES ?? "car,walk").split(",");
const shared = process.env.SHARED_HEIGHT === "1";
for (const pair of cases)
  for (const reverse of [0, 1])
    for (const mode of modes) {
      const j = reverse ? pair.slice(1) : pair[0],
        k = reverse ? pair[0] : pair.slice(1);
      const c = {
        area: 0,
        way: 123891404,
        mode,
        id: "aka-" + mode + "-" + j + "-" + k,
        from: { name: j, ...coord(N[j]) },
        to: { name: k, ...coord(N[k]) },
      };

      const { length } = plan(c).route;
      c.metres = Math.max(0, Math.min(length, reverse ? 9 : length - 9));
      await inspectCourse(
        c,
        async (ctx) => {
          const { g, at, length, t, size } = ctx;
          const n = g.attributes.position.count / 2 - 1;
          const y = (i) => g.attributes.position.getY(i * 2) * 69;
          const slopes = Array.from({ length: n }, (_, i) => [
            (Math.abs(y(i + 1) - y(i)) * n) / length,
            i,
            y(i),
            y(i + 1),
          ]).sort((a, b) => b[0] - a[0]);
          const values = Array.from({ length: n + 1 }, (_, i) => y(i));
          let occ = 0,
            missing = 0,
            soil = 0,
            clear = Infinity,
            beam = Infinity,
            bombs = [];
          const { p, branches, details, ground, route, visible } =
            localSurfaces(ctx, c.metres, 180);
          const zbr = ctx.scene.getObjectByName("road-details");
          const pos = zbr.geometry.attributes.position;
          let bad = 0,
            inZone = 0;
          for (let l = 0; l < length * 5; l++) {
            const t = l / length / 5,
              m = t * length;
            const a = at(t);
            const i = Math.min(n, Math.floor(t * n)),
              fraction = t * n - i;
            const lane =
              g.attributes.offsetM.getX(i * 2) * (1 - fraction) +
              g.attributes.offsetM.getX(Math.min(n, i + 1) * 2) * fraction;
            const delta = mode === "car" ? 0.88 : 0.33;
            const look = 0.095 / size;
            const v = at(t + look)
              .sub(at(t - 0.55 * look))
              .normalize();
            const Y = g.userData.deck(t) * 69,
              eye = mode === "car" ? 1.449 : 1.656;
            const near = Math.hypot(
              (a.x - centre.x) * 69,
              (a.z - centre.z) * 69,
            );
            if (near > 28) continue;
            for (const shift of [-delta, 0, delta]) {
              inZone++;
              const x = (a.x - p.x) * 69 + v.z * (lane + shift),
                z = (a.z - p.z) * 69 - v.x * (lane + shift);
              const b = branches(x, z),
                road = route(x, z, visible);
              if (road == null) missing++;
              if (ground(x, z) > Y + 0.05) soil++;
              const front = details(x, z, (a, b, c, u, v, w) => {
                const y =
                  (pos.getY(a) * u + pos.getY(b) * v + pos.getY(c) * w) *
                    zbr.scale.y *
                    69 +
                  zbr.position.y * 69;
                const gap = y - Y;
                if (gap > 0.1) {
                  clear = Math.min(clear, gap);
                  if (gap < eye + 0.3) return true;
                }
                return false;
              });
              if (front != null || (b > Y + 0.1 && b < Y + eye + 0.3)) {
                occ++;
                if (!bombs.length)
                  bombs.push([m, shift, Y, front, b, near].map(h));
              }
              if (b != null && b > Y + 0.1) beam = Math.min(beam, b - Y);
            }
          }
          const out = {
            id: c.id,
            len: h(length),
            n,
            stations: g.userData.bridgeCount ?? 0,
            range: [Math.min(...values), Math.max(...values)].map(h),
            slope: slopes[0].map(h),
            inZone,
            occ,
            bombs,
            missing,
            soil,
            clear: h(clear),
            beam: h(beam),
          };
          let peak = 0;
          for (const f of [1, 0, 0.55, 1, t]) {
            await ctx.update(f);
            const d = Math.max(...values.map((v, i) => Math.abs(y(i) - v)));
            peak = Math.max(d, peak);
          }
          out.redraw = h(peak);
          console.log(JSON.stringify(out));
        },
        { trackArms: true, sharedHeight: shared },
      );
    }
