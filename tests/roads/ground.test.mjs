import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";

const panel = [...courses, ...throughRoutes()];
const course = (id) => panel.find((c) => c.id === id);
// Pixel-centre interpolation of GSI DEM5A, or 5B for Miyako and Ishigaki.
// Ground change over 30 m, not a surveyed profile. See docs/roads/SOURCES.md.
const sections = [
  ["coast-walk-rev", 780, 5.16, 5.12],
  ["itoman", 365, 2.97, 2.24],
  ["miyako", 15, 18.3, 16.14],
  ["shuri", 2955, 34.6, 37.97],
  ["ishigaki", 695, 6.09, 8.35],
  ["nago", 1235, 21.65, 19.8],
  ["route58", 750, 2.6, 3.54],
  ["chatan", 715, 4.03, 2.97],
];

test("海岸で平らな道を長い急坂にしない", async () => {
  const [id, m, first, last] = sections[0];
  const delta = await inspectCourse(
    { ...course(id), metres: m + 15 },
    ({ g, length }) => {
      const y = g.userData.deck;
      return (y((m + 30) / length) - y(m / length)) * 69;
    },
  );
  assert.ok(Math.abs(delta - (last - first)) < 3.55, "30 mの高低差 " + delta);
});
test("島・市街・山間の大きく外れた勾配を総合で改善", async () => {
  const errors = [];
  for (const [id, m, a, b] of sections) {
    const d = await inspectCourse(
      { ...course(id), metres: m + 15 },
      ({ g, length }) => {
        const y = g.userData.deck;
        return (y((m + 30) / length) - y(m / length)) * 69;
      },
    );
    errors.push(Math.abs(((d - (b - a)) * 100) / 30));
  }
  assert.ok(
    errors.reduce((a, b) => a + b, 0) / errors.length < 7,
    JSON.stringify(errors),
  );
});
