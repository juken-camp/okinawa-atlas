import { chromium, webkit } from "playwright";
import schools from "./schools.json" with { type: "json" };
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const apple = process.env.WEBKIT === "1";
const b = apple
  ? await webkit.launch()
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: ["--enable-unsafe-swiftshader"],
    });
const dir = process.env.SHOTS || "shots";
mkdirSync(dir, { recursive: true });
try {
  for (const width of apple ? [393] : [393, 1440]) {
    const mobile = width === 393;
    const p = await b.newPage({
      viewport: { width, height: mobile ? 648 : 900 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: "reduce",
      geolocation: { latitude: 26.302, longitude: 127.76 },
      permissions: mobile ? ["geolocation"] : [],
    });
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    p.on("request", (r) => {
      if (/google\.com\/maps|cyberjapandata|leaflet/.test(r.url()))
        errors.push(r.url());
    });
    p.setDefaultTimeout(100000);
    const hit = async (s) =>
      mobile ? p.locator(s).first().tap() : p.locator(s).first().click();
    const ready = async () =>
      p.waitForSelector(
        "#world canvas[data-moving=false][data-map-ready=true]",
      );
    const shot = async (n) => {
      await ready();
      await p.screenshot({
        path: dir + "/" + (apple ? "webkit-" : "") + width + "-" + n + ".png",
      });
      console.log(width, n, await p.innerText("#scale"));
    };
    await p.goto(process.env.BASE || "http://localhost:4173");
    await hit("#begin");
    await ready();
    const canvas = await p.locator("#world canvas").elementHandle();
    await hit("#search");
    await p.fill("#find", "すき家");
    const shop = p.locator(".result").filter({ hasText: "26.3024" }).first();
    await shop.waitFor();
    if (mobile) await shop.tap();
    else await shop.click();
    await p.waitForSelector("#targetPin span");
    await shot("sukiya");
    assert.equal(await p.innerText("#targetPin span"), "すき家");
    assert.equal(await p.innerText("#locality"), "北谷町");
    assert.ok((await p.locator("#lines .poi").count()) >= 4);
    console.log(
      "labels",
      await p.locator("#lines .poi").count(),
      await p.innerText("#locality"),
    );
    await p.selectOption(
      "#origin",
      String(schools.findIndex((s) => s.name === "北谷")),
    );
    const routed = async () => {
      await p
        .waitForSelector("#fitRoute", { state: "visible", timeout: 20000 })
        .catch(async (e) => {
          console.log(await p.innerText("#placeCard"));
          throw e;
        });
      console.log(await p.innerText("#range"));
      assert.match(await p.innerText("#range"), /徒歩 約/);
      await p.waitForSelector("#footpath", { state: "attached" });
    };
    await routed();
    await hit("#fitRoute");
    await shot("route");
    await hit("#returnPoint");
    await ready();
    await hit("#stops");
    await hit("#stopList button");
    await routed();
    if (mobile) {
      await p.selectOption("#origin", "gps");
      await routed();
    }
    await hit("#plus");
    await hit("#plus");
    await hit("#plus");
    await shot("max");
    assert.ok(
      await canvas.evaluate(
        (c) => c === document.querySelector("#world canvas") && c.isConnected,
      ),
    );
    assert.equal(await p.locator("#street,.leaflet-container").count(), 0);
    await hit("#clearPoint");
    await p.waitForSelector("nav");
    await hit("#search");
    await p.fill("#find", "開邦高校");
    await hit(".row");
    await p.waitForSelector("dialog .near");
    await hit("[data-near]");
    await shot("near");
    assert.equal(await p.inputValue("#origin"), "0");
    if (mobile) {
      await hit("#clearPoint");
      await hit("#locate");
      await p.waitForSelector("#targetPin.gps span");
      await shot("gps");
    }
    assert.deepEqual(errors, []);
    await p.close();
    console.log("PASS", width);
  }
} finally {
  await b.close();
}
