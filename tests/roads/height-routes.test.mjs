import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { plan, selected, station } from "../../scripts/roads/courses.mjs";
import { heightRoutes } from "../../scripts/roads/height-routes.mjs";

// id, route length (m), 1/10000 station, longitude, latitude, bearing
const expected = [
  ["fresh-east-hill", 2059.962, 8738, 128.1811022, 26.6263713, 121.48],
  ["fresh-south-town", 3009.418, 415, 127.7734431, 26.1856947, 75.16],
  ["fresh-west-road", 2175.265, 8298, 127.7341457, 26.3929954, 230.81],
  ["fresh-south-rise", 1828.362, 5852, 127.810839, 26.1585136, 79.57],
  ["fresh-kume-inland", 1421.209, 2639, 126.7646942, 26.3677901, 269.58],
  ["fresh-miyako-inland", 2041.812, 1763, 125.3402815, 24.7709553, 145.91],
  ["fresh-ishigaki-inland", 1565.166, 799, 124.23463, 24.435968, 76.28],
  ["fresh-yaeyama-west", 2096.545, 1669, 123.8329154, 24.4054644, 236],
];
test("共通標高の比較経路は明示指定に限り、固定した端点・向き・視点を使う", () => {
  const { COURSES, SET } = process.env;
  try {
    delete process.env.COURSES;
    delete process.env.SET;
    const ids = expected.map((row) => row[0]);
    assert(!selected().some((c) => ids.includes(c.id)));
    process.env.COURSES = ids.join(",");
    const routes = selected();
    assert.deepEqual(routes, heightRoutes());
    // Normalise back to the pre-fit list. The source had no display
    // names and used metre zero for the full length sweep.
    const point = ({ lon, lat }) => ({ lon, lat });
    const pins = routes.map(({ id, area, mode, from, to }) => ({
      id,
      area,
      mode,
      from: point(from),
      to: point(to),
      metres: 0,
    }));
    const data = JSON.stringify(pins) + "\n";
    assert.equal(
      createHash("sha256").update(data).digest("hex"),
      "da4e9bdbf99bdd53bb368b7b7b00c64ed19ad5df1b4bcb724b877b0f410dcb9a",
    );
    assert.deepEqual(
      routes.map((c) => {
        const { route } = plan(c);
        const { seek, lon, lat, bearing } = station(c, route);
        return [c.id, +route.length.toFixed(3), seek, lon, lat, bearing];
      }),
      expected,
    );
  } finally {
    if (COURSES === undefined) delete process.env.COURSES;
    else process.env.COURSES = COURSES;
    if (SET === undefined) delete process.env.SET;
    else process.env.SET = SET;
  }
});
