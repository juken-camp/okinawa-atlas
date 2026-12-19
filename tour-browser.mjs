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
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 200));
  });
  const shot = async (n) => {
    await p.screenshot({ path: "/tmp/trip-" + n + ".png" });
    console.log(
      n,
      await p.innerText("#stage"),
      await p.innerText("#tripCompass"),
    );
  };
  p.setDefaultTimeout(120000);
  await p.screenshot({ path: "/tmp/trip-home.png" });
  await p.tap("#tripEntry");
  await p.tap("#tripSearch");
  await p.fill("#find", "那覇市久茂地1丁目");
  await p.locator(".result").first().waitFor();
  console.log(await p.locator(".result").first().innerText());
  await p.goto((process.env.BASE || "http://localhost:4173") + "/#commute");
  await p.waitForSelector("#fitRoute");
  await p.waitForSelector("canvas[data-map-ready=true]");
  await shot("select");
  for (const mode of (process.env.BUS_ONLY ? ["bus"] : ["walk", "car", "bus"])) {
    await p.tap({ walk: "#walkRide", car: "#drive", bus: "#busRide" }[mode]);
    await p.waitForSelector("#tour");
    await p.tap("#look");
    await p.waitForFunction(
      () => document.querySelector("#play").textContent === "再生",
    );
    if (mode === "bus") await p.tap("#board");
    else await p.locator("#seek").fill("3320");
    await p.waitForSelector("#tour[data-mode=" + mode + "]");
    await p.waitForTimeout(1200);
    await shot(mode);
    if (mode === "walk") {
      const before = await p.innerText("#tripCompass");
      const pos = await p.inputValue("#seek");
      await p.mouse.move(120, 345);
      await p.mouse.down();
      await p.mouse.move(305, 358, { steps: 3 });
      await p.mouse.up();
      await p.waitForSelector("#front");
      assert.notEqual(await p.innerText("#tripCompass"), before);
      assert.equal(await p.inputValue("#seek"), pos);
      await shot("look");
      await p.tap("#front");
      await p.selectOption("#speed", "0");
      await p.tap("#play");
      await p.waitForFunction(
        () => Number(document.querySelector("#seek").value) > 3320,
      );
      await p.tap("#play");
      await p.selectOption("#speed", "5");
    }
    if (mode === "bus") {
      const seek=p.locator("#seek");
      const start=Number(await seek.inputValue());
      await p.tap("#alight");
      await p.waitForSelector("#tour[data-mode=walk]");
      const end=Number(await seek.inputValue());
      assert.ok(end>start);
      await seek.fill(String(Math.round((start+end)/2)));
      await p.waitForSelector("#tour[data-mode=bus]");
      await p.waitForTimeout(1100);
      await shot("bus-mid");
      await p.tap("#view");
      await p.waitForSelector("#tour.overhead");
      await p.waitForTimeout(900);
      await shot("bus-above");
      await p.tap("#view");
      await p.tap("#alight");
      await p.waitForSelector("#tour[data-mode=walk]");
      assert.match(await p.innerText("#stage"), /下車/);
    }
    await p.tap("#endTour");
  }
  await p.tap("#swap");
  await p.waitForSelector("#fitRoute");
  assert.match(await p.innerText("#returnPoint"), /県庁前/);
  assert.deepEqual(errors, []);
  console.log("PASS");
} finally {
  await b.close();
}
