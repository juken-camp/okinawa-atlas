// Compare locally saved pages, not live responses. Download instructions in
// docs/street-scene.md. No almanac is shipped to the browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  solarDay,
  localInstant,
  minuteOfDay,
  skyPosition,
} from "../drive/solar-time.ts";

const folder = process.argv[2];
assert.ok(
  folder,
  "Pass a folder containing s4801.html through s4812.html for 2026",
);
const label = (n) => String(n).padStart(2, "0");
const place = { lat: 26.2167, lon: 127.6667 };
const sample = { rise: [], noon: [], set: [], azimuth: [], altitude: [] };
for (let m = 1; m <= 12; m++) {
  const html = new TextDecoder("euc-jp").decode(
    readFileSync(join(folder, "s48" + label(m) + ".html")),
  );
  assert.ok(
    html.includes("那覇(沖縄県)") &&
      html.includes("(2026)" + label(m) + "月") &&
      html.includes("26.2167") &&
      html.includes("127.6667"),
  );
  let days = 0;
  for (const [, line] of html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs)) {
    const [d, r, a, n, h, s, b] = line
      .replace(/<[^>]*>/g, " ")
      .trim()
      .split(/\s+/);
    if (!Number(d)) continue;
    assert.equal(++days, Number(d));
    const date = `2026-${label(m)}-${label(days)}`;
    const t = solarDay(localInstant(date, "12:00"), place);
    const at = (time) =>
      skyPosition(localInstant(date, time.padStart(5, "0")), place);
    for (const [k, v] of [
      ["rise", r],
      ["noon", n],
      ["set", s],
    ]) {
      sample[k].push(
        Math.abs(minuteOfDay(t[k]) - minuteOfDay(v.padStart(5, "0"))),
      );
    }
    sample.azimuth.push(
      Math.abs(at(r).azimuth - Number(a)),
      Math.abs(at(s).azimuth - Number(b)),
    );
    sample.altitude.push(Math.abs(at(n).altitude - Number(h)));
  }
  assert.equal(days, new Date(Date.UTC(2026, m, 0)).getUTCDate());
}
for (const [k, errors] of Object.entries(sample)) {
  const max = Math.max(...errors);
  const angle = k === "azimuth" || k === "altitude";
  console.log(
    k,
    errors.length,
    "exact",
    errors.filter((n) => n === 0).length,
    "max",
    max.toFixed(3),
    angle ? "deg" : "min",
  );
  assert.ok(max <= (angle ? 0.3 : 1), k);
}
