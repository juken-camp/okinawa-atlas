// Browser audio audit. Set PASSAGE=1 to exercise the Takuji pass by pinned endpoints.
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
  // Some headless software GPUs need longer for the first shader compilation.
  p.setDefaultTimeout(Number(env.SCENE_TIMEOUT) || 92000);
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
    const returns = [];
    AudioNode.prototype.connect = function (...args) {
      if (this instanceof GainNode && args[0] instanceof DelayNode)
        returns.push({ send: this.gain, tap: args[0].delayTime });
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
        shade: +document.querySelector("#world canvas").dataset.shelter,
        returns: returns.map(({ send, tap }) => [send.value, tap.value]),
        t: c.currentTime,
        rms: Math.sqrt(d.reduce((v, n) => v + n * n, 0) / d.length),
        peak: d.reduce((v, n) => Math.max(v, Math.abs(n)), 0),
      };
    };
  });
  await p.goto(base + "#drive");
  if (env.PASSAGE) {
    await p.locator("[data-ride=custom]").click();
    for (const [i, point] of [
      "26.6032674,128.0230192",
      "26.6059341,128.019326",
    ].entries()) {
      await p.locator("[data-ride=point]").nth(i).click();
      await p.fill("#rideSearch", point);
      await p
        .locator("#rideMatches button")
        .filter({ hasText: "座標" })
        .click();
    }
  } else await p.locator("[data-ride=example]").nth(1).click();
  await p.locator("[data-ride=start]").click();
  await p.waitForSelector("#rideScreen.arrived,#rideMessage:not(:empty)");
  assert.equal(await p.locator("#rideMessage").innerText(), "");
  const f = await (
    await p.locator("#rideFrame").elementHandle()
  ).contentFrame();
  const snap = (n) =>
    p.screenshot({ path: dir + "/" + n + ".jpg", type: "jpeg", quality: 91 });
  const click = (id) => f.locator("#" + id).click();
  // The short pinned route can finish during a slow GPU readback before
  // the browser controller acquires a locator. Pause and rewind in one
  // turn. Rewinding also clears the arrival state of a completed route.
  const seek = (val, pause = false) =>
    f.evaluate(
      ({ val, pause }) => {
        const play = document.getElementById("play");
        if (pause && play.textContent === "一時停止") play.click();
        const e = document.getElementById("seek");
        e.value = val;
        e.dispatchEvent(new Event("input"));
      },
      { val, pause },
    );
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
  await seek("0", true);
  await f.waitForFunction(
    () => document.getElementById("play").textContent === "再生",
  );
  await f.selectOption("#speed", "1");
  if (!env.PASSAGE)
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
  if (env.PASSAGE) {
    await seek("4000");
    await f.waitForFunction(() => {
      const a = window.readGraph();
      return (
        a.shade > 0.95 && a.returns.length === 2 && a.returns[0][0] > 0.161
      );
    });
    const middle = await graph("inside");
    assert.ok(middle.rms > 0.0001 && middle.peak < 0.96);
    assert.deepEqual(
      middle.returns.map((x) => Math.round(x[1] * 1000)),
      [17, 38],
    );
    await snap("inside");
    await seek("0");
    await f.waitForFunction(() => {
      const a = window.readGraph();
      return !a.shade && a.returns.length === 2 && a.returns[0][0] < 0.009;
    });
    await graph("outside");
    await seek("4800");
  }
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
