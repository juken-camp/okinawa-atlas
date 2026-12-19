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
  await p.goto(base);
  await shot("index");
  await click("#travelEntry");
  await shot("planner");
  if (!desktop) {
    for (const [i, name] of ["県庁前", "牧志"].entries()) {
      await click("#point" + i);
      await p.fill("#find", name);
      await p.locator("button.result").filter({ hasText: "駅" }).first().tap();
    }
    await click("#goTrip");
  } else await click('[data-walk="1"]');
  await p.waitForSelector("#fitRoute");
  await p.waitForSelector("canvas[data-map-ready=true]");
  console.log(await p.innerText("#returnPoint"), await p.innerText("#range"));
  await shot("selected");
  await click("#walkRide");
  await click("#look");
  await p.locator("#seek").fill("3270");
  await p.waitForTimeout(1800);
  await shot("street");
  await p.locator("#seek").fill("7160");
  await p.waitForTimeout(900);
  await shot("street2");
  await click("#endTour");
  await click("#editTrip");
  await click("#pick1");
  await p.waitForSelector("#pickPin");
  await shot("picking");
  await click("#world canvas");
  await p.waitForTimeout(700);
  await click("#pickDone");
  await shot("newpoint");
  assert.match(await p.innerText("#point1"), /\d+\.\d+/);
  await click("#goTrip");
  await p.waitForSelector("#swap");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    desktop ? 1180 : 393,
  );
  assert.deepEqual(errors, []);
  console.log("PASS");
} finally {
  await browser.close();
}
