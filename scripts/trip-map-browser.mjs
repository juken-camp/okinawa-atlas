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
    const guideFiles = [];
    p.on("request", (request) => {
      const url = new URL(request.url());
      if (/guide-(towns|roads)\.bin$/.test(url.pathname))
        guideFiles.push(url.pathname);
      if (
        ["fetch", "xhr"].includes(request.resourceType()) &&
        url.origin !== new URL(p.url()).origin
      )
        errors.push("Unexpected fetch " + url.origin);
    });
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
    await p.waitForFunction(() =>
      document.querySelector("#guideAddress")?.textContent.includes(" "),
    );
    await shot("hud");
    const address = await p.innerText("#guideAddress");
    const note = await p.innerText("#guideNote");
    console.log(name, address, note);
    if (name === "2m") assert.match(address, /那覇市 久米一丁目.*久米大通り/);
    if (name === "4") assert.match(address, /石垣市.*県道208号/);
    assert.equal(guideFiles.length, 2);
    const card = await p.locator(".tripTop").boundingBox();
    const miniBox = await p.locator("#mini").boundingBox();
    assert.ok(
      miniBox.y >= card.y + card.height || miniBox.x + miniBox.width <= card.x,
    );
    if (process.env.GUIDE_ONLY) {
      assert.deepEqual(errors, []);
      await p.close();
      continue;
    }
    console.log(name, "HUD", await p.innerText("#tripCompass"));
    const before = await p.inputValue("#seek");
    await press("streetGuide");
    await p.locator("#tripMap[open]").waitFor();
    assert.equal(await p.innerText("#mapTitle"), address);
    assert.ok((await p.innerText("#mapContext")).includes(note));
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
    if (name === "2m") {
      await p.locator("#seek").evaluate((el) => {
        el.value = "8500";
        el.dispatchEvent(new Event("input"));
      });
      await p.waitForFunction(
        (address) =>
          document.querySelector("#guideAddress").textContent !== address,
        address,
      );
      await shot("changed");
      console.log("seek", await p.innerText("#streetGuide"));
      assert.equal(guideFiles.length, 2);
    }
    if (process.env.QUICK === "1") {
      assert.deepEqual(errors, []);
      await p.close();
      console.log(name, "OK paused");
      continue;
    }
    // Keep enough travel time to interact even on software WebGL.
    await p.selectOption("#speed", "1");
    if (name === "2m") {
      await p.locator("#seek").evaluate((el) => {
        el.value = "1000";
        el.dispatchEvent(new Event("input"));
      });
      await p.waitForFunction(
        () =>
          seek.value === "1000" && guideAddress.textContent.includes("那覇"),
      );
    }
    const from = await p.inputValue("#seek");
    await press("play");
    await p.waitForFunction((v) => Number(seek.value) > Number(v), from);
    console.log("playing", await p.inputValue("#seek"));
    await press("mini");
    await p.waitForFunction(() => play.textContent === "再生");
    const paused = await p.inputValue("#seek");
    await p.waitForTimeout(600);
    assert.equal(await p.inputValue("#seek"), paused);
    console.log("paused", paused);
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
