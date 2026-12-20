import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const mobile = !!process.env.MOBILE;
  const p = await b.newPage({
    viewport: mobile
      ? { width: 393, height: 852 }
      : { width: 1100, height: 675 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: "reduce",
  });
  const errors = [];
  p.setDefaultTimeout(180000);
  p.on("console", (m) => {
    if (["error", "warning"].includes(m.type()))
      console.log(m.type(), m.text().slice(0, 1000));
    if (m.type() === "error") errors.push(m.text());
  });
  p.on("pageerror", (e) => {
    errors.push(e);
    console.log(e);
  });
  p.on("response", (r) => {
    if (!r.ok()) console.log(r.url(), r.status());
  });
  const base = process.env.BASE || "http://localhost:4173";
  if (mobile) {
    await p.goto(base);
    await p.locator("#travelEntry").click();
    await p.locator("[data-pilot]").click();
  } else await p.goto(base + "/#kokusai");
  await p.waitForSelector("canvas[data-plateau-features]");
  const act = async (id, value) =>
    p.evaluate(
      ([id, val]) => {
        const e = document.getElementById(id);
        if (val === undefined) e.click();
        else {
          e.value = val;
          e.dispatchEvent(new Event(id === "weather" ? "change" : "input"));
        }
      },
      [id, value],
    );
  const shot = async (n) => {
    const hidden = n === "off";
    await p.waitForFunction(
      ([hidden, noPhoto]) => {
        const d = document.querySelector(
          "canvas[data-plateau-features]",
        ).dataset;
        return (
          +d.photoWalls > 0 === !(hidden || noPhoto) &&
          +d.plateauTriangles > 0 === !hidden &&
          +d.pedestrians > 0
        );
      },
      [hidden, n === "plain"],
    );
    await p.waitForTimeout(800);
    await p.screenshot({
      path: "/tmp/" + (mobile ? "m" : "d") + "-k" + n + ".png",
    });
    console.log(
      n,
      await p.evaluate(() => [
        seek.value,
        ...[
          "plateauTriangles",
          "photoWalls",
          "totalPhotoWalls",
          "pedestrians",
          "marketItems",
        ].map(
          (k) =>
            document.querySelector("canvas[data-plateau-features]").dataset[k],
        ),
      ]),
    );
  };
  assert.equal(
    await p.getAttribute(
      "canvas[data-plateau-features]",
      "data-plateau-features",
    ),
    "622",
  );
  await p.waitForFunction(() => +document.querySelector("#seek").value > 0);
  await act("play");
  await act("seek", 0);
  await act("panorama");
  await shot(0);
  assert.ok(
    await p.evaluate(
      () =>
        Number(
          document.querySelector("canvas[data-plateau-features]").dataset
            .plateauTriangles,
        ) > 0,
    ),
  );
  await act("seek", 3620);
  await shot(1);
  const pilot = p.locator("canvas[data-plateau-features]");
  assert.ok(Number(await pilot.getAttribute("data-market-items")) > 0);

  if (!mobile) {
    const drawn = () =>
      p.getAttribute("canvas[data-plateau-features]", "data-plateau-triangles");
    const count = await drawn();
    await p.evaluate(
      () =>
        (document.querySelector(
          "canvas[data-plateau-features]",
        ).dataset.hideWallPhoto = "true"),
    );
    await act("seek", 3620);
    await shot("plain");
    assert.equal(await drawn(), count, "同一形状で壁面の写真だけを切替");
    await p.evaluate(
      () =>
        delete document.querySelector("canvas[data-plateau-features]").dataset
          .hideWallPhoto,
    );
    await p.evaluate(
      () =>
        (document.querySelector(
          "canvas[data-plateau-features]",
        ).dataset.hidePlateau = "true"),
    );
    await act("seek", 3620);
    await shot("off");
    assert.equal(
      await p.getAttribute(
        "canvas[data-plateau-features]",
        "data-plateau-triangles",
      ),
      "0",
    );
    assert.equal(
      await p.getAttribute("canvas[data-plateau-features]", "data-photo-walls"),
      "0",
    );
    await p.evaluate(
      () =>
        delete document.querySelector("canvas[data-plateau-features]").dataset
          .hidePlateau,
    );
  }
  await act("seek", 3810);
  await act("panorama");
  const tour = p.locator("#tour");
  await p.waitForFunction(
    () => document.querySelector("#tour").dataset.streetTime === "22.860",
  );
  const time = await tour.getAttribute("data-street-time");
  await p.locator("#switchMode").click();
  await p.waitForSelector('#tour[data-mode=walk][data-offset="6.88"]');
  assert.equal(await p.inputValue("#seek"), "3810");
  assert.equal(await p.inputValue("#pace"), "4.8");
  assert.equal(await tour.getAttribute("data-street-time"), time);
  await shot("walk");
  await p.locator("#switchMode").click();
  await p.waitForSelector('#tour[data-mode=car][data-offset="1.78"]');
  assert.equal(await p.inputValue("#seek"), "3810");
  assert.equal(await p.inputValue("#pace"), "30");
  await act("panorama");
  await act("seek", 7540);
  await shot(2);
  await act("panorama");
  await shot("hud");
  await act("view");
  await shot("air");
  await act("view");
  await act("weather", "sunset");
  await act("panorama");
  await shot("dusk");
  if (mobile) {
    await act("weather", "night");
    await shot("night");
    await act("weather", "rain");
    await shot("rain");
  }
  await act("panorama");
  await p.locator("#endTour").click();
  await p.waitForSelector("#tour", { state: "hidden" });
  assert.equal(errors.length, 0);
} finally {
  await b.close();
}
