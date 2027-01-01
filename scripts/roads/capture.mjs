// BASE=http://127.0.0.1:4273/ SHOTS=shots/roads node scripts/roads/capture.mjs
import { gzipSync, gunzipSync } from "node:zlib";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { plan, selected, station } from "./courses.mjs";
import { facadeTest } from "./facade-test.mjs";
import { installRays } from "./pixels.mjs";
import { installRoots } from "./roots.mjs";
import { installSpace } from "./space.mjs";
import { installCosts } from "./costs.mjs";
import { installAtlasAudit } from "./atlas-audit.mjs";
import { installMovingShapes } from "./moving-shapes.mjs";
import { installTactile } from "./tactile-probe.mjs";
import { installProbe } from "./probe.mjs";
import { watchSeek, visitAgain } from "./seek-watch.mjs";

const env = process.env;
const base = new URL(env.BASE || "http://127.0.0.1:4273/");
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const out = env.SHOTS || "shots/roads";
const viewport = { width: +(env.WIDTH || 393), height: +(env.HEIGHT || 852) };
const touch = viewport.width <= 840 || viewport.height <= 480;
const wk = env.ENGINE === "webkit",
  seed = 20261228;
const lookSteps = Number(env.LOOK_STEPS ?? 9);
assert.ok(Number.isInteger(lookSteps) && lookSteps > 0 && lookSteps <= 21);
const browser = wk
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({
      executablePath: env.CHROME || "/usr/bin/chromium",
      args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
    });
const noSurvey = env.NO_SURVEY === "1",
  noExtra = env.NO_EXTRA === "1";
const frames = Number(env.FRAMES ?? 12);
// Short, fixed steps let a moving pedestrian sample a narrow trunk.
// Record the cadence, including the default used by earlier comparisons.
const stepMs = Number(env.STEP_MS ?? 200);
assert.ok(Number.isFinite(stepMs) && stepMs > 0 && stepMs <= 200);
const stroll = env.STROLL ? "Key" + env.STROLL : "";
assert.ok(!stroll || /^Key[WASD]$/.test(stroll));
const save = (file, data) =>
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
const pageSource = `<!doctype html><html lang="ja"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0}iframe{width:100vw;height:100vh;display:block;border:0}
</style><body><script>
window.signals={};
addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==rideFrame.contentWindow)return;
  const key=event.data?.player;
  if(!key)return;
  window.signals[key]=performance.now();
  if(key==='ready')rideFrame.contentWindow.postMessage({ride:window.ride},location.origin);
});
</script></body></html>`;

