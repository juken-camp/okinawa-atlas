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
  p.setDefaultTimeout(120000);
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
  await p.waitForSelector("#tour[data-mode=car]");
  const set = (id, v) =>
    p.evaluate(
      ([id, v]) => {
        const e = document.getElementById(id);
        e.value = v;
        e.dispatchEvent(new Event(id === "seek" ? "input" : "change"));
      },
      [id, v],
    );
  const wait = (sel, s) =>
    p.waitForFunction(
      ([sel, s]) => document.querySelector(sel)?.textContent === s,
      [sel, s],
    );
  await set("speed", 1);
  await set("seek", 3270);
  await set("pace", 48);
  await wait("#kmh", "48");
  await shot("gauge");
  await click("#play");
  await wait("#kmh", "0");
  assert.equal(await p.textContent("#gear"), "P");
  const before = await p.locator(".cockpit").boundingBox();
  await click("#moveControls");
  const after = await p.locator(".cockpit").boundingBox();
  assert.ok(Math.hypot(before.x - after.x, before.y - after.y) > 50);
  await shot("moved");
  await click("#moveControls");
  await click("#view");
  await wait("#view", "目線");
  await shot("overhead");
  await click("#view");
  if (desktop) {
    const b = await p.locator("#moveControls").boundingBox();
    await p.mouse.move(b.x + 10, b.y + 10);
    await p.mouse.down();
    await p.mouse.move(b.x + 150, b.y - 180, { steps: 4 });
    await p.mouse.up();
    const moved = await p.locator(".cockpit").boundingBox();
    assert.ok(moved.y < before.y - 90);
  }
  await click("#switchMode");
  await p.waitForSelector("#tour[data-mode=walk]");
  await shot("walkhere");
  await click("#switchMode");
  await p.waitForSelector("#tour[data-mode=car]");
  await wait("#kmh", "0");
  await click("#play");
  await wait("#kmh", "48");
  await click("#endTour");
  assert.deepEqual(errors, []);
  console.log("PASS");
} finally {
  await browser.close();
}
