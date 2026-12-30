// Recover four paths on the actual rendered triangles of the Ishigaki T.
// Evaluate shader varyings at their barycentric weights with sweepUV's
// station correction. Distances in this diagnostic are in scene metres.
import { curveShift, returnShift, channelShift } from "./curve-sample.mjs";
import { courses } from "./courses.mjs";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";

function turns(points) {
  let prev,
    angle,
    max = 0,
    total = 0;
  for (const [x, z] of points) {
    if (prev) {
      const heading = Math.atan2(z - prev[1], x - prev[0]);
      if (angle !== undefined) {
        const d = heading - angle;
        const turn = Math.abs(
          (Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI,
        );
        max = Math.max(max, turn);
        total += turn;
      }
      angle = heading;
    }
    prev = [x, z];
  }
  return { max, total };
}

const course = courses.find((c) => c.id === "ishigaki");
const result = await inspectCourse(
  { ...course, metres: 159.2 },
  ({ g, at, t }) => {
    const { position, uv, roadWidth, vergeM, offsetM, paving, stationChange } =
      g.attributes;
    const centre = at(t);
    const road = surfaceAt(g, centre.x, centre.z, 0, 0, 32);
    const code = (i) => (vergeM.itemSize === 3 ? vergeM.getZ(i) : 0);
    const edge = (i) => (code(i) > 0 ? (code(i) % 2048) / 1000 : 0);
    const returnWidth = (i) =>
      Math.max(Math.floor(paving.getY(i) / 8) * 0.25, edge(i));
    const guide = (i) => offsetM.getX(i) + 0.4 * edge(i) ** 3;
    const width = (i) => 0.5 * roadWidth.getX(i) + returnWidth(i);
    function point(i, x) {
      const f = 0.5 + x / 16.8 / (uv.getX(i + 1) - uv.getX(i));
      return ["getX", "getZ"].map((k, j) => {
        const a = position[k](i),
          b = position[k](i + 1);
        return (a + f * (b - a) - (j === 0 ? centre.x : centre.z)) * 69;
      });
    }
    // Look up a point along the interpolated section, then solve for
    // the requested centreline, including any encoded gradient.
    function sample(X, Z, offset) {
      let row;
      const filter = ribbonFilter(g, (_, x, m, w, lip) => {
        row = { x, m, w, lip };
      });
      const y = road(X, Z, (a, b, c, u, v, h) => {
        if (!filter(a, b, c, u, v, h)) return false;
        const mix = (f) => f(a) * u + f(b) * v + f(c) * h;
        const shift = row.m - mix((i) => uv.getY(i));
        const rate =
          code(c) > 0 ? (Math.floor(code(c) / 2048) - 2048) / 1024 : 0;
        const finish = uv.getY(c);
        const phase = Math.max(
          0,
          Math.min(
            1,
            1 + ((row.m - finish) * (c >> 1)) / Math.max(0.01, finish),
          ),
        );
        row.target =
          offset === "outer"
            ? row.w * 0.5 + row.lip - 0.08
            : offset == null
              ? mix(guide) +
                shift * stationChange.getX(c) +
                curveShift(code(c), phase, 0) +
                returnShift(g.attributes.markM.getX(c), phase)
              : row.w / 2 +
                mix(returnWidth) -
                shift * rate +
                offset +
                channelShift(g.attributes.markM.getY(c), phase);
        return true;
      });
      if (y == null || !row) throw new Error("missing road under trace");
      return row;
    }

    const slices = 48,
      paths = {};
    for (const [id, offset] of [
      ["guide", null],
      ["gutter", -0.151],
      ["edge", 0],
      ["outer", "outer"],
    ]) {
      let maxAlong = 0,
        maxAcross = 0,
        maxKerb = 0;
      const points = [];
      for (let n = 104 * slices; n <= 117 * slices; n++) {
        const a = 2 * Math.floor(n / slices),
          b = a + 2,
          f = (n % slices) / slices;
        const mix = (p, q) => p + (q - p) * f;
        const m = mix(uv.getY(a), uv.getY(b));
        const target =
          offset === "outer"
            ? 0.5 * mix(roadWidth.getX(a), roadWidth.getX(b)) +
              mix(vergeM.getY(a), vergeM.getY(b)) -
              0.08
            : offset == null
              ? mix(guide(a), guide(b)) +
                returnShift(g.attributes.markM.getX(b), f)
              : mix(width(a), width(b)) +
                offset +
                channelShift(g.attributes.markM.getY(b), f);
        const xy = (x, y = x) =>
          point(a, x).map((v, i) => mix(v, point(b, y)[i]));
        let r = target;
        for (let j = 0; j < 5; j++) {
          const p = xy(r);
          const row = sample(...p, offset);
          const delta = row.target - row.x;
          if (Math.abs(delta) < 1e-6 || j === 4) {
            if (Math.abs(delta) > 0.0001)
              throw new Error("trace did not converge at " + m);
            points.push(p);
            maxAlong = Math.max(maxAlong, Math.abs(m - row.m));
            maxAcross = Math.max(maxAcross, Math.abs(r - target));
            if (id === "edge" && m <= 163.462) {
              const [X, Z] = xy(width(a), width(b));
              maxKerb = Math.max(maxKerb, Math.hypot(p[0] - X, p[1] - Z));
            }
            break;
          }
          r += delta;
        }
      }
      paths[id] = {
        count: points.length,
        degrees: turns(points),
        maxAlong,
        maxAcross,
        ...(id === "edge" ? { maxKerb } : {}),
      };
    }
    const bytes = Object.values(g.attributes).reduce(
      (n, a) => n + a.array.byteLength,
      0,
    );
    return { id: course.id, bytes, paths };
  },
);
console.log(JSON.stringify(result));
