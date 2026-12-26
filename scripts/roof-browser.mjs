import { chromium } from "playwright";
import assert from "node:assert/strict";
// Run against a preview, e.g. TAG=before node scripts/roof-browser.mjs 4 2:3000 3m
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const arg of process.argv.slice(2)) {
    const [num, q = "1850"] = arg.split(":"),
      mobile = num.includes("m"),
      errors = [];
    const width = mobile ? 393 : 1152;
    const p = await browser.newPage({
      viewport: { width, height: mobile ? 800 : 648 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(300000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") {
        console.log(m.text().slice(0, 400));
        errors.push(m.text().slice(0, 400));
      }
    });
    await p.addInitScript(() => {
      // Count WebGL submissions (including shadow passes) between animation frames.
      let calls = 0,
        triangles = 0;
      const gl = WebGL2RenderingContext.prototype;
      for (const name of [
        "drawArrays",
        "drawElements",
        "drawArraysInstanced",
        "drawElementsInstanced",
      ]) {
        const original = gl[name];
        gl[name] = function (...args) {
          if (this.canvas.closest("#world")) {
            calls++;
            if (args[0] === this.TRIANGLES)
              triangles +=
                (args[name.startsWith("drawArrays") ? 2 : 1] *
                  (name.endsWith("Instanced") ? args.at(-1) : 1)) /
                3;
          }
          return original.apply(this, args);
        };
      }
      function frame() {
        if (calls > 0) window.stats = { calls, triangles };
        calls = triangles = 0;
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
    if (process.env.NO_PLOTS === "1") {
      await p.route("**/plots/*.bin", (route) =>
        route.fulfill({ status: 204 }),
      );
    }
    if (process.env.NO_COVER === "1") {
      await p.route("**/land/*.bin", (route) => route.fulfill({ status: 204 }));
    }
    const stripped =
      process.env.NO_PLATEAU === "1"
        ? await (await import("./plateau-control.mjs")).control(p)
        : null;
    await p.goto((process.env.BASE || "http://localhost:4173") + "/#trip");
    await p.locator('[data-walk="' + parseInt(num) + '"]').click();
    await p.locator("#fitRoute").waitFor();
    await p.evaluate((q) => {
      const observer = new MutationObserver(() => {
        if (
          !document.querySelector("#tour:not(.warming)") ||
          play.textContent !== "一時停止"
        )
          return;
        observer.disconnect();
        play.click();
        panorama.click();
        seek.value = q;
        seek.dispatchEvent(new Event("input"));
      });
      observer.observe(document.body, {
        subtree: true,
        attributes: true,
        childList: true,
      });
      drive.click();
    }, q);
    await p.waitForFunction(() => play.textContent === "再生");
    for (const mode of ["street", "sky"]) {
      if (mode === "sky") {
        await p.evaluate(() => view.click());
        await p.waitForFunction(
          () => document.querySelector("#tour").dataset.lift === "1.000",
        );
      }
      await p.waitForTimeout(1500);
      await p.screenshot({
        path:
          "/tmp/" +
          (process.env.TAG || "roof") +
          "-" +
          num +
          "-" +
          q +
          "-" +
          mode +
          ".png",
        timeout: 300000,
      });
      const data = await p.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        stats: window.stats,
        heading: tripCompass.textContent,
        details: document.querySelector("#world canvas").dataset,
      }));
      console.log(
        num,
        q,
        mode,
        data.heading,
        data.stats,
        data.details.rooftops,
        data.details.streetPhoto,
        data.details.mapErrors,
        data.details.roadAreas,
        data.details.parked,
        data.details.servicePoles,
        {
          cover: data.details.worldCover,
          trees: data.details.canopy,
          grass: data.details.sprigs,
          plots: data.details.plots,
          walls: data.details.plotWalls,
          fences: data.details.plotFences,
          shore: data.details.shore,
          tags: data.details.roadTags,
          roadWidth: data.details.roadMetres,
          spans: data.details.bridgeSpans,
          flowers: data.details.flowers,
          lighting: data.details.lighting,
          oncoming: data.details.oncoming,
        },
        stripped && [...stripped],
      );
      if (process.env.NO_COVER === "1")
        assert.equal(data.details.worldCover, "0");
      if (process.env.CHECK_COVER === "1") {
        assert.ok(
          Number(data.details.worldCover) > 0,
          "WorldCover tile loaded",
        );
        assert.ok(
          Number(data.details.canopy) >= 0 && Number(data.details.sprigs) >= 0,
          "foliage statistics",
        );
      }
      if (process.env.NO_PLOTS === "1") {
        assert.equal(data.details.plots, "0");
        assert.equal(data.details.plotWalls, "0");
      }
      if (process.env.CHECK_PLOTS === "1")
        assert.ok(Number(data.details.plots) > 0, "local land-use polygons");
      if (process.env.CHECK_WALLS === "1")
        assert.ok(Number(data.details.plotWalls) > 0, "mapped barriers");
      assert.equal(data.width, width);
      assert.equal(data.details.mapErrors, "0");
      assert.ok(data.stats.triangles > 0);
      if (process.env.CHECK_BRIDGE === "1") {
        assert.ok(
          Number(data.details.roadTags) & 1 &&
            Number(data.details.bridgeSpans) > 0,
          "bridge at camera",
        );
      }
      if (process.env.CHECK_ROOFS === "1") {
        const count = Number(data.details.rooftops);
        assert.ok(count > 0 && count <= (mobile ? 16 : 30));
        assert.ok(
          Number(data.details.streetPhoto) > 0 &&
            Number(data.details.streetPhoto) <= 9,
        );
      }
      if (stripped) assert.ok(stripped.size > 0);
      if (process.env.CHECK_ROADS === "1")
        assert.ok(Number(data.details.roadAreas) > 0);
      assert.deepEqual(errors, []);
      if (process.env.RAIN === "1" && mode === "street") {
        await p.evaluate(() => {
          weather.value = "rain";
          weather.dispatchEvent(new Event("change"));
        });
        await p.waitForTimeout(1200);
        await p.screenshot({
          path: "/tmp/" + process.env.TAG + "-" + num + "-" + q + "-rain.png",
          timeout: 300000,
        });
        assert.deepEqual(errors, []);
        await p.evaluate(() => {
          weather.value = "sun";
          weather.dispatchEvent(new Event("change"));
        });
      }
      if (process.env.GROUND === "1") break;
    }
    await p.evaluate(() => endTour.click());
    await p.close();
  }
} finally {
  await browser.close();
}