async function capture(course) {
  if (env.STATION || env.START_M) {
    assert.equal(
      env.COURSES,
      course.id,
      "Station overrides need a single named course",
    );
    if (env.STATION) course = { ...course, metres: +env.STATION };
  }
  if (env.TRIP_MODE) {
    assert.equal(env.COURSES, course.id);
    assert.ok(!course.holdout && ["car", "walk"].includes(env.TRIP_MODE));
    course = { ...course, mode: env.TRIP_MODE };
  }
  if (env.REVERSE_PIN) assert.ok(env.PIN_VIEW);
  let trip = plan(course);
  let point = station(course, trip.route);
  const pin =
    env.PIN_VIEW &&
    JSON.parse(readFileSync(env.PIN_VIEW + "/" + course.id + "/stats.json"));
  if (pin) {
    assert.deepEqual(pin.viewport, viewport);
    assert.equal(pin.course.id, course.id);
    assert.equal(pin.point.seek, point.seek);
    assert.equal(pin.length, trip.route.length);
    assert.ok(pin.rows.length >= frames);
    if (frames) assert.equal(pin.stepMs ?? 200, stepMs);
    if (env.REVERSE_PIN) {
      // Separate static experiment. Route through the real graph in the
      // opposite direction and require the two stations to coincide.
      assert.equal(frames, 0);
      assert.ok(!pin.reversed);
      assert.deepEqual(pin.course.from, course.from);
      assert.deepEqual(pin.course.to, course.to);
      const returnLeg = {
        ...course,
        metres: 0,
        from: course.to,
        to: course.from,
      };
      trip = plan(returnLeg);
      course = {
        ...returnLeg,
        metres: trip.route.length * (1 - point.seek / 10000),
      };
      const back = station(course, trip.route);
      const metres = Math.hypot(
        (point.lon - back.lon) * 100000,
        (point.lat - back.lat) * 111100,
      );
      assert.ok(
        metres < 0.4,
        "opposite search took a different path: " + metres,
      );
      const angle = ((back.bearing - point.bearing) * Math.PI) / 180;
      assert.ok(Math.cos(angle) < -0.99, "not opposite");
      point = back;
    }
    // Reuse the actual look control's relative yaw during a short
    // recorded walk. Keep the original trajectory, pitch and timing.
    if (env.LOOK_FRAMES) {
      assert.ok(["left", "right"].includes(env.LOOK_FRAMES));
      const yaw =
        pin.views[env.LOOK_FRAMES].euler[1] - pin.views.clear.euler[1];
      for (const r of pin.rows) r.euler[1] += yaw;
    }
  }
  const dir = out + "/" + course.id;
  if (env.RESUME && existsSync(dir + "/stats.json")) return;
  mkdirSync(dir, { recursive: true });
  const p = await browser.newPage({
    viewport,
    isMobile: touch,
    hasTouch: touch,
    deviceScaleFactor: 1,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(150000);
  const errors = [],
    blocked = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("console", (m) => {
    if (
      (m.type() === "error" && !m.text().includes("Failed to load resource")) ||
      (m.type() === "warning" &&
        /\b(INVALID_OPERATION|INVALID_ENUM|INVALID_VALUE|OUT_OF_MEMORY|INVALID_FRAMEBUFFER_OPERATION)\b/i.test(
          m.text(),
        ))
    ) {
      console.error(course.id, m.text().slice(0, 2000));
      errors.push(m.text());
    }
  });
  await p.addInitScript(installProbe, seed);
  if (env.TACTILE === "1") {
    assert.ok(
      !pin && !course.holdout && env.PERF !== "1" && !env.COSTS && frames >= 3,
    );
    await p.addInitScript(installTactile);
  }
  if (env.COSTS) await p.addInitScript(installCosts);
  if (env.ATLAS === "1") await p.addInitScript(installAtlasAudit);
  if (env.WALKERS === "1") await p.addInitScript(installMovingShapes);
  if (env.SPACE === "lane")
    await p.addInitScript(() => {
      window.roadSpaceLane = true;
    });
  if (env.SPACE) await p.addInitScript(installSpace);
  if (env.ROOTS) await p.addInitScript(installRoots);
  if (env.RAYS) await p.addInitScript(installRays);
  if (env.TRACE_IO || env.SEEK_TRACE)
    await p.addInitScript(
      ({ road, profile, lane }) => {
        if (window === parent) return;
        const native = window.fetch.bind(window);
        const io = (window.roadIO = []);
        const timeouts = (window.roadTimers = []);
        const nativeTimer = window.setTimeout.bind(window);
        window.setTimeout = (callback, delay, ...args) => {
          if (
            ![2700, 340, 1800, 15000, 4500, 2900].includes(delay) ||
            typeof callback !== "function"
          )
            return nativeTimer(callback, delay, ...args);
          const timer = { start: performance.now(), delay };
          timeouts.push(timer);
          return nativeTimer(
            function (...a) {
              timer.fired = performance.now();
              timer.known = performance
                .getEntriesByType("resource")
                .filter((e) => /\/roads\/(a1|h1|b2|t1|s1|p1)\//.test(e.name))
                .map((e) => [
                  new URL(e.name).pathname,
                  e.responseEnd,
                  e.encodedBodySize,
                ]);
              callback.apply(this, a);
            },
            delay,
            ...args,
          );
        };
        window.fetch = async (resource, init) => {
          const url = String(resource);
          if (!/^\.\/(roads|lanes|tran)\//.test(url))
            return native(resource, init);
          const entry = {
            url,
            start: performance.now(),
            priority: init?.priority,
          };
          io.push(entry);
          init?.signal?.addEventListener(
            "abort",
            () => {
              entry.abort = performance.now();
            },
            { once: true },
          );
          try {
            const response = await native(resource, init);
            entry.headers = performance.now();
            entry.status = response.status;
            // Fault injection in this probe only. Keep the original streaming
            // Response and let the browser finish the same-origin transfer.
            const defer = /^\.\/roads\/(a1|h1)\//.test(url)
              ? road
              : /^\.\/roads\/(b2|t1)\//.test(url)
                ? profile
                : url.startsWith("./lanes/")
                  ? lane
                  : 0;
            if (defer > 0) {
              await new Promise((resolve) =>
                nativeTimer(
                  resolve,
                  Math.max(0, entry.start + defer - performance.now()),
                ),
              );
              entry.forward = performance.now();
            }
            return response;
          } catch (error) {
            entry.error = error.name;
            throw error;
          }
        };
      },
      {
        road: Number(env.DEFER_ROAD_HEADERS || 0),
        profile: Number(env.DEFER_PROFILE_HEADERS || 0),
        lane: Number(env.DEFER_LANE_HEADERS || 0),
      },
    );
  let seeking = false;
  await p.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== base.origin) return route.abort();
    if (u.pathname === "/__road_lab")
      return route.fulfill({ contentType: "text/html", body: pageSource });
    if (
      (noSurvey && u.pathname.includes("/tran/")) ||
      (env.NO_TUNNELS === "1" && u.pathname.includes("/roads/t1/")) ||
      (env.NO_SPANS === "1" && u.pathname.includes("/roads/b2/")) ||
      (env.NO_EARTHWORK === "1" && u.pathname.includes("/roads/f1/")) ||
      (env.NO_RESERVOIR === "1" && u.pathname.includes("/roads/l1/")) ||
      (env.NO_GROUND === "1" && u.pathname.includes("/roads/h1/")) ||
      (env.NO_WALK_PLAN === "1" && u.pathname.includes("/roads/a1/")) ||
      (env.NO_SIDES === "1" && u.pathname.includes("/roads/s1/")) ||
      (noExtra && u.pathname.includes("/roads/"))
    ) {
      blocked.push(u.pathname);
      return route.abort();
    }
    if (env.NO_AXES === "1" && u.pathname.startsWith("/roads/v2/")) {
      // Control for the crossing-direction experiment only. Preserve every
      // other tag and the base digest. Do not use intercepted bytes for timing.
      const response = await route.fetch();
      const payload = JSON.parse(gunzipSync(await response.body()));
      assert.equal(payload[0], 2);
      payload[4] = payload[4].map(([i, bits]) => [i, bits]);
      return route.fulfill({
        contentType: "application/octet-stream",
        body: gzipSync(JSON.stringify(payload)),
      });
    }
    if (+env.SLOW_EARTHWORK > 0 && u.pathname.includes("/roads/f1/")) {
      await new Promise((resolve) => setTimeout(resolve, +env.SLOW_EARTHWORK));
    }
    if (+env.SLOW_RESERVOIR > 0 && u.pathname.includes("/roads/l1/"))
      await new Promise((resolve) => setTimeout(resolve, +env.SLOW_RESERVOIR));
    if (+env.SLOW_GROUND > 0 && u.pathname.includes("/roads/h1/"))
      await new Promise((resolve) => setTimeout(resolve, +env.SLOW_GROUND));
    if (+env.SLOW_WALK_PLAN > 0 && u.pathname.includes("/roads/a1/"))
      await new Promise((resolve) => setTimeout(resolve, +env.SLOW_WALK_PLAN));
    if (
      seeking &&
      +env.SLOW_SEEK_GRADE > 0 &&
      /\/roads\/(b2|t1)\//.test(u.pathname)
    )
      await new Promise((resolve) => setTimeout(resolve, +env.SLOW_SEEK_GRADE));
    if (+env.SLOW_SPAN > 0 && u.pathname.includes("/roads/b2/")) {
      await new Promise((resolve) => setTimeout(resolve, +env.SLOW_SPAN));
    }
    if (+env.SLOW_EXTRA > 0 && u.pathname.includes("/roads/")) {
      await new Promise((resolve) => setTimeout(resolve, +env.SLOW_EXTRA));
    }
    return route.continue();
  });
  try {
    await p.goto(new URL("/__road_lab", base).href);
    await p.evaluate((ride) => {
      window.ride = ride;
      const iframe = document.createElement("iframe");
      iframe.id = "rideFrame";
      iframe.src = "./drive.html";
      window.start = performance.now();
      document.body.append(iframe);
    }, trip);
    await p.waitForFunction(() => signals.painted || signals.error);
    const signals = await p.evaluate(() =>
      Object.fromEntries(
        Object.entries(window.signals).map(([k, v]) => [k, v - window.start]),
      ),
    );
    assert.ok(signals.painted, JSON.stringify({ signals, errors }));
    const f = p.frames().find((f) => f.url().endsWith("/drive.html"));
    assert.ok(f);
    const { seek } = point;
    seeking = true;
    if (env.SEEK_TRACE) {
      assert.ok(!pin && !stroll);
      await f.evaluate(watchSeek);
    }
    await f.evaluate((seek) => {
      document.getElementById("play").click();
      const s = document.getElementById("seek");
      s.value = String(seek);
      s.dispatchEvent(new Event("input"));
    }, seek);
    await p.evaluate(() =>
      document
        .getElementById("rideFrame")
        .contentWindow.postMessage({ action: "play" }, location.origin),
    );
    const settle = async () => {
      await p.waitForLoadState("networkidle");
      await f.evaluate(
        () =>
          new Promise((ok) =>
            requestAnimationFrame(() => requestAnimationFrame(() => ok())),
          ),
      );
    };
    await f.waitForFunction(
      (seek) =>
        window.roadProbe?.count >= 2 &&
        Math.abs(
          roadProbe.last.metres -
            (window.parent.ride.route.length * seek) / 10000,
        ) < 0.001,
      seek,
    );
    await settle();
    if (env.SEEK_TRACE) {
      const trace = await visitAgain(
        f,
        settle,
        dir,
        env.SEEK_TRACE,
        trip.route.length,
      );
      assert.deepEqual(errors, []);
      save(dir + "/stats.json", {
        experiment: "seek",
        course,
        point,
        seed,
        viewport,
        length: trip.route.length,
        signals,
        engine: wk ? "webkit" : "chromium",
        version: browser.version(),
        errors,
        rows: [],
        ...trace,
      });
      return;
    }
    // Absolute world coordinates are useful for material comparisons.
    // When the road itself moved vertically retain the height above it.
    if (pin && env.PIN_DECK === "1")
      await f.evaluate(() => (roadProbe.relative = true));
    const compare = (r, a) => {
      const target = a.camera.slice();
      if (env.PIN_DECK === "1") target[1] += r.deck - a.deck;
      assert.deepEqual(r.camera, target);
    };
    const views = {};
    async function render(name, action, param) {
      if (pin) {
        assert.ok(pin.views[name], name + " missing reference");
        await f.evaluate((view) => (roadProbe.pin = view), pin.views[name]);
      }
      const previous = await f.evaluate(() => roadProbe.count);
      await f.evaluate(action, param);
      await f.waitForFunction((n) => roadProbe.count > n, previous);
      await settle();
      views[name] = await f.evaluate(() => roadProbe.last);
      if (pin) {
        assert.equal(views[name].fov, pin.views[name].fov);
        compare(views[name], pin.views[name]);
        assert.ok(
          Math.abs(
            views[name].metres -
              (env.REVERSE_PIN
                ? (trip.route.length * point.seek) / 10000
                : pin.views[name].metres),
          ) < 0.001,
        );
      }
      await p.screenshot({ path: dir + "/" + name + ".jpg", quality: 94 });
    }
    async function renderWeather(list, prefix = "") {
      if (!list) return;
      for (const weather of list.split(",").filter(Boolean).concat("sun")) {
        await render(
          prefix + weather,
          (mode) => {
            const el = document.getElementById("weather");
            el.value = mode;
            if (el.value !== mode) throw new Error("unknown weather: " + mode);
            el.dispatchEvent(new Event("change"));
          },
          weather,
        );
      }
    }
    await render("eye", () =>
      document.getElementById("seek").dispatchEvent(new Event("input")),
    );
    const data = await f.evaluate(() => roadProbe.extract());
    save(dir + "/profile.json", data);
    if (env.WALL_TEST) {
      const walls = await f.evaluate(() => roadProbe.buildings());
      save(
        dir + "/facades.json",
        facadeTest(
          data.samples,
          walls,
          course.mode,
          (trip.route.length * point.seek) / 10000,
          Number(env.CROSSCUTS) || 1,
        ),
      );
    }
    assert.equal(data.scene.mapErrors, "0");
    const transfer = await f.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .concat(performance.getEntriesByType("navigation"))
        .map(({ name, transferSize, encodedBodySize }) => [
          new URL(name).pathname,
          transferSize,
          encodedBodySize,
        ]),
    );
    save(dir + "/resources.json", transfer);
    if (env.RAYS)
      save(
        dir + "/rays.json",
        await f.evaluate(
          (pts) => roadProbe.distances(pts),
          JSON.parse(env.RAYS),
        ),
      );
    if (env.ROOTS)
      save(dir + "/roots.json", await f.evaluate(() => roadProbe.roots()));
    if (env.SPACE)
      save(dir + "/space.json", await f.evaluate(() => roadProbe.inspect()));
    if (env.TRACE_IO)
      save(
        dir + "/io.json",
        await f.evaluate(() => {
          return {
            now: performance.now(),
            fetch: window.roadIO,
            timers: window.roadTimers,
            events: performance
              .getEntriesByType("resource")
              .filter((r) => /\/(roads|lanes|tran)\//.test(r.name))
              .map(
                ({
                  name,
                  startTime,
                  responseStart,
                  responseEnd,
                  transferSize,
                }) => ({
                  name: new URL(name).pathname,
                  startTime,
                  responseStart,
                  responseEnd,
                  transferSize,
                }),
              ),
          };
        }),
      );
    const toggle = (id) => document.getElementById(id).click();
    if (env.QUICK !== "1") {
      await render("clear", toggle, "panorama");
      // Diagnostic section from offshore. Keep it separate from all
      // playable camera metrics. Takes a signed distance and target height
      // in metres. Only the final screen pass is viewed from this location.
      if (env.FLANK) {
        const { centre, deck, euler } = views.clear;
        const r = Number(env.FLANK),
          h = Number(env.AIM || 0);
        // Optional orbit around the independently inspected node. These
        // offsets are shared with reference.mjs and affect this view only.
        const east = Number(env.FOCUS_EAST || 0);
        const south = Number(env.FOCUS_SOUTH || 0);
        const yaw = env.ORBIT_DEG
          ? (Number(env.ORBIT_DEG) * Math.PI) / 180
          : euler[1] + (Math.sign(r) * Math.PI) / 2;
        if (!pin)
          await f.evaluate((pose) => (roadProbe.pin = pose), {
            camera: [
              centre[0] + (east + Math.sin(yaw) * Math.abs(r)) / 69,
              deck + Number(env.HEIGHT_M || 2) / 69,
              centre[2] + (south + Math.cos(yaw) * Math.abs(r)) / 69,
            ],
            euler: [
              Math.atan2(h - Number(env.HEIGHT_M || 2), Math.abs(r)),
              yaw,
              0,
            ],
          });
        await render("flank", () =>
          document.getElementById("seek").dispatchEvent(new Event("input")),
        );
        // Keep this diagnostic camera through relighting, then return to day.
        await renderWeather(env.FLANK_WEATHER, "flank-");
        if (!pin)
          await f.evaluate(() => {
            roadProbe.pin = null;
          });
      }
      if (course.id === "itoman" || env.SIDE === "1") {
        await render(
          "left",
          (steps) => {
            for (let i = 0; i < steps; i++)
              document
                .getElementById("look")
                .dispatchEvent(
                  new KeyboardEvent("keydown", { key: "ArrowLeft" }),
                );
          },
          lookSteps,
        );
        await f.evaluate(toggle, "front");
      }
      if (env.BOTH_SIDES === "1") {
        await render(
          "right",
          (steps) => {
            for (let i = 0; i < steps; i++)
              document
                .getElementById("look")
                .dispatchEvent(
                  new KeyboardEvent("keydown", { key: "ArrowRight" }),
                );
          },
          lookSteps,
        );
        await f.evaluate(toggle, "front");
      }
      await renderWeather(env.WEATHER);
      await f.evaluate(toggle, "panorama");
      await render("above", toggle, "view");
      assert.equal(views.above.fov, 60);
      await render("return", toggle, "view");
    }
    if (frames) {
      if (pin)
        await f.evaluate((rows) => {
          roadProbe.pin = null;
          roadProbe.pinnedRows = rows;
        }, pin.rows);
      const start =
        env.START_M != null
          ? +env.START_M
          : ({
              chatan: 37,
              itoman: 19,
              nago: 46,
              naha: 318,
              tunnel: 45,
              boundary: 2840,
            }[course.id] ?? course.metres);
      assert.ok(start >= 0 && start < trip.route.length);
      // Optional diagnostic run with the same in-player scenery control.
      // Leave the guide on for normal comparisons and performance tests.
      if (env.CLEAR_MOTION === "1") {
        assert.ok(!stroll && env.PERF !== "1");
        await f.evaluate(toggle, "panorama");
      }
      const initial = Math.round((start / trip.route.length) * 10000);
      await f.evaluate((value) => {
        const s = document.getElementById("seek");
        s.value = String(value);
        s.dispatchEvent(new Event("input"));
      }, initial);
      await f.waitForFunction(
        (seek) =>
          Math.abs(
            roadProbe.last.metres - (parent.ride.route.length * seek) / 10000,
          ) < 0.001,
        initial,
      );
      await settle();
      await f.evaluate(
        ({ frames, record, stroll, stepMs }) => {
          const v = document.getElementById("speed");
          v.value = parent.ride.mode === "walk" ? "5" : "2";
          v.dispatchEvent(new Event("change"));
          roadProbe.delta = stepMs;
          roadProbe.record = record;
          roadProbe.steps = frames;
          if (stroll) {
            roadProbe.stroll = stroll;
            document.getElementById("stroll").click();
            window.dispatchEvent(
              new KeyboardEvent("keydown", { code: stroll }),
            );
          } else document.getElementById("play").click();
        },
        { frames, record: env.PERF !== "1", stroll, stepMs },
      );
      await f.waitForFunction(
        () => !roadProbe.steps || parent.signals.ended || parent.signals.error,
      );
      assert.equal(
        await f.evaluate(() => roadProbe.steps),
        0,
        "journey ended during recording; check START_M and FRAMES",
      );
      if (env.CLEAR_MOTION === "1")
        assert.ok(
          await f.evaluate(() =>
            document.getElementById("tour").classList.contains("panorama"),
          ),
        );
      if (stroll) {
        await settle();
        views.strollEnd = await f.evaluate(() => roadProbe.last);
        await p.screenshot({ path: dir + "/strollEnd.jpg", quality: 94 });
        await render("backOnRoad", () =>
          document.querySelector("#onFoot button").click(),
        );
        assert.equal(
          await f.evaluate(() =>
            document.getElementById("tour").classList.contains("roaming"),
          ),
          false,
        );
      }
      if (env.SPACE)
        save(
          dir + "/space-end.json",
          await f.evaluate(() => roadProbe.inspect()),
        );
    }
    const { rows, images, adapter } = await f.evaluate(() => ({
      rows: roadProbe.rows,
      images: roadProbe.images,
      adapter: roadProbe.adapter,
    }));
    assert.equal(rows.length, frames);
    if (pin)
      for (const [k, r] of rows.entries()) {
        compare(r, pin.rows[k]);
        assert.equal(r.fov, pin.rows[k].fov);
        assert.ok(Math.abs(r.metres - pin.rows[k].metres) < 0.001);
      }
    images.forEach((b, i) =>
      writeFileSync(
        dir + "/frame-" + String(i).padStart(3, "0") + ".jpg",
        Buffer.from(b, "base64"),
      ),
    );
    if (env.ATLAS === "1") {
      const usage = await f.evaluate(() => window.roadAtlases());
      save(dir + "/atlas.json", usage);
      assert.deepEqual(usage.errors, []);
      assert.ok(usage.programs.length > 0, "No active soil bindings");
    }
    const stats = {
      course,
      stepMs,
      length: trip.route.length,
      gaps: trip.route.gaps,
      point,
      seed,
      viewport,
      engine: wk ? "webkit" : "chromium",
      version: browser.version(),
      adapter,
      clearMotion: env.CLEAR_MOTION === "1",
      pinned: !!pin,
      reversed: !!pin && !!env.REVERSE_PIN,
      relative: !!pin && env.PIN_DECK === "1",
      stroll,
      signals,
      transferBytes: transfer.reduce((s, r) => s + r[1], 0),
      encodedBytes: transfer.reduce((s, r) => s + r[2], 0),
      blocked,
      removedAxes: env.NO_AXES === "1",
      views,
      rows,
      errors,
    };
    assert.deepEqual(errors, []);
    save(dir + "/stats.json", stats);
    console.log(
      course.id,
      Math.round(signals.painted),
      "ms",
      views.eye.calls,
      views.eye.triangles,
      rows.length,
      "frames",
    );
  } finally {
    await p.close();
  }
}
try {
  for (const course of selected()) await capture(course);
} finally {
  await browser.close();
}
