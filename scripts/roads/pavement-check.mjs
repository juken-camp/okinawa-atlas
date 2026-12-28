// Geometric check in road coordinates. These are dimensions of the model,
// not ground-truth widths. Seat and edge probes use real triangle heights.
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
const round = (n) => Math.round(n * 1000) / 1000;
const percentile = (list, q) =>
  list.length
    ? round(
        list.sort((a, b) => a - b)[
          Math.min(list.length - 1, Math.floor(list.length * q))
        ],
      )
    : null;
for (const c of selected()) {
  const course = process.env.STATION
    ? { ...c, metres: +process.env.STATION }
    : c;
  await inspectCourse(
    course,
    ({ scene, g, at, length, t }) => {
      const mesh = scene.getObjectByName("road-pavement");
      const kerbs = scene.getObjectByName("road-details");
      const origin = at(t),
        pos = g.attributes.position;
      const n = pos.count / 2 - 1;
      const out = {
        id: c.id,
        tops: mesh?.geometry.index.count / 3 || 0,
        details: kerbs?.geometry.index.count / 3 || 0,
        metres: round(g.userData.raisedM || 0),
        sides: 0,
        innerMiss: 0,
        outerMiss: 0,
        lostKerb: 0,
        inverted: 0,
        noBase: 0,
        shoulderChange: 0,
        cuts: 0,
        high: 0,
        carriage: 0,
      };
      const pavement =
        mesh && surfaceAt(mesh.geometry, origin.x, origin.z, 0, 0, 125);
      const face =
        kerbs &&
        surfaceAt(
          kerbs.geometry,
          origin.x,
          origin.z,
          kerbs.position.x,
          kerbs.position.z,
          125,
          1,
        );
      const below = surfaceAt(g, origin.x, origin.z, 0, 0, 125);
      const heights = [],
        caps = [],
        errors = [];
      const lo = Math.max(0, Math.ceil(2 * (length * t - 90)));
      const hi = Math.min(2 * length, Math.floor(2 * (length * t + 90)));
      const lit = (e, i) => (Number.isFinite(e) ? e - i : NaN);
      // Use both vertices of the original ribbon to recover the normal.
      for (let k = lo; k <= hi; k++) {
        const m = k / 2,
          v = (m * n) / length,
          i = Math.min(n - 1, Math.floor(v)),
          u = v - i;
        const mix = (a, b) => a + (b - a) * u;
        const x =
          (mix(
            (pos.getX(2 * i) + pos.getX(2 * i + 1)) / 2,
            (pos.getX(2 * i + 2) + pos.getX(2 * i + 3)) / 2,
          ) -
            origin.x) *
          69;
        const z =
          (mix(
            (pos.getZ(2 * i) + pos.getZ(2 * i + 1)) / 2,
            (pos.getZ(2 * i + 2) + pos.getZ(2 * i + 3)) / 2,
          ) -
            origin.z) *
          69;
        const { roadWidth, paving, crossAxis, markM, crossingM } = g.attributes;
        const nx = mix(crossAxis.getX(i * 2), crossAxis.getX(i * 2 + 2)),
          nz = mix(crossAxis.getY(i * 2), crossAxis.getY(i * 2 + 2));
        const edge = mix(roadWidth.getX(i * 2), roadWidth.getX(i * 2 + 2)) / 2;
        for (const side of [-1, 1]) {
          const shoulder = (j) =>
            Math.floor((side > 0 ? paving.getY(j) : paving.getX(j)) / 8) * 0.25;
          const lip = edge + mix(shoulder(i * 2), shoulder(i * 2 + 2));
          let absent = false;
          const probe = (surface, d) => {
            const a = x + nx * side * d,
              b = z + nz * side * d;
            const ribbon = below(a, b);
            // The first cross section is an exact boundary. Record a
            // missing main triangle separately even if the deck has a
            // height and the extended pavement passes through the ray.
            absent ||= ribbon == null;
            return lit(
              surface?.(a, b),
              ribbon ?? g.userData.deck(m / length) * 69,
            );
          };
          if (probe(pavement, edge - 0.11) > 0.02) out.carriage++;
          const lift = g.userData.footLift?.(m, side * (lip + 0.46));
          if (!lift) continue;
          out.sides++;
          const slab = probe(pavement, lip + 0.46),
            kerb = probe(face, lip + 0.064);
          if (process.env.DEBUG && (!(slab > 0.003) || !(kerb > 0.003))) {
            console.error({
              m,
              edge,
              lip,
              side,
              lift,
              slab,
              kerb,
              deck: g.userData.deck(m / length) * 69,
              road: below(
                x + nx * side * (lip + 0.064),
                z + nz * side * (lip + 0.064),
              ),
              edgeScan: Array.from({ length: 10 }, (_, k) =>
                round(probe(face, lip + 0.044 + (k - 4) * 0.04)),
              ),
            });
          }
          if (!(slab > 0.003)) out.innerMiss++;
          else {
            heights.push(slab);
            errors.push(Math.abs(lift - slab));
          }
          if (!(kerb > 0.003)) out.lostKerb++;
          else caps.push(kerb);
          const near = 2 * Math.round(v);
          if (markM.getZ(near) > 0 && Math.abs(crossingM.getX(near)) < 1.2) {
            out.cuts++;
            if (slab > 0.036 || kerb > 0.053) out.high++;
          }
          const width = g.attributes.vergeM;
          const outer =
            edge +
            (side > 0
              ? mix(width.getY(i * 2), width.getY(i * 2 + 2))
              : mix(width.getX(i * 2), width.getX(i * 2 + 2)));
          if (!(probe(pavement, outer - 0.21) > 0.003)) out.outerMiss++;
          if (absent) out.noBase++;
          if (Math.abs(lip - edge - shoulder(i * 2 + 2)) > 0.064)
            out.shoulderChange++;
        }
      }
      if (mesh) {
        const { position: p } = mesh.geometry.attributes;
        const tri = mesh.geometry.index;
        for (let i = 0; i < tri.count; i += 3) {
          const a = tri.getX(i),
            b = tri.getX(i + 1),
            d = tri.getX(i + 2);
          const cross =
            (p.getX(b) - p.getX(a)) * (p.getZ(d) - p.getZ(a)) -
            (p.getZ(b) - p.getZ(a)) * (p.getX(d) - p.getX(a));
          if (cross <= 0) out.inverted++;
        }
      }
      console.log(
        JSON.stringify({
          ...out,
          slabMedian: percentile(heights, 0.5),
          kerbMedian: percentile(caps, 0.5),
          residual95: percentile(errors, 0.95),
          residualMax: percentile(errors, 1),
        }),
      );
    },
    { withRibbon: true },
  );
}
