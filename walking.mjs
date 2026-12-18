import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
const dir = process.env.SHOTS || "shots";
mkdirSync(dir, { recursive: true });
try {
  for (const width of [393, 1440]) {
    const mobile = width === 393;
    const p = await b.newPage({
      viewport: { width, height: mobile ? 648 : 900 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: "reduce",
      geolocation: { latitude: 26.218, longitude: 127.717 },
      permissions: mobile ? ["geolocation"] : [],
    });
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    p.on("requestfailed", (r) => {
      if (!r.url().includes("gsi.go.jp")) console.log(r.url(), r.failure());
    });
    if (!mobile) await p.route("**/xyz/std/**", (r) => r.abort());
    const shot = async (n) =>
      p.screenshot({ path: dir + "/" + width + "-" + n + ".png" });
    await p.goto(process.env.BASE || "http://localhost:4173");
    await p.click("#search");
    await p.fill("input", "首里城");
    await p.waitForSelector(".result");
    await p.waitForTimeout(450);
    await shot("search");
    await p.locator(".result").first().click();
    await p.waitForSelector("#plan");
    await p.waitForTimeout(2300);
    await shot("walk");
    console.log(
      width,
      await p.innerText(".destHead"),
      await p.innerText("#mapStatus"),
      await p.locator(".leaflet-tile-loaded").count(),
    );
    await p.click("#plan");
    await p.selectOption("#origin", "0");
    await p.click('[data-travel="walking"]');
    const link = async () =>
      new URL(await p.getAttribute("#directions", "href")).searchParams;
    assert.equal((await link()).get("origin"), "26.2173717,127.732331");
    assert.equal((await link()).get("destination"), "26.217,127.71937");
    assert.equal((await link()).get("travelmode"), "walking");
    await shot("route");
    await p.click("#summary button");
    assert.equal(await p.locator(".originPin").count(), 1);
    await p.click('[data-travel="driving"]');
    assert.equal((await link()).get("travelmode"), "driving");
    await p.selectOption("#origin", "-1");
    assert.equal((await link()).has("origin"), false);
    await p.click("#locate");
    await p.waitForFunction(
      () =>
        !document.querySelector("#mapStatus").textContent.includes("確認中"),
    );
    console.log(await p.innerText("#mapStatus"));
    if (mobile) assert.equal((await link()).get("origin"), "26.218,127.717");
    await p.click("#plan");
    for (let i = 0; i < 10; i++) {
      if (
        (await p
          .locator(".leaflet-control-zoom-in")
          .getAttribute("aria-disabled")) === "true"
      )
        break;
      await p.click(".leaflet-control-zoom-in");
      await p.waitForTimeout(350);
    }
    await p.waitForTimeout(1200);
    assert.equal(
      await p.locator(".leaflet-control-zoom-in").getAttribute("aria-disabled"),
      "true",
    );
    await shot("max");
    await p.click("#findWalk");
    await p.fill("#find", "コンビニ");
    await p.waitForSelector(".result");
    console.log(await p.innerText("#found p"));
    await p.click("#close");
    await p.click("#leaveWalk");
    await p.waitForSelector("#landing");
    assert.deepEqual(errors, []);
    await p.close();
  }
} finally {
  await b.close();
}
