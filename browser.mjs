import { chromium } from "playwright";
import assert from "node:assert/strict";
import schools from "./schools.json" with { type: "json" };
import { mkdirSync } from "node:fs";
const dir = process.env.SHOTS || "shots";
mkdirSync(dir, { recursive: true });
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ]) {
    const mobile = width < 500,
      errors = [];
    const p = await b.newPage({
      viewport: { width, height },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: "reduce",
    });
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(90000);
    await p.goto(process.env.BASE || "http://localhost:4173");
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({
      path: dir + "/" + width + "-landing.png",
      fullPage: true,
    });
    await p.click("#begin");
    const canvas = p.locator("canvas");
    await p.waitForSelector("canvas[data-moving=false]");
    await p.waitForSelector("#gesture", { state: "detached" });
    const snapshot = async (name) => {
      await p.waitForSelector("canvas[data-map-ready=true][data-moving=false]");
      assert.equal(await canvas.getAttribute("data-map-errors"), "0");
      await p.screenshot({ path: dir + "/" + width + name + ".png" });
    };
    await snapshot("");
    assert.equal(await p.locator("article").count(), schools.length);
    assert.equal(await p.locator("section").count(), 164);
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    const act = async (selector) => {
      const loc = p.locator(selector).first();
      if (mobile) await loc.tap();
      else await loc.click();
      await p.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(true)),
            ),
          ),
      );
    };
    const visible = async () =>
      (await canvas.getAttribute("data-visible"))
        .split(",")
        .filter(Boolean)
        .map(Number);
    const seen = new Set(await visible());
    console.log(width, "main", seen.size);
    assert.equal(await p.locator("#mode").count(), 0);
    for (const region of [6, 7]) {
      await act("nav [data-region='" + region + "']");
      await snapshot("-region-" + region);
      assert.ok(
        (await visible()).includes(
          schools.findIndex((s) => s.name === (region === 6 ? "名護" : "糸満")),
        ),
      );
    }
    await act("nav [data-region='4']");
    assert.ok((await visible()).includes(2));
    await snapshot("-naha-campus");
    assert.ok(Number(await canvas.getAttribute("data-campuses")) > 0);
    await act("#display button:last-child");
    await snapshot("-graph");
    assert.equal(await canvas.getAttribute("data-chart"), "true");
    assert.equal(await canvas.getAttribute("data-campuses"), "0");
    await act("#display button:first-child");
    await act("nav [data-region='5']");
    for (let n = 0; n < 5; n++) {
      await canvas.press("ArrowUp");
      await p.waitForFunction(
        () => document.querySelector("canvas").dataset.moving === "false",
      );
    }
    await snapshot("-overhead");
    assert.equal(await canvas.getAttribute("data-tilt"), "0");
    assert.equal(await canvas.getAttribute("data-buildings"), "false");
    await act("#reset");
    await snapshot("-chubu-3d");
    assert.ok((await visible()).includes(16));
    await act("#plus");
    await act("#plus");
    await snapshot("-chubu-streets");
    assert.equal(await canvas.getAttribute("data-buildings"), "true");
    assert.ok((await p.locator(".poi").count()) >= 3);
    const tag = p.locator(".tag:visible").first();
    const caption = await tag.innerText();
    const [x, y] = (await tag.getAttribute("data-anchor"))
      .split(",")
      .map(Number);
    if (mobile) await p.touchscreen.tap(x, y);
    else await p.mouse.click(x, y);
    await p.waitForSelector("dialog article", { timeout: 10000 });
    assert.ok(caption.includes(await p.innerText("dialog article h2")));
    await snapshot("-campus-detail");
    await act("#close");
    await act("nav button:first-child");

    const orientation = () => p.locator("#north").getAttribute("style");
    const before = await orientation();
    if (mobile) {
      const c = await p.context().newCDPSession(p);
      const touch = (type, pts) =>
        c.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: pts.map(([x, y], id) => ({ x, y, id })),
        });
      await touch("touchStart", [[100, 440]]);
      await touch("touchMove", [[160, 460]]);
      await touch("touchEnd", []);
      await touch("touchStart", [
        [90, 440],
        [200, 440],
      ]);
      await touch("touchMove", [
        [60, 450],
        [240, 450],
      ]);
      await touch("touchEnd", []);
    } else {
      await p.mouse.move(710, 510);
      await p.mouse.down();
      await p.mouse.move(820, 520);
      await p.mouse.up();
      await p.mouse.wheel(0, -180);
      await p.mouse.down({ button: "right" });
      await p.mouse.move(800, 520);
      await p.mouse.up({ button: "right" });
    }
    await act("#plus");
    assert.notEqual(await orientation(), before);
    await act("#reset");
    for (let j = 2; j <= 5; j++) {
      await act("#metrics button:nth-child(" + j + ")");
      assert.match(
        await p.locator("#legend").innerText(),
        j < 4 ? /2026/ : /2027/,
      );
    }
    await act("#metrics button");
    for (let n = 2; n <= 4; n++) {
      await act("nav [data-region='" + (n - 1) + "']");
      for (const idx of await visible()) seen.add(idx);
      console.log(width, n, await visible());
      if (n === 3) await snapshot("-miyako");
    }
    assert.equal(seen.size, schools.length);
    await act(".tag:visible");
    assert.ok(await p.locator("dialog article").isVisible());
    await act("#close");
    await act("#search");
    await p.locator("input").fill("北部");
    assert.equal(await p.locator(".searchSchool").count(), 10);
    await p.locator("input").fill("学術探究");
    assert.equal(await p.locator(".row").count(), 1);
    await act(".row");
    assert.match(await p.locator("dialog").innerText(), /開邦高校/);
    assert.match(await p.locator("dialog .near").innerText(), /徒歩ルート/);
    await snapshot("-detail");
    const image = p.locator(".spot .schoolPhoto");
    await image.evaluate((node) => node.decode());
    assert.equal(await image.getAttribute("src"), "./schools/25.jpg");
    await act(".viewPhoto");
    assert.match(await p.innerText(".byline"), /CC BY-SA 4.0/);
    await act(".photoViewer button");
    assert.ok(await p.locator("dialog article").isVisible());
    await act("#close");
    await act("#list");
    await snapshot("-list");
    await act("#filters button:nth-child(3)");
    const columns = await p
      .locator("#rows strong")
      .evaluateAll((rows) =>
        rows.map((row) => row.getBoundingClientRect().left),
      );
    assert.equal(columns.length, 11);
    assert.equal(new Set(columns).size, 1);
    await act("#filters button:first-child");
    await act("#gallery");
    assert.equal(await p.locator(".gallery .row").count(), schools.length);
    await snapshot("-models");
    await p.fill("input", "灯台");
    assert.equal(await p.locator(".gallery .row").count(), 4);
    await p.fill("input", "");
    await act("#gallery");
    assert.equal(await p.locator(".row").count(), schools.length);
    await act("#close");
    await act(mobile ? "#credit" : "#help");
    assert.ok(await p.locator("dialog h2").isVisible());
    await act("#close");
    await p.click("#brand");
    await p.waitForSelector("#landing");
    await p.click("#list");
    await p.click(".row");
    await p.click("#star");
    await p.click("#close");
    await p.click("#saved");
    assert.equal(await p.locator(".row").count(), 1);
    await p.click("#close");
    await p.click("#brand");
    await p.click('[data-island="2"]');
    await p.waitForSelector("nav [data-region='2'][aria-pressed=true]");
    assert.deepEqual(errors, []);
    console.log("PASS", width);
    await p.close();
  }
} finally {
  await b.close();
}
