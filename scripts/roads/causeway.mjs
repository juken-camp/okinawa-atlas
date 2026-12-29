// Check both physical carriageways, not only the one the player follows.
// Positions are from the immutable lanes. Height targets are estimated
// from the public elevation and cross-section, not surveyed road levels.
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { causewayRoutes } from "./bridge-routes.mjs";
import { surfaceAt } from "./contact.mjs";
const round = (v) => +v.toFixed(4);
const sites = [
  {
    name: "henza",
    length: 280,
    from: [-10070, 20712],
    to: [-9548, 20714],
    opposite: [
      [-10070, 20730],
      [-9548, 20731],
    ],
    peak: 12.445,
    walk: 5.5,
    piers: 5,
  },
  {
    name: "yoake",
    length: 96.3,
    from: [-5484, 19891],
    to: [-5343, 19771],
    opposite: [
      [-5472, 19905],
      [-5331, 19785],
    ],
    peak: 8.68,
    walk: 6,
    piers: 2,
  },
];
function facts(scene) {
  const steel = scene.getObjectByName("road-steel");
  const cables = scene.getObjectByName("bridge-pickets");
  const p = steel.geometry.attributes.position,
    uv = cables.geometry.attributes.uv;
  let wires = 0,
    top = 0;
  if (steel.visible && p)
    for (let j = 0; j < p.count; j++) top = Math.max(top, p.getY(j));
  if (cables.visible && uv)
    for (let j = 0; j < uv.count; j++) if (uv.getY(j) < 0) wires++;
  return { wires: wires / 4, top: round(top) };
}
export async function causeway(c, offline = false) {
  const results = [];
  await inspectCourse(
    c,
    async ({ at, g, scene, length, update }) => {
      for (const spec of sites) {
        const { name, from, to, opposite } = spec;
        const [a, b] = c.reverse ? opposite : [from, to];
        const [u, v] = c.reverse ? [from, to] : opposite;
        const cx = (a[0] + b[0]) / 256,
          cz = (a[1] + b[1]) / 256;
        let near = Infinity,
          focus = 0;
        for (let m = 0; m <= length; m += 0.5) {
          const p = at(m / length),
            d = Math.hypot(p.x - cx, p.z - cz);
          if (d < near) {
            near = d;
            focus = m;
          }
        }
        await update(focus / length);
        const { position, offsetM, roadWidth } = g.attributes;
        const n = position.count / 2 - 1;
        const deck = (m) => 69 * g.userData.deck(m / length);
        let count = 0,
          below = 0,
          low = Infinity,
          peak = -Infinity,
          peakGrade = 0,
          walkError = 0,
          centres = 0,
          widthError = 0;
        for (
          let m = -spec.length / 2 - 170;
          m <= spec.length / 2 + 170;
          m += 0.5
        ) {
          const s = focus + m;
          if (s < 0 || s + 0.5 > length) continue;
          const y = deck(s);
          peakGrade = Math.max(peakGrade, 200 * Math.abs(deck(s + 0.5) - y));
          if (Math.abs(m) > spec.length / 2 - 3) continue;
          count++;
          if (y < 1) below++;
          low = Math.min(low, y);
          peak = Math.max(peak, y);
          if (Math.abs(m) > spec.length / 2 - 18) continue;
          centres++;
          const j = 2 * Math.round((s / length) * n);
          widthError = Math.max(widthError, Math.abs(roadWidth.getX(j) - 6.5));
          if (c.mode === "walk")
            walkError = Math.max(
              walkError,
              Math.abs(offsetM.getX(j) - spec.walk),
            );
        }
        const other = scene.children.find(
          (o) => o.geometry?.attributes?.carriage,
        );
        const road = surfaceAt(other.geometry, cx, cz, 0, 0, 180);
        let miss = 0,
          difference = 0,
          minOther = Infinity;
        const k = 50;
        for (let i = 1; i < k; i++) {
          const t = i / k,
            s = (t - 0.5) * spec.length * (c.reverse ? -1 : 1) + focus;
          const x = (u[0] + t * (v[0] - u[0])) / 128,
            z = (u[1] + t * (v[1] - u[1])) / 128;
          const y = road((x - cx) * 69, (z - cz) * 69);
          if (y === undefined) {
            miss++;
            continue;
          }
          minOther = Math.min(minOther, y);
          difference = Math.max(difference, Math.abs(y - deck(s)));
        }
        const view = facts(scene);
        results.push({
          id: c.id,
          name,
          focus,
          alignment: round(near * 69),
          count,
          centres,
          below,
          low: round(low),
          peak: round(peak),
          peakGrade: round(peakGrade),
          walkError: round(walkError),
          widthError: round(widthError),
          piers: g.userData.piers,
          ...view,
          miss,
          difference: round(difference),
          minOther: round(minOther),
          target: spec.peak,
          supports: spec.piers,
        });
      }
    },
    { offline: offline ? ["roads/b2/"] : [] },
  );
  return results;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of causewayRoutes())
    for (const item of await causeway(c, !!process.env.NO_SPANS))
      console.log(JSON.stringify(item));
}
