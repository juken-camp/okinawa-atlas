import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const width of [393, 1200]) {
    const p = await browser.newPage({
      viewport: { width, height: 850 },
      isMobile: width === 393,
      hasTouch: width === 393,
    });
    await p.goto(
      (process.env.BASE || "http://localhost:4173") + "/review/routes/",
    );
    await p.evaluate(() =>
      Promise.all(Array.from(document.images, (img) => img.decode())),
    );
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    const groups = p.locator(".compare");
    const n = await groups.count();
    assert.ok(n >= 14);
    for (let i = 0; i < n; i++) {
      const g = groups.nth(i);
      assert.ok(await g.locator(".after").isVisible());
      await g.locator("label").first().click();
      assert.ok(await g.locator(".before").isVisible());
      assert.ok(!(await g.locator(".after").isVisible()));
      if (await g.locator(".extra").count()) {
        await g.locator("label").last().click();
        assert.ok(await g.locator(".alt").isVisible());
        assert.ok(!(await g.locator(".after").isVisible()));
      }
      await g.locator("label").nth(1).click();
      assert.ok(await g.locator(".after").isVisible());
    }
    await p.evaluate(() => scrollTo(0, 0));
    await p.screenshot({
      path: "/tmp/regions-review" + width + ".png",
      fullPage: true,
    });
    console.log("ok: gallery", width);
    await p.close();
  }
} finally {
  await browser.close();
}
