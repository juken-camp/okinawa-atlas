// Quick CPU iteration. NEVER count this output as browser or timing evidence.
// If given a second directory compare the fields against actual WebGL inputs.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
const [dir, actual] = process.argv.slice(2);
if (!dir) throw Error("Expected an empty output directory");
for (const c of selected()) {
  const offline = [];
  if (process.env.NO_EXTRA) offline.push("roads/");
  if (process.env.NO_SIDES) offline.push("roads/s1/");
  if (process.env.NO_SURVEY) offline.push("tran/");
  await inspectCourse(
    c,
    ({ g, length, t, requests }) => {
      const {
        position: p,
        roadWidth: w,
        offsetM: o,
        junction: j,
        streetInfo: si,
        crossingM: x,
        vergeM: v,
        paving: b,
        markM: m,
      } = g.attributes;
      const n = p.count / 2 - 1,
        at = Math.round(t * n);
      const samples = [],
        counts = {};
      for (let i = Math.max(0, at - 110); i <= Math.min(n, at + 110); i++) {
        const k = i * 2,
          s = g.userData.source?.[i] ?? 0;
        samples.push([
          (i * length) / n,
          p.getX(k),
          p.getY(k),
          p.getZ(k),
          p.getX(k + 1),
          p.getY(k + 1),
          p.getZ(k + 1),
          w.getX(k),
          o.getX(k),
          j.getX(k),
          j.getY(k),
          g.userData.tags[i],
          g.userData.under[i],
          si.getZ(k),
          x.getX(k),
          s,
          v?.getX(k) ?? null,
          v?.getY(k) ?? null,
          b?.getX(k) ?? null,
          b?.getY(k) ?? null,
          b?.getZ(k) ?? null,
          b?.getW(k) ?? null,
          m?.getZ(k) ?? null,
          m?.getW(k) ?? null,
          g.userData.sideBasis?.[i] ?? 0,
        ]);
        counts[s] = (counts[s] ?? 0) + 1;
      }
      const profile = {
        cpu: true,
        samples,
        requests,
        counts,
        areas: g.userData.surveyCount ?? 0,
      };
      mkdirSync(dir + "/" + c.id, { recursive: true });
      writeFileSync(
        dir + "/" + c.id + "/profile.json",
        JSON.stringify(profile) + "\n",
      );
      const row = samples.find((r) => r[0] === (at * length) / n);
      let deviation;
      if (actual) {
        const file = JSON.parse(
          readFileSync(actual + "/" + c.id + "/profile.json"),
        );
        if (file.cpu) throw Error("Need a browser capture");
        if (file.samples.length !== samples.length)
          throw Error("Sample count differs");
        deviation = 0;
        for (const [k, values] of file.samples.entries())
          for (let i = 0; i < values.length; i++)
            deviation = Math.max(
              deviation,
              Math.abs(values[i] - samples[k][i]),
            );
      }
      console.log(
        c.id,
        JSON.stringify(counts),
        ...[7, 8, 16, 17].map((k) => +row[k]?.toFixed(2)),
        "area",
        profile.areas,
        "browser Δ",
        deviation ?? "—",
      );
    },
    { offline },
  );
}
