// Compare the marking coordinates of the same mapped stroke on the
// ribbon and on an ordinary side mesh. Paint is suppressed at a crossing
// and where the branch is underneath the ribbon. These are potential
// role changes, not two sets of visible stripes at one time.
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { laneCount, UNPAVED } from "../../drive/street-profile.ts";

const err = (v) => Math.abs(v - Math.round(v / 8) * 8);
const painted = (s) => err(s) < 2;
const quant = (v) => +v.toFixed(4);
const compact = (d) => {
  const s = d.toSorted((a, b) => a - b);
  return {
    n: d.length,
    over: d.filter((x) => x > 0.25).length,
    quantiles: [0.5, 0.95, 1].map((q) =>
      s.length ? quant(s[Math.ceil(q * s.length) - 1]) : null,
    ),
  };
};
export function dashReport(c) {
  return inspectCourse(
    c,
    async ({ scene, g, at, length, t, update }) => {
      const rows = [],
        joints = [],
        jumps = [],
        farEnd = [];
      const { junction, crossingM, streetInfo, markM, roadWidth, paving, uv } =
        g.attributes;
      const n = uv.count / 2 - 1;
      const sites = process.env.FULL
        ? Array.from({ length: Math.ceil(length / 160) }, (_, i) =>
            Math.min(length, i * 160 + 80),
          )
        : [t * length];
      for (const [part, center] of sites.entries()) {
        await update(center / length);
        const mesh = scene.children.find(
          (o) => o.geometry?.attributes?.carriage,
        ).geometry;
        const { position, carriage } = mesh.attributes;
        function startPhase(e, k) {
          // The first station can extend into the mouth. Mitred ends
          // share the same offset with opposite signs.
          const x = (position.getX(k) + position.getX(k + 1)) * 0.5 - e.a.x;
          const z = (position.getZ(k) + position.getZ(k + 1)) * 0.5 - e.a.z;
          return carriage.getY(k) - 69 * (x * e.dx + z * e.dz);
        }
        const legs = new Map();
        for (const { e, a } of mesh.userData.arms) {
          if (
            e.bits & UNPAVED ||
            e.detail?.paint === 1 ||
            laneCount(e.bits) < 2 ||
            e.width < 5.44
          )
            continue;
          legs.set(e, startPhase(e, a));
        }
        for (const [e, phase] of legs) {
          for (const q of [e.a, e.b]) {
            if (
              q.links.length !== 2 ||
              Math.hypot(
                q.x - at(center / length).x,
                q.z - at(center / length).z,
              ) *
                69 >
                80
            )
              continue;
            const f = q.links.find((v) => v !== e);
            if (!legs.has(f) || laneCount(f.bits) !== laneCount(e.bits))
              continue;
            const turn =
              (q === e.a ? -1 : 1) *
              (q === f.a ? 1 : -1) *
              (e.dx * f.dx + e.dz * f.dz);
            if (turn < 0.92) continue;
            if (q.links[0] !== e) continue;
            const u =
              (q === e.a ? phase : phase + e.metres) * (q === e.a ? -1 : 1);
            const v =
              (q === f.a ? legs.get(f) : legs.get(f) + f.metres) *
              (q === f.a ? 1 : -1);
            joints.push(err(u - v));
          }
        }
        // The final window can be shorter than 160 m. Do not count
        // stations from the preceding window a second time.
        let previous;
        const begin = process.env.FULL ? part * 160 : center - 80;
        for (
          let k = Math.max(1, Math.ceil((begin * n) / length));
          k <= n && (k * length) / n < begin + 160;
          k++
        ) {
          const j = k * 2;
          const lanes = streetInfo.getX(j);
          if (
            lanes < 2 ||
            roadWidth.getX(j) < 5.44 ||
            streetInfo.getW(j) > 0.5 ||
            paving.getZ(j) % 4 === 1
          )
            continue;
          if (
            Math.max(junction.getX(j), junction.getY(j)) > 0.04 ||
            (markM.getZ(j) % 4 >= 2 && Math.abs(crossingM.getX(j)) < 2.46)
          )
            continue;
          const p = at(k / n),
            d = at(k / n)
              .sub(at((k - 1) / n))
              .normalize();
          const nearest = [];
          for (const [e, phase] of legs) {
            if (laneCount(e.bits) !== lanes) continue;
            const dx = (p.x - e.a.x) * 69,
              dz = (p.z - e.a.z) * 69,
              m = dx * e.dx + dz * e.dz;
            if (
              m < 0.3 ||
              m > e.metres - 0.3 ||
              Math.abs(dx * e.dz - dz * e.dx) > 0.48
            )
              continue;
            const dot = d.x * e.dx + d.z * e.dz;
            if (Math.abs(dot) < 0.991) continue;
            nearest.push({
              e,
              phase: (phase + m) * Math.sign(dot),
              sign: Math.sign(dot),
            });
          }
          if (nearest.length !== 1) continue;
          const { phase, sign, e } = nearest[0];
          const offset = Math.floor((markM.getW(j) + 16) / 32) / 1024;
          const scale = g.userData.paintScale ?? 1;
          const active = uv.getY(j) * scale + offset;
          // Both triangles of this interval use the code from its last
          // station. Compare the other end as well, in projected metres.
          if (
            previous?.k === k - 1 &&
            previous.e === e &&
            previous.sign === sign
          ) {
            const prior = uv.getY(j - 2) * scale + offset;
            jumps.push(err(offset - previous.offset));
            farEnd.push(err(prior - previous.phase));
          }
          previous = { k, e, sign, offset, phase };
          rows.push({
            m: quant(uv.getY(j)),
            active: quant(active),
            phase: quant(phase),
            sign,
            delta: err(active - phase),
            changed: painted(active) !== painted(phase),
          });
        }
      }
      const subset = (r) => ({
        ...compact(r.map((x) => x.delta)),
        changed: r.filter((x) => x.changed).length,
      });
      return {
        id: c.id,
        role: subset(rows),
        reverse: subset(rows.filter((r) => r.sign < 0)),
        joint: compact(joints),
        shift: compact(jumps),
        interval: compact(farEnd),
        ...(process.env.DETAIL ? { rows, joints, jumps, farEnd } : {}),
      };
    },
    { trackArms: true },
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) console.log(JSON.stringify(await dashReport(c)));
}
