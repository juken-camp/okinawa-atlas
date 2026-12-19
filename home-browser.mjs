import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 393, height: 852 },
    permissions: ["geolocation"],
    geolocation: { latitude: 26.302, longitude: 127.76 },
    reducedMotion: "reduce",
  });
  p.on("pageerror", console.error);
  p.setDefaultTimeout(25000);
  await p.goto(process.env.BASE || "http://localhost:4173");
  await p.tap("#begin");
  const ready = () => p.waitForSelector("canvas[data-map-ready=true]");
  await ready();
  for (const width of [320, 393, 435]) {
    await p.setViewportSize({ width, height: 852 });
    await p.evaluate(() => window.scrollTo(90, 130));
    assert.deepEqual(
      await p.evaluate(() => [
        scrollX,
        scrollY,
        document.documentElement.scrollWidth,
      ]),
      [0, 0, width],
    );
    const loc = await p.locator("#locate").boundingBox();
    assert.ok(
      loc.y + loc.height < (await p.locator("main nav").boundingBox()).y,
    );
  }
  await p.screenshot({ path: "/tmp/nav.png" });
  await p.tap("#locate");
  await p.waitForSelector("#targetPin.gps span");
  await p.tap("#homeSettings");
  await p.tap("#saveHome");
  await p.reload();
  await ready();
  await p.tap("#search");
  await p.fill("#find", "北谷高校");
  await p.locator(".row").first().tap();
  await p.tap("#schoolPoint");
  assert.equal(await p.inputValue("#origin"), "home");
  await p.waitForSelector("#fitRoute");
  console.log(await p.innerText("#placeCard"));
  await p.tap("#fitRoute");
  await p.waitForTimeout(900);
  await p.screenshot({ path: "/tmp/route.png" });
  await p.tap("#homeSettings");
  await p.tap("#removeHome");
  assert.equal(
    await p.evaluate(() => localStorage.getItem("atlas.home.v1")),
    null,
  );
  assert.equal(await p.inputValue("#origin"), "");
  console.log("PASS");
} finally {
  await b.close();
}
