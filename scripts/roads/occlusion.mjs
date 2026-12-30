// node scripts/roads/occlusion.mjs report.json baseline-dir [trial-dir...]
// Use the original daytime DETAIL=1 temporal output and same directory order.
// WALKERS=1 at capture AND temporal analysis supplies the optional person rays.
// The timed three-model build also needs WALKERS=1 to record its clock.
// Separate image measurements from potential occlusion. No pulse is removed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan, pathAt } from "./courses.mjs";
import { trafficRays, verifyFleet } from "./traffic-rays.mjs";

const [report, ...dirs] = process.argv.slice(2);
const read = (file) => JSON.parse(readFileSync(file));
const { pulses, totals, detail } = read(report);
assert.ok(pulses, "Expected a DETAIL=1 temporal report");
assert.equal(dirs.length, totals.length);
assert.equal(
  pulses.length,
  totals.reduce((s, r) => s + r.pulses, 0),
);
const overlaps = [],
  results = [];
for (const [id, ...metrics] of detail) {
  if (!metrics.some((r) => r.pulses)) continue;
  const versions = dirs.map((dir) =>
    verifyFleet(read(dir + "/" + id + "/resources.json")),
  );
  const reference = read(dirs[0] + "/" + id + "/stats.json");
  const { route } = plan(reference.course);
  const { at } = pathAt(route);
  for (const [run, dir] of dirs.entries()) {
    const events = pulses.filter((p) => p.id === id && p.run === run);
    assert.equal(events.length, metrics[run].pulses);
    if (!events.length) continue;
    const prefix = dir + "/" + id + "/";
    const { course, rows, viewport, errors } = read(prefix + "stats.json");
    assert.deepEqual(course, reference.course);
    assert.equal(errors.length, 0);
    const motion = versions[run];
    const { samples } = read(prefix + "profile.json");
    const frames = [],
      prior = new Set();
    const walkers = events.every((p) => p.footprint);
    const counts = { centre: 0, tapOnly: 0, shadowCandidate: 0, unresolved: 0 };
    const labels = {};
    for (const {
      m,
      lateral,
      frame,
      uv,
      body,
      footprint,
      luma,
      sight,
      matchedLocal,
    } of events) {
      const xz = at(m / route.length);
      const d = at((m + 1) / route.length)
        .sub(at((m - 1) / route.length))
        .normalize();
      xz.x += (d.z * lateral) / 69;
      xz.z -= (d.x * lateral) / 69;
      const cars = uv.map((point, j) => {
        const i = frame + j - 1;
        frames[i] ??= trafficRays(rows[i], viewport, samples, at, route.length);
        return frames[i](xz, point);
      });
      // Report joint hits too. Intersection alone cannot prove the source
      // of a brightness reversal, particularly on glass or cutout footwear.
      const flags = {
        walker: body,
        vehicle: cars.some((p) => p.body),
        walkerTap: footprint?.some(([n]) => n),
        vehicleTap: cars.some((p) => p.tap),
        contact: cars.some((p) => p.disc),
        sun: cars.some((p) => p.cast),
      };
      const hits = Object.keys(flags).filter((k) => flags[k]);
      const label = hits[0] ?? "unresolved";
      const group =
        flags.walker || flags.vehicle
          ? "centre"
          : flags.walkerTap || flags.vehicleTap
            ? "tapOnly"
            : flags.contact || flags.sun
              ? "shadowCandidate"
              : "unresolved";
      counts[group]++;
      labels[label] = (labels[label] || 0) + 1;
      const key = m + "/" + lateral + "/";
      const consecutive = prior.has(key + (frame - 1));
      prior.add(key + frame);
      if (process.env.DETAIL === "1")
        results.push({
          id,
          run,
          frame,
          m,
          lateral,
          luma,
          uv,
          group,
          hits,
          consecutive,
          ...(sight ? { sight, matchedLocal } : {}),
        });
    }
    overlaps.push({ id, run, motion, walkers, ...counts, labels });
  }
}
console.log(JSON.stringify({ totals, overlaps, results }, null, 2));
