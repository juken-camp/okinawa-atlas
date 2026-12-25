import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import survey from "./plateau-audit.json" with { type: "json" };
import assert from "node:assert/strict";

// Test-only response substitution. Do not give the production app a way to
// attribute unknown data to PLATEAU, or to load a mismatched index.
export async function control(page) {
  const stripped = new Set();
  await page.route(/\/(blocks|frontage)\/\d+-\d+\.bin$/, async (route) => {
    const [, dir, key] = route
      .request()
      .url()
      .match(/\/(blocks|frontage)\/(\d+-\d+)\.bin$/);
    const audit = survey[key];
    if (!audit) return route.continue();
    const response = await route.fetch(),
      blob = await response.body();
    let data = JSON.parse(gunzipSync(blob));
    if (dir === "blocks") {
      assert.equal(
        createHash("sha256").update(blob).digest("hex"),
        audit.sha256,
      );
      data = data.slice(audit.rows);
      stripped.add(key);
    } else {
      data[0] -= audit.rows;
      data[2] = data[2].slice(audit.rows);
      assert.equal(data[0] + data[1].length, data[2].length);
    }
    await route.fulfill({
      status: 200,
      contentType: "application/octet-stream",
      body: gzipSync(JSON.stringify(data)),
    });
  });
  return stripped;
}
