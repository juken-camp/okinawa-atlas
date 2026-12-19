import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
const base = process.env.BASE || "http://localhost:4173";
try {
  const desktop = process.env.DESKTOP === "1";
  const p = await browser.newPage({
    viewport: desktop
      ? { width: 1180, height: 720 }
      : { width: 393, height: 852 },
    hasTouch: !desktop,
    isMobile: !desktop,
    reducedMotion: "reduce",
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 500));
  });
  p.setDefaultTimeout(60000);
  const click = async (s) => (desktop ? p.click(s) : p.tap(s));
  const shot = async (n) => {
    await p.screenshot({
      path: "/tmp/" + (desktop ? "desk-" : "mob-") + n + ".png",
    });
    console.log(n, errors);
  };
  await p.goto(base + "/#naha");
  await p.waitForSelector("#fitRoute");
  await p.waitForSelector("canvas[data-map-ready=true]");
  await click("#drive");
  await click("#look");
  for (const v of [3270, 7160, 4500, 1680, 5500, 8870]) {
    await p.locator("#seek").fill(String(v));
    await p.waitForTimeout(1500);
    await shot("drive" + v);
  }
  await click("#endTour");
  assert.deepEqual(errors, []);
  console.log("PASS");
} finally {
  await browser.close();
}
