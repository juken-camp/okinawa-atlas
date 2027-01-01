// Request planning only. The player sees no mocked response until after
// the synchronous queries. Each file size below is its packaged gzip
// length, with neither network timing nor HTTP cache/headers included.
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import {
  plan,
  coord,
  pathAt,
  controlRoutes,
  extraControls,
} from "./courses.mjs";
import { lightRoutes } from "./light-routes.mjs";
import { supportRoutes } from "./support-routes.mjs";
import "./model.mjs";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
const { roadPages } = await import("../../drive/roads/pages.ts");
const routes = controlRoutes().concat(
  supportRoutes().filter((c) => c.mode === "walk"),
  extraControls(),
  lightRoutes(plan, coord),
);
const actual = globalThis.fetch;
const sizes = [];
for (const c of routes) {
  assert.ok(!c.holdout && c.mode === "walk");
  const { route } = plan({ ...c, metres: 0 }),
    { at } = pathAt(route);
  const g = roadGeometry(at, route.length, true, () => 0);
  const { x, z } = at(0);
  const requests = [];
  globalThis.fetch = async (url, { priority }) => {
    if (url.startsWith("./roads/s1/"))
      requests.push({
        url,
        priority,
        bytes: statSync(url.replace("./", "public/")).size,
      });
    return { ok: false };
  };
  const pages = roadPages(() => {});
  try {
    pages.around(x, z, true);
    const initial = requests.length;
    pages.prime(g, route.length);
    const n = requests.length;
    pages.prime(g, route.length);
    assert.equal(n, requests.length);
    const extra = requests.slice(initial);
    const bytes = extra.reduce((s, r) => s + r.bytes, 0);
    assert.ok(n <= 6 && extra.every((r) => r.priority === "low"));
    assert.equal(new Set(requests.map((r) => r.url)).size, n);
    assert.ok(!bytes || route.length >= 850);
    sizes.push(bytes);
    console.log(
      JSON.stringify({ id: c.id, length: route.length, initial, extra, bytes }),
    );
  } finally {
    globalThis.fetch = actual;
    pages.dispose();
    g.dispose();
    await tick();
  }
}
sizes.sort((a, b) => a - b);
console.error({
  routes: sizes.length,
  extra: sizes.filter(Boolean).length,
  total: sizes.reduce((x, y) => x + y, 0),
  p50: sizes[Math.ceil(sizes.length * 0.5) - 1],
  p95: sizes[Math.ceil(sizes.length * 0.95) - 1],
  max: sizes.at(-1),
});
