import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const name of process.argv.slice(2)) {
    const mobile = name.includes("m"),
      bus = name.includes("bus"),
      walk = name.includes("w");
    const width = mobile ? 393 : 1152;
    const p = await browser.newPage({
      viewport: { width, height: mobile ? 800 : 648 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(190000);
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    p.on("console", (m) => {
      if (m.type() === "error") {
        console.log(m.text());
        errors.push(m.text());
      }
    });
    const shot = async (id) => {
      await p.waitForTimeout(650);
      await p.screenshot({
        path:
          "/tmp/" + (process.env.TAG || "map") + "-" + name + "-" + id + ".png",
      });
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    };
    const press = async (id) => {
      const button = p.locator("#" + id);
      if (mobile) await button.tap();
      else await button.click();
    };
    await p.goto(
      (process.env.BASE || "http://localhost:4173") +
        (bus ? "/#commute" : "/#trip"),
    );
    if (!bus) await p.locator('[data-walk="' + parseInt(name) + '"]').click();
    await p.locator("#fitRoute").waitFor();
    await p.evaluate(
      ({ bus, walk, q }) => {
        const observer = new MutationObserver(() => {
          if (
            !document.querySelector("#tour:not(.warming)") ||
            play.textContent !== "一時停止"
          )
            return;
          observer.disconnect();
          play.click();
          if (bus) board.click();
          else {
            seek.value = q;
            seek.dispatchEvent(new Event("input"));
          }
        });
        observer.observe(document.body, {
          subtree: true,
          attributes: true,
          childList: true,
        });
        document
          .getElementById(bus ? "busRide" : walk ? "walkRide" : "drive")
          .click();
      },
      { bus, walk, q: name.startsWith("2") ? "3500" : "1850" },
    );
    await p.waitForFunction(() => play.textContent === "再生");
    await p.waitForSelector(
      '#tour[data-mode="' + (bus ? "bus" : walk ? "walk" : "car") + '"]',
    );
    await shot("hud");
    console.log(name, "HUD", await p.innerText("#tripCompass"));
    const before = await p.inputValue("#seek");
    await press("mini");
    await p.locator("#tripMap[open]").waitFor();
    await shot("here");
    const signature = () =>
      p.evaluate(() => document.getElementById("tripAtlas").toDataURL());
    const here = await signature();
    await press("mapEntire");
    await shot("all");
    assert.ok(here !== (await signature()));
    assert.equal(await p.inputValue("#seek"), before);
    assert.equal(await p.isVisible("#busKey"), bus);
    await press("mapPlus");
    const box = await p.locator("#tripAtlas").boundingBox();
    await p.mouse.move(box.x + 80, box.y + 110);
    await p.mouse.down();
    await p.mouse.move(box.x + 150, box.y + 145, { steps: 3 });
    await p.mouse.up();
    assert.equal(await p.getAttribute("#mapHere", "aria-pressed"), "false");
    if (mobile) {
      const session = await p.context().newCDPSession(p);
      const send = (type, xs) =>
        session.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: xs.map((x, i) => ({
            x: box.x + x,
            y: box.y + 160,
            id: i,
          })),
        });
      const prev = await signature();
      await send("touchStart", [130, 190]);
      await send("touchMove", [85, 235]);
      await send("touchEnd", []);
      await p.waitForTimeout(300);
      assert.ok(prev !== (await signature()));
    }
    await press("mapHere");
    await p.waitForTimeout(500);
    assert.equal(await p.getAttribute("#mapHere", "aria-pressed"), "true");
    if (mobile) await press("mapReturn");
    else await p.keyboard.press("Escape");
    await p.locator("#tripMap").waitFor({ state: "hidden" });
    assert.equal(await p.innerText("#play"), "再生");
    assert.equal(await p.inputValue("#seek"), before);
    if (process.env.QUICK === "1") {
      assert.deepEqual(errors, []);
      await p.close();
      console.log(name, "OK paused");
      continue;
    }
    await press("play");
    await p.waitForFunction((v) => Number(seek.value) > Number(v), before);
    await press("mini");
    await p.waitForFunction(() => play.textContent === "再生");
    const paused = await p.inputValue("#seek");
    await p.waitForTimeout(600);
    assert.equal(await p.inputValue("#seek"), paused);
    await press("closeTripMap");
    await p.waitForFunction((v) => Number(seek.value) > Number(v), paused);
    await press("endTour");
    await p.locator("#tour").waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
    console.log(name, "OK");
    await p.close();
  }
} finally {
  await browser.close();
}
