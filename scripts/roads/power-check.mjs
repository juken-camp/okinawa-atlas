// Independent geometric audit of the camera trace and the 0.19 m bases
// drawn by scenery.ts. Includes both endpoints of every span and the
// additional free-standing poles. Use real projected scene metres.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
const utilities = JSON.parse(readFileSync("public/power.json"));
const all = new Map();
function put(x, z, h) {
  const key = x + "," + z;
  if (!all.has(key)) all.set(key, { x, z, h });
}
for (const [x, z, u, v, h] of utilities[1]) {
  put(x, z, h);
  put(u, v, h);
}
for (const [x, z] of utilities[0]) put(x, z, 10);
const q = (n) => Math.round(n * 1000) / 1000;
export function inspectPower(
  { g, at, length, t, c, size, height },
  range = 90,
  perMetre = 4,
) {
  if (!Number.isInteger(perMetre) || perMetre < 4 || perMetre > 100)
    throw Error("Expected 4 to 100 samples per metre");
  const { offsetM, roadWidth } = g.attributes,
    n = offsetM.count / 2 - 1;
  const walk = c.mode === "walk",
    half = walk ? 0.27 : 0.84;
  const focus = at(t);
  const cells = [...all.values()]
    .filter((p) => Math.hypot(p.x - focus.x, p.z - focus.z) * 69 <= range + 32)
    .map((p) => ({ ...p, y: height(p.x, p.z) * 69 }));
  const first = Math.max(0, Math.floor((length * t - range) * perMetre));
  const last = Math.min(
    Math.ceil(length * perMetre),
    Math.ceil((length * t + range) * perMetre),
  );
  let tests = 0,
    jump = 0,
    prior,
    roll = 0;
  const seen = new Map();
  for (let j = first; j <= last; j++) {
    const m = Math.min(length, j / perMetre),
      f = m / length;
    const p = at(f),
      v = at(f + 0.095 / size)
        .sub(at(f - (0.095 * 0.55) / size))
        .normalize();
    const u = f * n,
      k = 2 * Math.round(u),
      lo = 2 * Math.floor(u);
    const offset =
        offsetM.getX(lo) +
        (offsetM.getX(2 * Math.ceil(u)) - offsetM.getX(lo)) * (u - lo / 2),
      y = g.userData.deck(f) * 69;
    if (prior !== undefined) jump = Math.max(jump, Math.abs(prior - offset));
    prior = offset;
    if (Math.abs(offset) < 0.03) roll++;
    for (const pole of cells) {
      const x = (pole.x - p.x) * 69,
        z = (pole.z - p.z) * 69;
      if (Math.max(Math.abs(x), Math.abs(z)) > 11) continue;
      const ahead = x * v.x + z * v.z,
        d = x * v.z - z * v.x;
      if (
        Math.abs(ahead) > 2.6 ||
        Math.abs(d) > 9 ||
        pole.y > y + 1.75 ||
        pole.y + pole.h < y + 0.14
      )
        continue;
      const side = d - offset;
      // Distance of cylinder to a horizontal slice and to a conservative
      // rigid vehicle at that tangent. Body orientation changes in turns.
      const gap = (b) =>
        Math.hypot(
          Math.max(0, Math.abs(side) - half),
          Math.max(0, Math.abs(ahead) - b),
        ) - 0.19;
      tests++;
      const angle = gap(0.125),
        box = gap(walk ? 0.25 : 2.15);
      const v0 = seen.get(pole) ?? {
        slice: Infinity,
        box: Infinity,
        points: 0,
        body: 0,
      };
      if (angle < v0.slice) {
        Object.assign(v0, {
          m: q(m),
          d: q(d),
          offset: q(offset),
          width: q(roadWidth.getX(k)),
          source: g.userData.source[Math.round(u)],
          bits: g.userData.tags[Math.round(u)],
          slice: q(angle),
        });
      }
      if (box < v0.box)
        Object.assign(v0, {
          box: q(box),
          boxM: q(m),
          along: q(ahead),
          side: q(side),
        });
      if (angle < 0) v0.points++;
      if (box < 0) v0.body++;
      seen.set(pole, v0);
    }
  }
  return {
    id: c.id,
    metres: q(length * t),
    perMetre,
    rows: last - first + 1,
    tests,
    poles: seen.size,
    jump: q(jump),
    roll,
    adjusted: g.userData.poleStations ?? 0,
    obstructions: g.userData.pinches ?? 0,
    conflict: g.userData.hardPoles ?? 0,
    readings: [...seen.values()].sort((a, b) => a.m - b.m),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected()) {
    const focus = process.env.STATION
      ? { ...c, metres: +process.env.STATION }
      : c;
    console.log(
      JSON.stringify(
        await inspectCourse(
          focus,
          (o) => {
            const range = process.env.WHOLE
              ? Math.max(o.t, 1 - o.t) * o.length
              : 90;
            if (range > 475)
              throw Error("Whole-route audit requires a shorter street");
            return inspectPower(o, range, Number(process.env.PER_METRE ?? 4));
          },
          {
            utilities: process.env.NO_POLES ? undefined : utilities,
          },
        ),
      ),
    );
  }
