import { chromium } from "playwright";
import assert from "node:assert/strict";
import photos from "./photos.json" with { type: "json" };
import schools from "./schools.json" with { type: "json" };
import { mkdirSync } from "node:fs";
const shots = process.env.SHOTS || "shots";
mkdirSync(shots, { recursive: true });
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({
    viewport: { width: 393, height: 648 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(100000);
  await p.goto(process.env.BASE || "http://localhost:4173");
  await p.evaluate(() => document.fonts.ready);
  assert.equal(await p.locator("#brand img").count(), 0);
  assert.equal(
    await p.evaluate(
      () =>
        performance
          .getEntriesByType("resource")
          .filter((e) => e.name.includes("/schools/")).length,
    ),
    0,
  );
  await p.tap("#about");
  await p.locator("dialog .photoSources summary").click();
  assert.equal(
    await p
      .locator('dialog .photoSources a[href*="commons.wikimedia.org"]')
      .count(),
    photos.length,
  );
  await p.tap("#close");
  await p.evaluate(async (items) => {
    for (const { file } of items) {
      const img = new Image();
      img.src = "./schools/" + file;
      await img.decode();
      if (!img.naturalWidth) throw Error(file);
    }
  }, photos);
  console.log("Photos decoded", photos.length);
  await p.tap("#list");
  await p.tap("#filters button:nth-child(3)");
  await p.screenshot({ path: shots + "/private-list.png" });
  await p.tap("#close");
  await p.tap("#search");
  await p.fill("#find", "ヒューマンキャンパス");
  await p.locator(".searchSchool").first().tap();
  await p.waitForSelector("canvas[data-moving=false][data-map-ready=true]");
  await p.locator(".spot img").evaluate((img) => img.decode());
  await p.screenshot({ path: shots + "/private-detail.png" });
  await p.tap(".viewPhoto");
  assert.match(await p.innerText(".byline"), /Uparu/);
  assert.doesNotMatch(await p.innerText(".byline"), /学校別データブック/);
  await p.screenshot({ path: shots + "/private-photo.png" });
  await p.tap(".photoViewer button");
  await p.tap("#close");
  for (const width of [393, 320]) {
    await p.setViewportSize({ width, height: 648 });
    const results = await p.evaluate((count) => {
      const q = (s) => document.querySelector(s);
      const results = [];
      for (let i = 0; i < count; i++) {
        q("#list").click();
        document.querySelectorAll("#rows .row")[i].click();
        const h = q(".spot h2"),
          cover = q(".spot"),
          control = q(".viewPhoto") || q(".spot .model");
        const text = h.getBoundingClientRect(),
          bounds = control.getBoundingClientRect();
        results.push([
          h.textContent,
          q(".spot img")?.getAttribute("src") || null,
          cover.scrollWidth <= cover.clientWidth &&
            text.right <= bounds.left + 1,
        ]);
        q("#close").click();
      }
      return results;
    }, schools.length);
    for (const [i, [name, src, fits]] of results.entries()) {
      const s = schools[i],
        photo = photos.find((pic) => pic.school === s.name);
      assert.equal(name, s.name + (s.name.endsWith("学院") ? "" : "高校"));
      assert.equal(src, photo ? "./schools/" + photo.file : null);
      assert.ok(fits, width + " " + name);
    }
    console.log("PASS", width, results.length);
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
