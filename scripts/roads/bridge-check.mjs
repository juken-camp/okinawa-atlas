// Run the actual public car and walking graphs in both directions. No
// additional road data is used to create the routes or change their length.
import { inspectCourse } from "./geometry.mjs";
import { bridgeRoutes } from "./bridge-routes.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { levelAt } from "../../drive/roads/spans.ts";
const specs = new Map();
for (const f of readdirSync("public/roads/b2")) {
  const packet = JSON.parse(gunzipSync(readFileSync("public/roads/b2/" + f)));
  for (const b of packet[3]) specs.set(b.way, b);
}
const fmt = (n) => Number(n.toFixed(3));
const offline = process.env.NO_SPANS ? ["roads/b2/"] : [];
for (const c of bridgeRoutes()) {
  if (process.env.COURSES && !process.env.COURSES.split(",").includes(c.id))
    continue;
  const spec = specs.get(c.way);
  await inspectCourse(
    c,
    async ({ g, length, update }) => {
      const { position, roadWidth, offsetM, vergeM } = g.attributes;
      const n = position.count / 2 - 1;
      let valid = 0,
        marked = 0,
        shift = 0,
        wrong = 0,
        slope = 0,
        peak = 0,
        low = 1000,
        railGap = 100,
        walkError = 0,
        midMismatch = 0,
        widthError = 0;
      const a = Array.from(
        { length: n + 1 },
        (_, i) => position.getY(2 * i) * 69,
      );
      const [w, l, r, left, right] = spec.section;
      const direction = c.reverse ? -1 : 1;
      const directionSign = left ? 1 : -1;
      const both = left && right;
      const wide = left || right;
      const gaps = [];
      const cells = Math.ceil(length / 600);
      for (let j = 0; j <= cells; j++) {
        await update(j / cells);
        for (let i = 0; i <= n; i++) {
          const m = (length * i) / n;
          if (Math.round((i / n) * cells) !== j) continue;
          const v = i * 2;
          const h = position.getY(v) * 69;
          if (
            Math.abs(a[i] - h) > 0.01 ||
            Math.abs(g.userData.deck(i / n) * 69 - h) > 0.001
          )
            shift++;
          if (!(g.userData.tags[i] & BRIDGE)) continue;
          if (m < 8 || m > length - 8) continue;
          marked++;
          const d = offsetM.getX(v);
          const edge =
            roadWidth.getX(v) / 2 + (d > 0 ? vergeM.getY(v) : vergeM.getX(v));
          railGap = Math.min(railGap, edge - Math.abs(d));
          if (c.mode === "walk" && wide) {
            if (!both && d * directionSign * direction <= 0) wrong++;
            if (Math.abs(d) < w / 2 + (d * direction > 0 ? l : r)) walkError++;
          }
          if (Math.abs(roadWidth.getX(v) - w) > 0.02) widthError++;
          if (
            Math.abs(vergeM.getX(v) - (c.reverse ? l + left : r + right)) >
              0.02 ||
            Math.abs(vergeM.getY(v) - (c.reverse ? r + right : l + left)) > 0.02
          )
            midMismatch++;
        }
      }
      for (let i = 0; i <= n; i++) {
        if (i)
          slope = Math.max(slope, (Math.abs(a[i] - a[i - 1]) * n) / length);
        valid++;
        peak = Math.max(peak, a[i]);
        low = Math.min(low, a[i]);
        gaps.push(
          Math.abs(
            a[i] - levelAt(spec, c.structure * (c.reverse ? 1 - i / n : i / n)),
          ),
        );
      }
      gaps.sort((a, b) => a - b);
      console.log(
        JSON.stringify({
          id: c.id,
          m: fmt(length),
          valid,
          graded: g.userData.bridgeCount || 0,
          marked,
          lo: fmt(low),
          peak: fmt(peak),
          slope: fmt(slope),
          shift,
          wrong,
          walkError,
          railGap: fmt(railGap),
          widthError,
          midMismatch,
          modelP95: fmt(gaps[Math.floor(0.95 * gaps.length)]),
        }),
      );
    },
    { offline },
  );
}
