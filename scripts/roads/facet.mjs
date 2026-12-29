// Slope within each planar face, not just the longitudinal grade.
// Compare the full support strip and samples beneath the view separately.
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";

export function facets({ g, at, t, length, size, c }, radius = 106) {
  const { position: p, offsetM: o } = g.attributes;
  const n = p.count / 2 - 1,
    step = length / n;
  const state = {
    id: c.id,
    faces: 0,
    above: 0,
    steep: 0,
    max: 0,
    maxM: 0,
    near: 0,
    hit: 0,
    missing: 0,
    big: 0,
    worst: 0,
    at: 0,
    rise: 0,
    heightGap: 0,
    rawHeightGap: 0,
    rawMissing: 0,
    masked: 0,
    emptyEye: 0,
  };
  const grade = (i, j, k) => {
    const x = p.getX(j) - p.getX(i),
      z = p.getZ(j) - p.getZ(i);
    const u = p.getX(k) - p.getX(i),
      v = p.getZ(k) - p.getZ(i);
    const h = p.getY(j) - p.getY(i),
      y = p.getY(k) - p.getY(i);
    return (
      (100 * Math.hypot(h * v - y * z, y * x - h * u)) / Math.abs(x * v - u * z)
    );
  };
  const start = Math.max(0, length * t - radius),
    end = Math.min(length, length * t + radius);
  for (
    let i = Math.floor(start / step);
    i < Math.min(n, Math.ceil(end / step));
    i++
  ) {
    const a = i * 2;
    for (const s of [grade(a, a + 1, a + 2), grade(a + 2, a + 1, a + 3)]) {
      state.faces++;
      if (s > 21) state.above++;
      if (s > 40) state.steep++;
      if (s > state.max) {
        state.max = s;
        state.maxM = i * step;
      }
    }
  }
  const focus = at(t);
  const ray = surfaceAt(g, focus.x, focus.z);
  const visible = ribbonFilter(g);
  for (let m = Math.ceil(4 * start) * 0.25; m <= end; m += 0.25) {
    const f = m / length,
      k = Math.floor(n * f);
    const p = at(f),
      d = at(f + 0.095 / size)
        .sub(at(f - 0.05225 / size))
        .normalize();
    const offset =
      o.getX(2 * k) +
      (o.getX(2 * Math.ceil(n * f)) - o.getX(2 * k)) * (n * f - k);
    let lo = Infinity,
      hi = -Infinity;
    for (const a of [-1, 0, 1]) {
      const side = a * (c.mode === "car" ? 0.84 : 0.27) + offset;
      const x = (p.x - focus.x) * 69 + d.z * side,
        z = (p.z - focus.z) * 69 - d.x * side;
      let pitch = 0;
      // Keep an unfiltered control. A remote shoulder can overlap in XY
      // but be beyond its actual paved margin and discarded in road.ts.
      const raw = ray(x, z);
      if (raw == null) state.rawMissing++;
      else if (!a)
        state.rawHeightGap = Math.max(
          state.rawHeightGap,
          Math.abs(raw - 69 * g.userData.deck(f)),
        );
      const h = ray(x, z, (i, j, k, u, v, w) => {
        if (!visible(i, j, k, u, v, w)) return false;
        pitch = Math.max(pitch, grade(i, j, k));
        return true;
      });
      if (raw != null && (h == null || raw > h + 0.001)) state.masked++;
      state.near++;
      if (h == null) {
        state.missing++;
        if (!a) state.emptyEye++;
        if (process.env.DETAIL) console.error(c.id, m, a, offset);
        continue;
      }
      if (a === 0)
        state.heightGap = Math.max(
          state.heightGap,
          Math.abs(h - 69 * g.userData.deck(f)),
        );
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      if (pitch > 21) state.hit++;
      if (pitch > 40) state.big++;
      if (pitch > state.worst) {
        state.worst = pitch;
        state.at = m;
      }
    }
    state.rise = Math.max(state.rise, hi - lo);
  }
  return state;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected())
    console.log(
      JSON.stringify(await inspectCourse(c, (o) => facets(o)), (_, v) =>
        typeof v === "number" ? +v.toFixed(4) : v,
      ),
    );
