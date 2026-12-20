import { chromium } from "playwright";
import assert from "node:assert/strict";
// Ordinary route planner and school commute. Never enable external tiles by default.
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const errors = [];
  const mobile = process.env.MOBILE === "1";
  const comparison = process.env.REVIEW === "1";
  const width = mobile ? 393 : comparison ? 1152 : 800;
  const p = await browser.newPage({
    viewport: { width, height: mobile ? 800 : comparison ? 648 : 480 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(240000);
  const tiles = [];
  p.on("request", (r) => {
    if (r.url().includes("/experimental_bvmap/")) tiles.push(r.url());
  });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" || m.text().includes("GL_INVALID")) {
      console.log(m.text().slice(0, 250));
      errors.push(m.text());
    }
  });
  async function surfaces(png, name, value) {
    // Same sky, lens, route fraction and HUD state. Sample only sunlit asphalt
    // at this junction and the foreground beach on the separate walking path.
    if (
      !comparison ||
      mobile ||
      value !== "1850" ||
      !["3", "1w"].includes(name)
    )
      return;
    const [side, main, sand] = await p.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const c = document.createElement("canvas");
      c.width = image.width;
      c.height = image.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(image, 0, 0);
      function sample(x, y, w, h) {
        const pixels = ctx.getImageData(x, y, w, h).data;
        let l = 0,
          sq = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const v =
            (0.2126 * pixels[i] +
              0.7152 * pixels[i + 1] +
              0.0722 * pixels[i + 2]) /
            255;
          l += v;
          sq += v * v;
        }
        const mean = l / (w * h);
        return { mean, sd: Math.sqrt(Math.max(0, sq / (w * h) - mean * mean)) };
      }
      return [
        sample(40, 370, 82, 34),
        sample(420, 370, 82, 34),
        sample(80, 505, 180, 90),
      ];
    }, png.toString("base64"));
    if (name === "3") {
      console.log({ side, main });
      assert.ok(main.mean > 0.25 && main.mean < 0.71, "asphalt exposure");
      assert.ok(Math.abs(side.mean - main.mean) < 0.06, "unlit side road");
    } else {
      console.log({ sand });
      assert.ok(sand.sd > 0.012, "missing ground texture");
      // A tiled plaza has contrast too. Check that the mapped beach is still pale.
      assert.ok(
        sand.mean > 0.72 && sand.mean < 0.89,
        "beach replaced by pavement",
      );
    }
  }
  const press = (id) => p.locator("#" + id).evaluate((b) => b.click());
  const mode = (m) =>
    p.waitForSelector('#tour:not(.warming)[data-mode="' + m + '"]');
  const base = process.env.BASE || "http://localhost:4173";
  for (const name of process.argv.slice(2)) {
    const bus = name === "bus",
      walk = name.includes("w");
    await p.goto(base + "/#" + (bus ? "commute" : "trip"));
    if (!bus) await p.locator('[data-walk="' + parseInt(name) + '"]').click();
    await p.locator("#fitRoute").waitFor();
    await press(bus ? "busRide" : walk ? "walkRide" : "drive");
    await mode(walk || bus ? "walk" : "car");
    await p.evaluate(() => {
      const b = document.getElementById("play");
      if (b.textContent === "一時停止") b.click();
    });
    if (bus) {
      await press("board");
      await mode("bus");
    }
    assert.equal(
      await p.getAttribute("#extraBuildings", "aria-pressed"),
      "false",
    );
    if (!bus) await press("panorama");
    for (const value of bus
      ? ["bus"]
      : (process.env.SEEK || "1850,4500").split(",")) {
      if (!bus)
        await p.locator("#seek").evaluate((s, v) => {
          s.value = v;
          s.dispatchEvent(new Event("input"));
        }, value);
      await p.waitForTimeout(2000);
      const png = await p.screenshot({
        path: "/tmp/okinawa-" + name + "-" + value + ".png",
      });
      await surfaces(png, name, value);
      const data = await p
        .locator("#world canvas")
        .evaluate((el) => el.dataset);
      console.log(
        name,
        value,
        data.streetPeople,
        data.streetHomes,
        data.streetShops,
        data.streetObjects,
        data.gsiLocal,
        data.parking,
      );
      assert.equal(data.infill, "0");
      if (name === "5" && value === "6720") {
        assert.ok(Number(data.gsiLocal) > 100, "bundled GSI meshes");
        assert.ok(Number(data.streetHomes) > 0, "streetside details");
      }
      assert.ok(Number(data.streetPeople) >= 0);
      assert.equal(data.mapErrors, "0");
      if (name === "3" && value === "1850")
        assert.ok(Number(data.streetHomes) > 0);
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
    if (bus) {
      await press("alight");
      await mode("walk");
    }
    await press("endTour");
    await p.locator("#tour").waitFor({ state: "hidden" });
    await p.goto("about:blank");
  }
  assert.deepEqual(tiles, []);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
