import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const wide = !!process.env.DESKTOP,
    key = wide ? "pc" : "mobile";
  const p = await b.newPage({
    viewport: wide ? { width: 1100, height: 710 } : { width: 393, height: 852 },
    hasTouch: !wide,
    isMobile: !wide,
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(120000);
  const errors = [];
  const loaded = new Set();
  p.on("response", (r) => {
    if (r.ok()) loaded.add(new URL(r.url()).pathname.split("/").pop());
  });
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  p.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") {
      console.log(m.type(), m.text().slice(0, 700));
      if (m.type() === "error") errors.push(m.text());
    }
  });
  const shots = async (n) => {
    await p.waitForTimeout(1300);
    await p.screenshot({ path: "/tmp/" + key + "-" + n + ".png" });
    console.log(n);
  };
  await p.goto((process.env.BASE || "http://localhost:4173") + "/#naha");
  await p.waitForSelector("#fitRoute");
  await p.waitForSelector("canvas[data-map-ready=true]");
  assert.equal(await p.getAttribute("#world canvas", "data-naha-dem"), "true");
  await shots("before");
  await p.click("#imagery");
  await p.waitForFunction(
    () =>
      Number(document.querySelector("#imagerySource").dataset.roofs) >= 6 &&
      Number(document.querySelector("#imagerySource").dataset.tiles) === 49,
  );
  await p.waitForTimeout(1500);
  console.log(
    "photos",
    await p.innerText("#imagerySource"),
    await p.getAttribute("#imagerySource", "data-tiles"),
  );
  await shots("aerial");
  assert.ok(Number(await p.getAttribute("#imagerySource", "data-tiles")) > 0);
  await p.click("#imagery");
  if (process.env.AERIAL_ONLY) {
    assert.deepEqual(errors, []);
    console.log("PASS");
  } else {
    await p.click("#drive");
    await p.waitForSelector("#tour[data-mode=car]");
    await p.evaluate(() => {
      const q = document.querySelector("#seek");
      if (document.querySelector("#play").textContent === "一時停止")
        document.querySelector("#play").click();
      q.value = "3270";
      q.dispatchEvent(new Event("input"));
    });
    await p.waitForTimeout(3500);
    for (const v of ["sun", "sunset", "night", "rain"]) {
      await p.selectOption("#weather", v);
      await shots(v);
    }
    await p.click("#endTour");
    await p.waitForSelector("#drive");
    assert.deepEqual(errors, []);
    for (const file of [
      "tree.glb",
      "lamp.glb",
      "sky.hdr",
      "power.json",
      "3500-1738.bin",
    ])
      assert.ok(loaded.has(file), file);
    console.log("PASS");
  }
} finally {
  await b.close();
}
