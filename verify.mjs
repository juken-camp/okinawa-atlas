import { test } from "node:test";
import assert from "node:assert/strict";
import schools from "./schools.json" with { type: "json" };
import tiles from "./tiles.json" with { type: "json" };
import { readFileSync } from "node:fs";
import "./generate.mjs";
const courses = schools.flatMap((s) => s.courses);
test("学校・学科の一意性と年度別の件数", () => {
  assert.equal(schools.length, 59);
  assert.equal(new Set(schools.map((s) => s.name)).size, 59);
  assert.equal(courses.length, 164);
  assert.equal(new Set(courses.map((c) => c.id)).size, 164);
  assert.equal(courses.filter((c) => c.v[0] == null).length, 17);
  assert.equal(
    courses.reduce((sum, c) => sum + c.v[3], 0),
    14720,
  );
  for (const c of courses) {
    assert.ok(c.dept.length > 0);
    assert.ok(c.v[3] > 0 && c.v[4] >= 20 && c.v[4] <= 50);
    for (const n of [...c.v, c.special])
      assert.ok(n == null || (Number.isFinite(n) && n >= 0));
  }
});
test("全校の座標が地形内にあり各校に表示値がある", () => {
  const counts = tiles.map(() => 0);
  for (const s of schools) {
    const x = ((s.lon + 180) / 360) * 2048,
      y = (1 - Math.asinh(Math.tan((s.lat * Math.PI) / 180)) / Math.PI) * 1024;
    const i = tiles.findIndex(
      ([a, b, w, h]) => x >= a && y >= b && x < a + w / 256 && y < b + h / 256,
    );
    assert.ok(i >= 0 && s.height >= 0 && s.height < 530);
    counts[i]++;
    for (let k = 0; k < 5; k++)
      assert.ok(s.courses.some((c) => c.v[k] != null));
  }
  assert.deepEqual(counts, [52, 1, 3, 3]);
});
test("静的HTMLと検索メタデータ", () => {
  const html = readFileSync("index.html", "utf8");
  assert.equal(html.match(/<article>/g).length, 59);
  assert.equal(html.match(/<section>/g).length, 164);
  for (const s of schools) assert.ok(html.includes(s.name + "高校"));
  const schema = JSON.parse(
    html.split('application/ld+json">')[1].split("</script>")[0],
  );
  assert.ok(readFileSync("public/sitemap.xml", "utf8").includes(schema.url));
  assert.ok(html.includes("og:image"));
});
