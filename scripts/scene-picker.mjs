// Browser test for picking a place on the rendered local map.
// Read the actual painted line so this covers DPR, canvas scaling and the
// iframe offset as well as the projection math. No test hooks in the app.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { webkit, chromium } from "playwright";
const env = process.env,
  dir = env.SHOTS || "shots/picker";
const base = env.BASE || "http://127.0.0.1:4173/";
const chrome = env.ENGINE === "chromium";
const b = await (chrome ? chromium : webkit).launch(
  chrome
    ? {
        executablePath: env.CHROME || "/usr/bin/chromium",
        args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
      }
    : { executablePath: webkit.executablePath() },
);
mkdirSync(dir, { recursive: true });
try {
  for (const course of process.argv.slice(2).length
    ? process.argv.slice(2)
    : ["0c"]) {
    const width = +(env.WIDTH || 393),
      height = +(env.HEIGHT || 852);
    const p = await b.newPage({
      viewport: { width, height },
      isMobile: width < 940,
      hasTouch: width < 940,
      locale: "ja-JP",
      reducedMotion: "reduce",
      deviceScaleFactor: +env.DPR || 1,
    });
    p.setDefaultTimeout(chrome ? 200000 : 95000);
    const errors = [];
    p.on("pageerror", (e) => {
      console.log(e.stack);
      errors.push(e.message);
    });
    await p.route("**/*", (r) =>
      new URL(r.request().url()).origin === new URL(base).origin
        ? r.continue()
        : r.abort(),
    );
    const shot = (name) =>
      p.screenshot({
        path: dir + "/" + course + "-" + name + ".jpg",
        quality: 94,
      });
    await p.goto(base + "#drive");
    const ride = (name) => p.locator("[data-ride=" + name + "]");
    const custom = JSON.parse(env.TRIPS || "{}")[course[0]];
    if (custom) {
      await ride("custom").click();
      for (const [index, value] of custom.entries()) {
        await ride("point").nth(index).click();
        await p.fill("#rideSearch", value);
        await p
          .locator("#rideMatches button")
          .filter({ hasText: "座標" })
          .first()
          .click();
      }
    } else if (course[0] !== "0") await ride("example").nth(+course[0]).click();
    if (course[1] === "w") await ride("walk").click();
    await ride("start").click();
    await p.waitForSelector("#rideScreen.arrived,#rideMessage:not(:empty)");
    assert.equal(await p.locator("#rideMessage").textContent(), "");
    const f = await (
      await p.locator("#rideFrame").elementHandle()
    ).contentFrame();
    const get = (id) => f.locator("#" + id);
    const click = (id) => get(id).click();
    const playState = (text) =>
      f.waitForFunction(
        (v) => document.querySelector("#play").textContent === v,
        text,
      );
    const open = async () => {
      await click("mini");
      await f.waitForSelector("#tripMap[open]");
      await click("mapEntire");
      await f.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
      );
    };
    const picked = () => f.locator("#tripMap.picked").count();
    const check = async () => {
      const problems = await f.evaluate(() => {
        const sheet = document.querySelector("#tripMap");
        const bad = [...sheet.querySelectorAll("input,button,canvas")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.x < 0 ||
              r.y < 0 ||
              r.right > innerWidth + 0.5 ||
              r.bottom > innerHeight + 0.5 ||
              r.height < 27 ||
              (el.tagName === "BUTTON" &&
                el.scrollWidth > el.clientWidth + 1) ||
              !el.contains(
                document.elementFromPoint(
                  r.x + r.width / 2,
                  r.y + r.height / 2,
                ),
              )
            );
          })
          .map((el) => el.id);
        if (
          sheet.clientHeight + 1 < sheet.scrollHeight ||
          sheet.clientWidth + 1 < sheet.scrollWidth
        )
          bad.push("sheet");
        return bad;
      });
      assert.deepEqual(problems, []);
    };
    await f.evaluate(() => {
      const e = document.getElementById("play");
      if (e.textContent === "一時停止") e.click();
      const seek = document.getElementById("seek");
      seek.value = "0";
      seek.dispatchEvent(new Event("input"));
    });
    await playState("再生");
    const factor = await get("speed").inputValue();
    console.log(course, "start", factor, await get("clock").innerText());
    if (env.RATE) assert.equal(factor, env.RATE);
    if (course[0] === "0") assert.equal(factor, "1");
    if (course[0] === "1") assert.equal(factor, "5");
    await open();
    await shot("map");
    await check();
    const canvas = get("tripAtlas");
    const tapLine = async () => {
      const box = await canvas.boundingBox();
      const target = await canvas.evaluate((c) => {
        const g = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        const samples = [];
        for (let i = 0; i < g.length; i += 4) {
          if (g[i] !== 18 || g[i + 1] !== 101 || g[i + 2] !== 234) continue;
          const x = (((i / 4) % c.width) + 0.5) / c.width,
            y = (Math.floor(i / 4 / c.width) + 0.5) / c.height;
          if (x > 0.08 && x < 0.8 && y > 0.08 && y < 0.86) samples.push([x, y]);
        }
        return samples[Math.floor(samples.length * 0.52)];
      });
      assert.ok(target, "no route at this station");
      const x = box.x + target[0] * box.width,
        y = box.y + target[1] * box.height;
      if (width < 940) await p.touchscreen.tap(x, y);
      else await p.mouse.click(x, y);
      await f.waitForSelector("#tripMap.picked");
      await f.waitForFunction(() => {
        const canvas = document.getElementById("tripAtlas");
        const pix = canvas
          .getContext("2d")
          .getImageData(0, 0, canvas.width, canvas.height).data;
        let marker = 0;
        for (let i = 0; i < pix.length; i += 4)
          if (pix[i] === 0 && pix[i + 1] === 104 && pix[i + 2] === 98) marker++;
        return marker > 70;
      });
    };
    await tapLine();
    assert.equal(await get("seek").inputValue(), "0");
    assert.equal(await get("mapReturn").innerText(), "ここを見る");
    console.log("preview", await get("pickSummary").innerText());
    await shot("preview");
    await check();
    const selected = await get("mapProgress").inputValue();
    await click("mapPlus");
    assert.equal(await get("mapProgress").inputValue(), selected);
    await get("tripAtlas").press("ArrowRight");
    await click("mapEntire");
    if (width >= 940) await get("tripAtlas").press("Escape");
    else await click("closeTripMap");
    await f.waitForSelector("#tripMap[open]", { state: "hidden" });
    assert.equal(await get("seek").inputValue(), "0");
    await playState("再生");
    await open();
    assert.equal(await picked(), 0);
    const bb = await canvas.boundingBox();
    await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await p.mouse.down();
    await p.mouse.move(bb.x + bb.width / 2 + 41, bb.y + bb.height / 2);
    await p.mouse.up();
    assert.equal(await picked(), 0);
    await click("mapEntire");
    await get("mapProgress").fill("5000");
    await get("mapProgress").press("ArrowRight");
    const goal = await get("mapProgress").inputValue();
    assert.ok(+goal > 5000);
    await click("mapHere");
    assert.equal(await picked(), 0);
    await click("mapEntire");
    await tapLine();
    // This part of Kokusai Dori follows the boundary. The road centre
    // falls in Matsuo, while the observer in the car is in Kumoji.
    if (course === "0c") await get("mapProgress").fill("5024");
    const proposed = await get("pickTitle").textContent();
    if (course === "0c") assert.match(proposed, /久茂地三丁目/);
    const next = await get("mapProgress").inputValue();
    assert.ok(+next > 0 && +next < 10000);
    await click("mapReturn");
    await f.waitForFunction(
      (n) => document.querySelector("#seek").value === n,
      next,
    );
    await playState("再生");
    await shot("jump");
    console.log("arrived", next, await get("guideAddress").textContent());
    assert.equal(await get("guideAddress").textContent(), proposed);
    await open();
    await get("mapProgress").fill("10000");
    await get("mapProgress").press("Enter");
    await playState("再び");
    await get("speed").selectOption("0");
    await click("play");
    await f.waitForFunction(
      () => Number(document.getElementById("seek").value) > 0,
    );
    await open();
    await get("mapProgress").fill("2500");
    assert.equal(await get("mapReturn").innerText(), "ここから再生");
    await shot("from");
    await check();
    await click("mapReturn");
    await playState("一時停止");
    await f.waitForFunction(
      () => Number(document.getElementById("seek").value) > 2500,
    );
    assert.ok(+(await get("seek").inputValue()) < 5000);
    await click("play");
    await playState("再生");
    if (env.CHANGE) {
      await click("switchMode");
      await f.waitForFunction(
        () => document.getElementById("tour").dataset.mode === "walk",
      );
      assert.equal(await get("speed").inputValue(), "0");
      await playState("再生");
      await shot("walk");
    }
    assert.deepEqual(errors, []);
    console.log("PASS", course, chrome ? "chromium" : "webkit", width, height);
    await p.close();
  }
} finally {
  await b.close();
}
