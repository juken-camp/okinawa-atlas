import assert from "node:assert/strict";
import { chromium } from "playwright";
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const desktop = !!process.env.DESKTOP,
    tag = process.env.TAG || "drive",
    before = tag === "before";
  const p = await b.newPage({
    viewport: desktop
      ? { width: 1080, height: 680 }
      : { width: 393, height: 852 },
    hasTouch: !desktop,
    isMobile: !desktop,
    reducedMotion: "reduce",
  });
  const errors = [];
  p.setDefaultTimeout(120000);
  p.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.log(m.text().slice(0, 900));
    }
  });
  p.on("pageerror", (e) => {
    errors.push(String(e));
    console.log(String(e));
  });
  let resume;
  const pending = new Promise((r) => (resume = r));
  const blocked = [];
  await p.route(
    /\/(trip-sky|ground|facades|entrances|tree)\.webp$/,
    async (r) => {
      blocked.push(r.request().url());
      await pending;
      await r.continue();
    },
  );
  const base = process.env.BASE || "http://localhost:4173";
  if (desktop) await p.goto(base + "/#naha");
  else {
    await p.goto(base);
    await p.click("#tripEntry");
    const option = await p
      .locator("#tripSchool option")
      .evaluateAll(
        (nodes) => nodes.find((n) => n.textContent.includes("宜野座")).value,
      );
    await p.selectOption("#tripSchool", option);
    await p.click("#tripSearch");
    await p.fill("#find", "県庁前駅");
    await p.locator(".result").first().click();
  }
  await p.waitForSelector("#fitRoute");
  await p.waitForSelector("canvas[data-map-ready=true]");
  console.log("selected", await p.innerText("#returnPoint"));
  await p.click("#drive");
  await p.waitForSelector("#tour");
  async function snap(k) {
    await p.screenshot({ path: "/tmp/" + tag + "-" + k + ".png" });
    console.log(
      k,
      await p.evaluate(() => [
        seek.value,
        document.querySelector("#tour").className,
        document.querySelector("#remain").textContent,
      ]),
    );
  }
  await p.waitForTimeout(450);
  await snap("blocked");
  console.log("blocked files", blocked.length);
  if (!before) {
    assert.equal(await p.inputValue("#seek"), "0");
    assert.ok(blocked.length >= 4);
    assert.ok(await p.isVisible("#waitingStreet"));
  }
  resume();
  await p.waitForFunction(
    () => Number(document.querySelector("#seek").value) > 0,
  );
  await p.evaluate(() => document.querySelector("#play").click());
  for (const v of desktop ? [0, 3270, 7100] : [0, 112, 630, 3500]) {
    await p.locator("#seek").fill(String(v));
    await p.waitForTimeout(1550);
    await snap(v);
  }
  if (!before) {
    await p.click("#panorama");
    await snap("clear");
    await p.click("#panorama");
    const start = await p.inputValue("#seek");
    await p.click("#stroll");
    await p.waitForSelector("#tour.roaming");
    const stick = await p.locator("#stick").boundingBox();
    let release;
    if (desktop) {
      await p.keyboard.down("w");
      release = () => p.keyboard.up("w");
    } else {
      const cdp = await p.context().newCDPSession(p);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: stick.x + stick.width / 2, y: stick.y + 8 }],
      });
      release = () =>
        cdp.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
    }
    await p.waitForFunction(
      () => Number(document.querySelector("#tour").dataset.roam) > 0.75,
    );
    await release();
    await p.mouse.move(200, 255);
    await p.mouse.down();
    await p.mouse.move(300, 260);
    await p.mouse.up();
    await snap("roam");
    await p.click("#onFoot div button");
    await p.waitForSelector("#tour.roaming", { state: "hidden" });
    assert.equal(await p.inputValue("#seek"), start);
    assert.equal(await p.innerText("#play"), "再生");
  }
  await p.click("#endTour");
  await p.waitForSelector("#tour", { state: "hidden" });
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
