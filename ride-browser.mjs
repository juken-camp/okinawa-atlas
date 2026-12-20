import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const desktop = !!process.env.DESKTOP;
  const page = await browser.newPage({
    viewport: desktop
      ? { width: 1050, height: 685 }
      : { width: 393, height: 852 },
    isMobile: !desktop,
    hasTouch: !desktop,
    reducedMotion: "reduce",
    deviceScaleFactor: Number(process.env.DPR || 1),
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 300));
  });
  page.setDefaultTimeout(120000);
  const shot = async (name) => {
    console.log(
      name,
      await page.locator("#cueText").innerText(),
      await page.getAttribute("#tour", "data-offset"),
      errors,
    );
    await page.screenshot({
      path: "/tmp/" + (desktop ? "pc" : "mobile") + "-ride-" + name + ".png",
    });
  };
  const press = (id) => page.locator("#" + id).evaluate((b) => b.click());
  const seek = (n) =>
    page.locator("#seek").evaluate((e, v) => {
      e.value = v;
      e.dispatchEvent(new Event("input"));
    }, n);
  const waitMode = (mode) =>
    page.waitForSelector("#tour:not(.warming)[data-mode=" + mode + "]");
  await page.goto((process.env.BASE || "http://localhost:4173") + "/#commute");
  await page.waitForSelector("#fitRoute");
  const start = async (id, mode) => {
    await press(id);
    await waitMode(mode);
    await page.evaluate(() => {
      const b = document.querySelector("#play");
      if (b.textContent === "一時停止") b.click();
    });
  };
  await start("drive", "car");
  await seek(3300);
  await page.waitForTimeout(2000);
  await shot("car");
  await press("moveControls");
  await page.waitForTimeout(450);
  if (!desktop)
    assert.ok(
      await page
        .locator(".wheel")
        .evaluate(
          (e) => Math.abs(e.getBoundingClientRect().bottom - innerHeight) < 2,
        ),
    );
  await shot("dock");
  await press("moveControls");
  await press("fold");
  await page.waitForTimeout(400);
  await shot("compact");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    window.levels = [];
    new MutationObserver(() =>
      window.levels.push(+document.querySelector("#tour").dataset.lift),
    ).observe(document.querySelector("#tour"), {
      attributes: true,
      attributeFilter: ["data-lift"],
    });
  });
  await page.waitForTimeout(1250);
  await press("view");
  await page.waitForSelector("#tour.birdEye");
  assert.ok(
    await page.evaluate(() => window.levels.some((v) => v > 0 && v < 1)),
  );
  await shot("overhead");
  await press("view");
  await page.waitForSelector('#tour[data-lift="0.000"]');
  await page.emulateMedia({ reducedMotion: "reduce" });
  await press("fold");
  await press("endTour");
  await start("walkRide", "walk");
  await seek(3320);
  await page.waitForTimeout(2500);
  await shot("walk");
  await press("endTour");
  await start("busRide", "walk");
  await press("board");
  await waitMode("bus");
  await page.waitForTimeout(1300);
  await shot("bus");
  const pos = await page.inputValue("#seek");
  for (const [side, name] of [
    [1, "left"],
    [-1, "right"],
    [0, "front"],
  ]) {
    await press("windowView");
    await page.waitForSelector('#tour[data-side="' + side + '"]');
    await shot(name);
    assert.equal(await page.inputValue("#seek"), pos);
  }
  await press("alight");
  await waitMode("walk");
  assert.equal(await page.isVisible("#windowView"), false);
  await press("endTour");
  assert.deepEqual(errors, []);
  console.log("PASS");
} finally {
  await browser.close();
}
