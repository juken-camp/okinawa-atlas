// Browser audio audit for a single public demonstration route.
// A tap on the application button creates the context. Audio is measured
// in memory and never recorded or exported by this test.
import { mkdirSync } from "node:fs";
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
const env = process.env,
  C = env.ENGINE !== "webkit",
  base = env.BASE || "http://127.0.0.1:4173/",
  dir = env.SHOTS || "shots/audio",
  w = +(env.WIDTH || 393),
  h = +(env.HEIGHT || 852);
mkdirSync(dir, { recursive: true });
const b = await (C ? chromium : webkit).launch(
  C
    ? {
        executablePath: env.CHROME || "/usr/bin/chromium",
        args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
      }
    : { executablePath: webkit.executablePath() },
);
try {
  const p = await b.newPage({
    viewport: { width: w, height: h },
    deviceScaleFactor: 1,
    isMobile: w <= 900,
    hasTouch: w <= 900,
    reducedMotion: "no-preference",
  });
  p.setDefaultTimeout(92000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (v) => {
    if (
      v.type() === "error" &&
      /WebGL|shader|texture|AudioContext/.test(v.text())
    )
      errors.push(v.text().slice(0, 450));
  });
  await p.route("**/*", (r) =>
    new URL(r.request().url()).origin === new URL(base).origin
      ? r.continue()
      : r.abort(),
  );
  await p.addInitScript(() => {
    if (!window.AudioContext) return;
    const node = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (...args) {
      if (
        this instanceof DynamicsCompressorNode &&
        args[0] === this.context.destination
      ) {
        const a = this.context.createAnalyser();
        a.fftSize = 2048;
        window.__output = a;
        node.call(this, a);
      }
      return node.apply(this, args);
    };
    window.readGraph = () => {
      const a = window.__output;
      if (!a) return null;
      const d = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(d);
      const c = a.context;
      return {
        state: c.state,
        t: c.currentTime,
        rms: Math.sqrt(d.reduce((v, n) => v + n * n, 0) / d.length),
        peak: d.reduce((v, n) => Math.max(v, Math.abs(n)), 0),
      };
    };
  });
  await p.goto(base + "#drive");
  await p.locator("[data-ride=example]").nth(1).click();
  await p.locator("[data-ride=start]").click();
  await p.waitForSelector("#rideScreen.arrived,#rideMessage:not(:empty)");
  assert.equal(await p.locator("#rideMessage").innerText(), "");
  const f = await (
    await p.locator("#rideFrame").elementHandle()
  ).contentFrame();
  const snap = (n) =>
    p.screenshot({ path: dir + "/" + n + ".jpg", type: "jpeg", quality: 91 });
  const click = (id) => f.locator("#" + id).click();
  const seek = (val) =>
    f.locator("#seek").evaluate((e, v) => {
      e.value = v;
      e.dispatchEvent(new Event("input"));
    }, val);
  const graph = async (tag) => {
    const a = await f.evaluate(() => window.readGraph?.());
    console.log(tag, JSON.stringify(a));
    if (tag === "pause") assert.ok(a.rms < 0.00001);
    if (["drive", "rain", "walk"].includes(tag))
      assert.ok(a.rms > 0.00001 && a.peak < 0.96);
    return a;
  };
  const awaitGraph = () =>
    f.waitForFunction(
      () =>
        window.readGraph()?.rms > 0.0001 &&
        window.readGraph()?.state === "running",
      undefined,
      { timeout: 23000 },
    );
  console.log("ready");
  await f.locator("#play").evaluate((e) => {
    if (e.textContent === "一時停止") e.click();
  });
  await f.waitForFunction(
    () => document.getElementById("play").textContent === "再生",
  );
  await seek("0");
  await f.selectOption("#speed", "1");
  await f.waitForFunction(
    () => +document.querySelector("#world canvas").dataset.passing > 0,
  );
  await snap("silent");
  assert.equal(await graph("start"), null);
  await click("tripSound");
  assert.equal(await f.getAttribute("#tripSound", "aria-pressed"), "true");
  await snap("armed");
  await click("play");
  await awaitGraph();
  await f.waitForFunction(() => +document.querySelector("#seek").value > 3);
  await graph("drive");
  await snap("on");
  await f.selectOption("#weather", "rain");
  const time = await f.evaluate(() => window.readGraph().t);
  await f.waitForFunction((t) => window.readGraph().t > t + 0.45, time);
  await graph("rain");
  await click("play");
  await f.waitForFunction(() => window.readGraph().state === "suspended");
  await graph("pause");
  await click("view");
  await f.waitForFunction(
    () => +document.getElementById("tour").dataset.lift === 1,
  );
  await snap("over");
  await click("view");
  await f.waitForFunction(
    () => +document.getElementById("tour").dataset.lift === 0,
  );
  await f.selectOption("#weather", "sun");
  await click("switchMode");
  await f.waitForSelector("#tour[data-mode=walk]:not(.warming)");
  assert.equal(await f.getAttribute("#tripSound", "aria-pressed"), "true");
  await click("play");
  await awaitGraph();
  await graph("walk");
  await snap("walk");
  await click("tripSound");
  await f.waitForFunction(() => window.readGraph().state === "closed");
  await graph("off");
  await click("endTour");
  await p.waitForSelector("#rideFrame", { state: "detached" });
  assert.deepEqual(errors, []);
  console.log("PASS", C ? "chromium" : "webkit", w, h);
} finally {
  await b.close();
}
