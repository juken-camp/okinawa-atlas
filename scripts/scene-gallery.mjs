// Fixed stations on the same public sample routes, including ordinary islands.
// Pass e.g. 3c:1850,4500 for Miyako by car at 18.5% and 45%.
import { webkit, chromium } from "playwright";
import { recordSolar, asLocalTime, setSun, exerciseSun } from "./solar-check.mjs";
import { recordWeather, checkWeather } from "./weather-probe.mjs";
import { recordEye, traceStroll } from "./stroll-check.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const env = process.env,
  base = env.BASE || "http://127.0.0.1:4173/",
  dir = env.SHOTS || "shots/streets";
const width = +(env.WIDTH || 960),
  height = +(env.HEIGHT || 540);
const engine = env.ENGINE === "chromium" ? chromium : webkit;
const chrome = engine === chromium;
const browser = await engine.launch(
  chrome
    ? {
        executablePath: env.CHROME || "/usr/bin/chromium",
        args: ["--enable-unsafe-swiftshader"],
      }
    : { executablePath: webkit.executablePath() },
);
mkdirSync(dir, { recursive: true });
const cases = process.argv.slice(2);
const results = [];
try {
  for (const test of cases.length
    ? cases
    : ["1c:0,3200", "3c:1850", "5w:0", "4w:500", "6c:0", "7c:1700"]) {
    const [id, stops] = test.split(":");
    const p = await browser.newPage({
      viewport: { width, height },
      isMobile: width < 700,
      hasTouch: width < 700,
      reducedMotion: env.MOTION ? "no-preference" : "reduce",
    });
    p.setDefaultTimeout(95000);
    // Count repeated roof surveys after the same seek. Only the test page
    // tracks the transferred bytes. Do not delay a moving player for logs.
    if (env.SKY_JOBS)
      await p.addInitScript((capture) => {
        if (window === parent) return;
        const jobs = window.__skyJobs = { samples: [], completed: 0 };
        const hooked = new WeakSet();
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(data, ...rest) {
          if (data?.origin && data?.heights instanceof Float32Array && data.doors) {
            let h = 0;
            for (const n of new Uint32Array(data.heights.buffer))
              h = (Math.imul(h, 33) ^ n) >>> 0;
            // Explicit measurement runs only. The transfer below detaches
            // the buffer. Copy the last real survey before it is detached.
            if (capture) jobs.latest = {
              heights: Array.from(data.heights),
              max: data.max,
              origin: data.origin,
              sitesUsed: data.sitesUsed,
            };
            jobs.samples.push([data.origin.x, data.origin.y, data.origin.z,
              data.sitesUsed, h, data.doors.length, data.windows?.buildings.length]);
            if (!hooked.has(this)) {
              this.addEventListener("message", () => jobs.completed++);
              hooked.add(this);
            }
          }
          return send.call(this, data, ...rest);
        };
      }, env.SKY_JOBS === "profile");
    // Hold the first revealed view in the child, before automation can
    // enqueue more moving frames on a software GPU. The play label updates
    // on the next paint, so a second click here would resume the tour.
    await p.addInitScript(() => {
      if (window === parent) return;
      const hold = (event) => {
        if (
          event.source !== parent ||
          event.origin !== location.origin ||
          event.data?.action !== "play"
        )
          return;
        window.removeEventListener("message", hold);
        const play = document.getElementById("play");
        if (!window.__galleryPaused && play?.textContent === "一時停止") {
          window.__galleryPaused = true;
          play.click();
        }
      };
      window.addEventListener("message", hold);
    });
    if (env.STROLL || env.PROBE) await p.addInitScript(recordEye);
    if (env.SKY === "required" || env.MIRRORS === "required" || env.ACTORS || env.STORES)
      await p.addInitScript(() => {
        // Verify the occlusion field actually reaches a linked material.
        const gl = window.WebGL2RenderingContext?.prototype;
        if (!gl) return;
        const uploaded = (window.__sky = {
          updates: 0,
          programs: 0,
          samplers: 0,
          sheetLayers: 0,
          sheetPrograms: 0,
          mirrorPrograms: 0,
          mirrorUpdates: 0,
          mirrorCells: 0,
          storePrograms: 0,
          storeImages: 0,
          actorPrograms: 0,
          actorPoses: 0,
          actorCount: 0,
          actorImages: 0,
          depth: 0,
          irradiated: 0,
        });
        const upload = gl.texSubImage3D,
          grid = gl.texSubImage2D,
          find = gl.getUniformLocation;
        // Observe real WebGL calls. An entry on a canvas alone does not
        // prove that the active program received its position and image.
        const actorCounts = new WeakSet();
        const actorPoses = new WeakSet();
        const count = gl.uniform1i, pose = gl.uniform4fv;
        gl.uniform1i = function(loc,n) {
          if (actorCounts.has(loc)) uploaded.actorCount = n;
          return count.apply(this,arguments);
        };
        gl.uniform4fv = function(loc,values) {
          if (actorPoses.has(loc) && values.length === 48 && values.every(Number.isFinite))
            uploaded.actorPoses++;
          return pose.apply(this,arguments);
        };
        gl.texSubImage2D = function(...args) {
          const image=args.at(-1);
          if (args[0] === this.TEXTURE_2D && args[1] === 0 &&
              image?.width === 1024 && image?.height === 768 &&
              image?.currentSrc?.endsWith("/street/shop-stock.webp") &&
              this.canvas.closest?.("#world")) uploaded.storeImages++;
          if(args[0] === this.TEXTURE_2D && args[1] === 0 &&
             image?.width === 384 && image?.height === 1296 &&
             this.canvas.closest?.("#world")) uploaded.actorImages++;
          if (args[0] === this.TEXTURE_2D && args[1] === 0 &&
              args[4] === 256 && args[5] === 64 && args[6] === this.RGBA &&
              args[7] === this.FLOAT && args[8] instanceof Float32Array &&
              this.canvas.closest?.("#world")) {
            uploaded.mirrorUpdates++;
            const start = args[9] || 0, pixels = args[8];
            let cells = 0;
            for (let p = start; p < start + 64 * 64 * 4; p += 4)
              if (pixels[p] >= 4096) cells++;
            uploaded.mirrorCells = cells;
          }
          return grid.apply(this, args);
        };
        gl.texSubImage3D = function (...args) {
          if (args[0] === this.TEXTURE_2D_ARRAY && args[1] === 0 &&
              args[5] === 256 && args[6] === 256 && args[7] === 16 &&
              this.canvas.closest?.("#world")) uploaded.sheetLayers = args[7];
          if (
            args[0] === this.TEXTURE_3D &&
            args[5] === 64 &&
            args[6] === 64 &&
            (args[7] === 14 || args[7] === 24) &&
            this.canvas.closest?.("#world")
          ) {
            uploaded.updates++;
            uploaded.depth = args[7];
            uploaded.irradiated = 0;
            const data = args[10];
            if (uploaded.depth === 24 && data instanceof Uint8Array) {
              const off = args[11] || 0, layer = 64 * 64 * 4;
              for (let j = off + layer * 14; j < off + layer * 24; j += 4)
                if (data[j] || data[j + 1]) uploaded.irradiated++;
            }
          }
          return upload.apply(this, args);
        };
        gl.getUniformLocation = function (program, name) {
          const loc = find.call(this, program, name);
          if (name === "stockDisplay" && loc && this.canvas.closest?.("#world") &&
              this.getAttribLocation(program, "stockRoom")>=0) uploaded.storePrograms++;
          if (loc && name === "motionCount") actorCounts.add(loc);
          if (loc && name === "motionViews[0]") {
            actorPoses.add(loc);
            uploaded.actorPrograms++;
          }
          if (name === "skyline" && loc && this.canvas.closest?.("#world")) uploaded.mirrorPrograms++;
          if (name === "surfacePack" && loc && this.canvas.closest?.("#world")) uploaded.sheetPrograms++;
          if (name === "blockLight" && loc && this.canvas.closest?.("#world")) {
            let occupied = 0;
            const count = this.getProgramParameter(
              program,
              this.ACTIVE_UNIFORMS,
            );
            for (let i = 0; i < count; i++) {
              const u = this.getActiveUniform(program, i);
              if (
                [
                  this.SAMPLER_2D,
                  this.SAMPLER_3D,
                  this.SAMPLER_CUBE,
                  this.SAMPLER_2D_ARRAY,
                  this.SAMPLER_2D_SHADOW,
                ].includes(u.type)
              )
                occupied += u.size;
            }
            uploaded.samplers = Math.max(uploaded.samplers, occupied);
            uploaded.programs++;
          }
          return loc;
        };
      });
    if (env.SOLAR_DATE || env.SOLAR_UI) await p.addInitScript(recordSolar);
    if (env.SHELTER) await p.addInitScript(recordWeather);
    if (env.CLOUDS || env.GLASS) {
      const { watchClouds, fingerprints } = await import("./cloud-probe.mjs");
      await p.addInitScript(watchClouds, fingerprints());
    }
    if (env.MEASURE)
      await p.addInitScript(() => {
        if (!window.WebGL2RenderingContext) return;
        const proto = WebGL2RenderingContext.prototype;
        const data = (window.__workload = { draws: 0, triangles: 0 });
        for (const [k, count, instances] of [
          ["drawArrays", 2],
          ["drawElements", 1],
          ["drawArraysInstanced", 2, 3],
          ["drawElementsInstanced", 1, 4],
        ]) {
          const draw = proto[k];
          proto[k] = function (...args) {
            if (this.canvas.parentElement?.id === "world") {
              data.draws++;
              if (args[0] === this.TRIANGLES)
                data.triangles +=
                  (args[count] * (instances ? args[instances] : 1)) / 3;
            }
            return draw.apply(this, args);
          };
        }
      });
    console.log("Course", id);
    const errors = [];
    const heights = { f1: 0, b2: 0, recovered: false, source: null };
    let parkPages = 0, yardPages = 0;
    let skippedGuide = 0;
    let failedTiles = 0,
      groveRequests = 0;
    p.on("pageerror", (e) => {
      console.error(e.stack ?? e.message);
      errors.push(e.message);
    });
    p.on("console", (e) => {
      if (env.TERRAIN_TRIAL && /^road-lab height (active|fallback)$/.test(e.text()))
        heights.source = e.text().split(" ").at(-1);
      if (env.TERRAIN_TRIAL && e.text().startsWith("road-lab height reserve "))
        heights.recovered = true;
      if (e.type() === "error") console.error(e.text().slice(0, 700));
      if ((e.type() === "error" && /shader|invalid|webgl/i.test(e.text())) ||
          /WebGL: (INVALID_|OUT_OF_MEMORY|CONTEXT_LOST)/.test(e.text()))
        errors.push(e.text().slice(0, 850));
    });
    let paused = env.SURVEY === "hold";
    const held = [];
    let waitForRoofs = env.ROOFS === "hold";
    const pendingRoofs = [];
    let roofRequests = 0;
    let holdShore = env.SHORE === "hold", shoreRequests = 0;
    const delayedShore = [];
    let holdColour = env.TONE === "hold", colourRequests = 0, coarseRequests = 0;
    const delayedColour = [];
    let cloudRequests = 0, rainChosen = false;
    let lots=0, fleet=0, sheets=0, stock=0;
    let cabinRequests = 0, holdCabins = env.CABINS === "hold";
    const lateCabins = [];
    let fixtureRequests = 0;
    let surveyRequests = 0,
      fieldRequests = 0;
    await p.route("**/*", (r) => {
      const url = new URL(r.request().url());
      const layer = env.TERRAIN_TRIAL && url.pathname.match(/\/roads\/(f1|b2)\/[0-9-]+\.bin$/)?.[1];
      if (layer) {
        heights[layer]++;
        if (env.TERRAIN_TRIAL.split(",").includes(layer)) return r.abort();
      }
      if (url.pathname.endsWith("/street/shop-stock.webp")){
        stock++;
        if (env.STORES === "off") return r.abort();
      }
      if (url.pathname.endsWith("/surfaces.webp")) {
        sheets++;
        if (env.SHEETS === "off") return r.abort();
      }
      if (url.pathname.endsWith("/street/parking.bin")){
        lots++;
        if(env.LOTS==="off")return r.abort();
      }
      if (url.pathname.endsWith("/street/parked.bin")){
        fleet++;
        if(env.FLEET==="off")return r.abort();
      }
      if (url.pathname.endsWith("/street/cabins.bin")) {
        cabinRequests++;
        if (env.CABINS === "off") return r.abort();
        if (holdCabins) {
          lateCabins.push(r);
          return;
        }
      }
      if (url.pathname.includes("/ground-colour/")) {
        colourRequests++;
        if (env.TONE === "none" || env.TONE === "local") return r.abort();
        if (holdColour) {
          delayedColour.push(r);
          return;
        }
      }
      if (url.pathname.includes("/ortho/14/")) {
        coarseRequests++;
        if (env.TONE === "none") return r.abort();
      }
      if (url.pathname.endsWith("/shore-materials.bin")) {
        shoreRequests++;
        if (env.SHORE === "off") return r.abort();
        if (holdShore) {
          delayedShore.push(r);
          return;
        }
      }
      if (url.pathname.includes("/roof-finish/")) {
        roofRequests++;
        if (env.ROOFS === "off") return r.abort();
        if (waitForRoofs) {
          pendingRoofs.push(r);
          return;
        }
      }
      if (env.YARDS === "no-plots" && url.pathname.includes("/plots/"))
        return r.abort();
      if (url.pathname.includes("/garden-canopy/")) {
        yardPages++;
        if (env.YARDS === "off" || env.CROWNS === "off") return r.abort();
      }
      if (url.pathname.includes("/park-canopy/")) {
        parkPages++;
        if (env.PARK_PEAKS === "off" || env.CROWNS === "off")
          return r.abort();
      }
      if (/\/overcast(?:-pmrem\.bin|\.webp)$/.test(url.pathname)) {
        ++cloudRequests;
        if (env.CLOUDS === "off") return r.abort();
      }
      if (url.origin !== new URL(base).origin) return r.abort();
      if (
        env.CROWNS === "off" &&
        (url.pathname.includes("/canopy/") ||
          url.pathname.endsWith("/street/green-spaces.bin"))
      )
        return r.abort();
      if (env.SKY === "off" && /\/exposure\.worker[-.]/.test(url.pathname))
        return r.abort();
      if (env.SUPPORTS === "off" && url.pathname.endsWith("/power.json"))
        return r.abort();
      if (url.pathname.endsWith("/street/reflection-views.webp")) {
        groveRequests++;
        if (env.GROVE === "off") return r.abort();
      }
      if (
        env.FIELDS === "off" &&
        /\/(meadow\.bin|island-field\.webp|soil(?:-normal)?\.webp|ground\.webp)$/.test(
          url.pathname,
        )
      ) {
        fieldRequests++;
        return r.abort();
      }
      if (
        env.GUIDE === "off" &&
        url.pathname.endsWith("/guide-structures.bin")
      ) {
        skippedGuide++;
        return r.abort();
      }
      if (env.TILES === "off" && url.pathname.includes("/map/")) {
        failedTiles++;
        return r.abort();
      }
      if (url.pathname.endsWith("/amenities.bin")) {
        ++fixtureRequests;
        if (env.FIXTURES === "off") return r.abort();
      }
      if (url.pathname.includes("/settlements/")) {
        surveyRequests++;
        if (env.SURVEY === "off") return r.abort();
        if (paused) {
          held.push(r);
          return;
        }
      }
      if (env.RELIEF === "off" && url.pathname.includes("/street/landscape-"))
        return r.abort();
      return r.continue();
    });
    await p.goto(base + "#drive");
    const ride = (name) => p.locator('[data-ride="' + name + '"]');
    const custom = JSON.parse(env.TRIPS || "{}")[id[0]];
    if (custom) {
      await ride("custom").click();
      for (const [i, place] of custom.entries()) {
        await ride("point").nth(i).click();
        await p.fill("#rideSearch", place);
        const button = p
          .locator("#rideMatches button")
          .filter({ hasText: /^\d{2}\.\d+, ?1\d{2}\.\d+$/.test(place) ? "座標" : place })
          .first();
        await button.click();
        console.log("Selected", i, await ride("point").nth(i).innerText());
      }
    } else if (id[0] !== "0") await ride("example").nth(+id[0]).click();
    if (id[1] === "w") await ride("walk").click();
    if (custom) {
      // A walk need not have a valid car route (e.g. a pedestrian path).
      await p.waitForFunction(() => document.querySelector("#rideSummary") &&
        !document.querySelector("#rideSummary .loading-spinner"));
      assert.ok(await ride("start").isEnabled(), await p.locator("#rideSummary").innerText());
    }
    await ride("start").click();
    await p.waitForSelector("#rideScreen.arrived,#rideMessage:not(:empty)");
    assert.equal(await p.locator("#rideMessage").innerText(), "");
    console.log("First paint", id);
    const f = await (
      await p.locator("#rideFrame").elementHandle()
    ).contentFrame();
    await f.evaluate((hud) => {
      const e = (id) => document.getElementById(id);
      if (!window.__galleryPaused && e("play").textContent === "一時停止") {
        window.__galleryPaused = true;
        e("play").click();
      }
      if (e("play").textContent === "再び") {
        e("seek").value = "0";
        e("seek").dispatchEvent(new Event("input"));
      }
      if (e("tour").classList.contains("panorama") === hud)
        e("panorama").click();
    }, Boolean(env.HUD));
    await f.waitForFunction(
      () => document.querySelector("#play").textContent === "再生",
    );
    if (env.GUIDE === "off") assert.ok(skippedGuide > 0);
    if (env.TILES === "off") assert.ok(failedTiles > 0);
    const first = await f.evaluate(() => {
      const d = document.querySelector("#world canvas").dataset;
      return { tiles: +d.tiles, errors: +d.mapErrors, ready: d.mapReady };
    });
    console.log("Ground on arrival", id, first);
    if (env.TILES === "required") {
      assert.ok(first.tiles > 0 && first.errors === 0);
    }
    if (env.AERIAL) {
      await f.evaluate(() => document.querySelector("#view").click());
      await f.waitForFunction(
        () => document.querySelector("#view").textContent === "目線",
      );
      await p.waitForTimeout(1300);
    }
    // Inspect a facade from a second bearing without reloading the route.
    // Multi-view captures use immediate recentring to avoid mixing a
    // return animation with the next fixed stop.
    const eyeShift = Number(env.TILT || 0);
    assert.ok(Number.isSafeInteger(eyeShift) && Math.abs(eyeShift) <= 8);
    const angles = (env.PAN || "0").split(",").map(Number);
    assert.ok(angles.every(Number.isSafeInteger) && angles.every(x => Math.abs(x) <= 42));
    const multi = angles.length > 1;
    if (multi) assert.ok(!env.MOTION && new Set(angles).size === angles.length);
    const views = angles.flatMap(pan =>
      (env.WEATHER || "sun").split(",").map(weather => ({ pan, weather })),
    );
    for (const pos of stops.split(",")) {
      for (const { weather, pan } of views) {
        const turn = multi && pan ? (pan > 0 ? "-left" : "-right") + Math.abs(pan) : "";
        const name = id + "-" + pos + turn + "-" + weather;
        if (weather === "rain") rainChosen = true;
        await f.evaluate(
          ({ pos, weather, pan, multi, eyeShift }) => {
            const e = (id) => document.getElementById(id);
            e("weather").value = /^\d{4}$/.test(weather)?"sun":weather;
            e("weather").dispatchEvent(new Event("change"));
            e("seek").value = pos;
            e("seek").dispatchEvent(new Event("input"));
            if (multi || pan || eyeShift) {
              e("front").click();
              const key = pan < 0 ? "ArrowRight" : "ArrowLeft";
              for (let i = 0; i < Math.abs(pan); i++)
                e("look").dispatchEvent(new KeyboardEvent("keydown", { key }));
              for (let i = 0; i < Math.abs(eyeShift); i++)
                e("look").dispatchEvent(new KeyboardEvent("keydown", {
                  key: eyeShift > 0 ? "ArrowUp" : "ArrowDown",
                }));
            }
          },
          { pos, weather, pan, multi, eyeShift },
        );
        await f.evaluate(
          () =>
            new Promise((done) => {
              let i = 0;
              function wait() {
                if (++i === 4) done();
                else requestAnimationFrame(wait);
              }
              wait();
            }),
        );
        await p
          .waitForLoadState("networkidle", { timeout: 2200 })
          .catch(() => {});
        await f.waitForFunction(
          () =>
            document.querySelector("#world canvas").dataset.mapReady ===
              "true" ||
            document.querySelector("#tour").classList.contains("pilot"),
          undefined,
          { timeout: 20000 },
        );
        if (id[0] !== "0" && env.RELIEF !== "off")
          await f.waitForFunction(() => {
            const d = document.querySelector("#world canvas").dataset;
            return +d.distantCells > 0 && +d.distantSamples > 0;
          });
        if (holdColour) {
          assert.ok(delayedColour.length > 0);
          assert.equal(await f.evaluate(() => document.querySelector("#world canvas").dataset.groundColour), "none");
          holdColour = false;
          await Promise.all(delayedColour.map(r => r.continue()));
        }
        if (env.TONE) {
          assert.ok(colourRequests > 0, "loaded a regional colour atlas");
          await f.waitForFunction(source =>
            document.querySelector("#world canvas").dataset.groundColour === source,
            env.TONE === "hold" ? "region" : env.TONE);
          if (env.TONE === "hold" || env.TONE === "region") assert.equal(coarseRequests, 0);
          if (env.TONE === "local") assert.ok(coarseRequests > 0);
        }
        if (holdCabins) {
          assert.equal(lateCabins.length, 1);
          assert.equal(await f.evaluate(() => document.querySelector("#world canvas").dataset.cabins), "off");
          await p.screenshot({ path: dir + "/" + name + "-held.jpg", quality: 95 });
          holdCabins = false;
          await lateCabins[0].continue();
          await f.waitForFunction(() => parseInt(document.querySelector("#world canvas").dataset.cabins) > 0);
        }
        if (holdShore) {
          await f.waitForFunction(() => +document.querySelector("#world canvas").dataset.shore > 0);
          assert.equal(delayedShore.length, 1);
          assert.ok(await f.evaluate(() => {
            const d = document.querySelector("#world canvas").dataset;
            return +d.shoreSand + +d.shoreHard + +d.shoreRock === 0;
          }));
          holdShore = false;
          await delayedShore[0].continue();
        }
        if (env.SHORE && env.SHORE !== "off")
          await f.waitForFunction((kind) => {
            const d = document.querySelector("#world canvas").dataset;
            return kind === "rock" ? +d.shoreRock > 0 :
              kind === "bank" ? +d.shoreHard > 0 : +d.shoreSand > 0;
          }, env.SHORE);
        if (waitForRoofs) {
          assert.ok(pendingRoofs.length > 0);
          assert.equal(await f.evaluate(() =>
            +document.querySelector("#world canvas").dataset.roofPhoto), 0);
          waitForRoofs = false;
          await Promise.all(pendingRoofs.map(r => r.continue()));
        }
        if (env.ROOFS && env.ROOFS !== "off")
          await f.waitForFunction((property) =>
            +document.querySelector("#world canvas").dataset[property] > 0,
            env.ROOFS === "mapped" ? "roofMapped" :
              env.ROOFS === "estimated" ? "roofEstimated" : "roofPhoto");
        if (paused) {
          assert.ok(
            held.length > 0,
            "an optional building request is still pending after first paint",
          );
          assert.equal(
            await f.evaluate(
              () =>
                +document.querySelector("#world canvas").dataset
                  .regionalBuildings,
            ),
            0,
          );
          paused = false;
          await Promise.all(held.map((r) => r.continue()));
        }
        if (env.SURVEY === "hold" || env.SURVEY === "required")
          await f.waitForFunction(
            () =>
              +document.querySelector("#world canvas").dataset
                .regionalBuildings > 0,
          );
        if (env.FIXTURES === "required")
          await f.waitForFunction(
            () => {
              const d = document.querySelector("#world canvas").dataset;
              return +d.drinkCabinets + +d.parkSeats + +d.mailBoxes > 0;
            }, undefined, { timeout: 15000 },
          );
        if (env.SKY === "required")
          await f.waitForFunction(
            (depth) => +document.querySelector("#world canvas").dataset.skySites > 0 &&
              window.__sky?.depth === depth,
            weather === "night" || weather === "sunset" ? 24 : 14,
            { timeout: 22000 },
          );
        if (env.BOARDS === "required")
          await f.waitForFunction(
            () => document.querySelector("#world canvas").dataset.stopPaint === "1",
            undefined,
            { timeout: 22000 },
          );
        if (env.CROWNS === "required")
          await f.waitForFunction(
            () =>
              +document.querySelector("#world canvas").dataset.crownAnchors > 0,
            undefined,
            { timeout: 12000 },
          );
        if (env.SETTLED === "required") {
          await f.waitForFunction(
            () => document.querySelector("#world canvas").dataset.streetSettled === "true",
            undefined, { timeout: 60000 },
          );
        }
        if (asLocalTime(weather)) {
          assert.ok(env.SOLAR_DATE, "Set SOLAR_DATE for an HHMM sample");
          await setSun(f, env.SOLAR_DATE, asLocalTime(weather));
        }
        if (env.CLOUDS === "check") {
          await f.waitForFunction(
            (key) => window.__clouds?.["envMap/" + key] && window.__clouds["map/" + key],
            weather === "rain" ? "overcast" : "sky",
            { timeout: 18000 },
          );
        }
        if (env.SKY_JOBS)
          await f.waitForFunction(
            () => window.__skyJobs.samples.length === window.__skyJobs.completed,
            undefined, { timeout: 60000 },
          );
        const data = await f.evaluate(() => ({
          skyJobs: window.__skyJobs,
          address: document.querySelector("#guideAddress").textContent,
          note: document.querySelector("#guideNote").textContent,
          clipped: ["#guideAddress", "#guideNote"].filter((id) => {
            const e = document.querySelector(id);
            return e.scrollWidth > e.clientWidth + 1;
          }),
          heading: document.querySelector("#tripCompass").textContent,
          station: document.querySelector("#seek").value,
          eye: window.__strollEye,
          sky: window.__sky,
          atmosphere: window.__weather,
          clouds: window.__clouds,
          stats: { ...document.querySelector("#world canvas").dataset },
        }));
        const sample = { name, engine: engine.name(), width, height, ...data };
        if (env.STORES) {
          const { storeSigns, storeEvidence } = data.stats;
          const [exact, overlap, point, parapet] = storeEvidence.split("/").map(Number);
          const signs = storeSigns.split(/[,| ]+/).filter(Boolean)
            .reduce((n,k)=>n+Number(k.match(/\d+$/)?.[0]),0);
          assert.equal(signs,exact+overlap+point, name+" duplicate frontage");
          assert.ok(parapet<=exact && signs<=18);
          if (env.MAPPED) assert.ok(+data.stats.mappedDoors>0, name+" no matched entrance");
          if(data.stats.storeLights!==undefined) {
            assert.ok(+data.stats.storeLights<=3*signs);
            assert.ok(+data.stats.mappedDoors<=signs);
          }
          if (data.stats.projectingSigns !== undefined) {
            const side=+data.stats.projectingSigns, elevated=+data.stats.highSigns;
            assert.ok(side>=0 && side<=signs-parapet && elevated>=0 && elevated<=parapet);
            if (env.SIGNAGE==="sleeve") assert.ok(side>0,name+" missing blade sign");
            if (env.SIGNAGE==="high") assert.ok(elevated>0,name+" missing wall sign");
            if (env.SIGNAGE==="required") assert.ok(side+elevated>0,name+" missing shop signage");
            console.log("Shop signs",name,side,elevated);
          } else if (env.SIGNAGE) assert.fail(name+" missing sign counts");
          if(env.STORES!=="observe") {
            assert.ok(signs>0 && data.sky.storePrograms>0, name+" shop shader");
            if(env.STORES!=="signs"){
              assert.equal(stock,1);
              assert.equal(data.sky.storeImages>0, env.STORES!=="off", name+" shelf texture");
            }
          }
          console.log("Stores",name,storeSigns,storeEvidence,stock,data.sky.storePrograms,data.sky.storeImages);
        }
        if (env.ACTORS) {
          const n=+data.stats.reflectedActors;
          assert.ok(Number.isInteger(n) && n>=0 && n<=6,name+" actor budget");
          if (env.ACTORS==="required") {
            assert.ok(n>0 && data.sky.actorPrograms>0 && data.sky.actorPoses>0,
              name+" missing actor poses "+JSON.stringify(data.sky));
            assert.equal(data.sky.actorCount,n,name+" active poses");
            if(env.GROVE==="off") assert.equal(data.sky.actorImages,0);
            else assert.ok(data.sky.actorImages>0,name+" actor texture not uploaded");
          }
          console.log("Actors",name,n,data.sky.actorPoses,data.sky.actorCount,data.sky.actorImages);
        }
        if (env.MIRRORS) {
          const { mirrorWalls, mirrorLinks, mirrorDropped } = data.stats;
          if(env.MIRRORS==="required"){
            assert.ok(+mirrorWalls > 0, name+" missing building edges");
            assert.equal(+mirrorDropped,0,name+" overflow in local wall index");
            assert.ok(data.sky.mirrorPrograms > 0 && data.sky.mirrorUpdates > 0 &&
              data.sky.mirrorCells > 0,name+" mirror index not bound "+JSON.stringify(data.sky));
          }
          console.log("Mirrors", name, mirrorWalls, mirrorLinks, mirrorDropped);
        }
        if (env.SHEETS) {
          const n=env.SHEETS === "off"?-16:16;
          assert.equal(sheets,1);
          assert.equal(+sample.stats.sheetLayers,n,name+" surface decode");
          if(env.SKY === "required"){
            assert.ok(data.sky.sheetPrograms>0);
            assert.equal(data.sky.sheetLayers,Math.max(0,n),name+" surface upload");
            console.log("Sheets",name,n,data.sky.samplers,data.sky.sheetPrograms);
          }
        }
        if (env.STRUCTURES) {
          const numbers = sample.stats.structures.split("/").map(Number);
          assert.equal(numbers.length, 5);
          assert.ok(numbers.every(n => Number.isInteger(n) && n >= 0));
          const [total, film, tank, inferredBays, assumedUse] = numbers;
          console.log("Uses", name, sample.stats.structures);
          assert.ok(total >= film + tank && film >= inferredBays && inferredBays >= assumedUse);
          if (env.STRUCTURES === "required") assert.ok(total > 0, name + " no tagged shells");
          if (env.STRUCTURES === "tank") assert.ok(tank > 0, name + " no storage tanks");
          if (env.STRUCTURES === "horticulture") assert.ok(film > 0, name + " no greenhouse");
          if (env.STRUCTURES === "inference") assert.ok(assumedUse > 0, name + " no inferred use");
        }
        if(env.LOTS || env.FLEET) {
          console.log("Lots",name,lots,fleet,sample.stats.lotPlans,sample.stats.parked,sample.stats.parkBackground);
          assert.equal(lots,1);
          assert.equal(sample.stats.lotPlans, env.LOTS==="off"?"base":"ready");
          assert.equal(fleet,env.LOTS==="off"?0:1);
          if(env.FLEET==="required")assert.ok(+sample.stats.parkBackground>0, name+" no distant cars");
          if(env.FLEET==="off" || env.LOTS==="off")assert.equal(+sample.stats.parkBackground,0);
          assert.ok(+sample.stats.parkBackground<=(width<800?12:24));
        }
        if (env.CABINS) {
          console.log("Cabins", name, cabinRequests, sample.stats.cabins);
          assert.equal(cabinRequests, 1);
          if (env.CABINS === "off") assert.equal(sample.stats.cabins, "off");
          if (env.CABINS === "required") assert.ok(parseInt(sample.stats.cabins) > 0, name+" no visible driver");
        }
        if (env.OPAQUE) {
          sample.buffer = await f.evaluate(() => {
            const gl = document.querySelector("#world canvas").getContext("webgl2");
            const { alpha, antialias } = gl.getContextAttributes();
            return { alpha, antialias, samples: gl.getParameter(gl.SAMPLES) };
          });
          assert.equal(sample.buffer.alpha, false, name + " leaks the page colour");
        }
        if (env.CLOUDS) {
          console.log("Lighting", name, cloudRequests, sample.clouds);
          const wet = weather === "rain";
          if (wet) assert.ok(cloudRequests >= 2);
          if (!rainChosen) assert.equal(cloudRequests, 0);
          if (env.CLOUDS === "check") {
            const kind = wet ? "overcast" : "sky";
            for (const slot of ["envMap", "map"])
              assert.ok(sample.clouds[slot+"/"+kind] > 0, name+" "+slot);
            for (const slot of Object.keys(sample.clouds)) {
              if (slot.includes("/")) assert.ok(slot.endsWith("/"+kind), name+" retained "+slot);
            }
            const glass = wet && id[1] === "c" && env.HUD && !pan && !env.AERIAL;
            const copies = sample.clouds.copies || 0;
            if (!glass || +data.stats.shelter >= 0.86) assert.equal(copies, 0, name + " stray glass");
            else if (+data.stats.shelter < 0.75) assert.equal(copies, 1, name + " glass");
            else assert.ok(copies <= 1, name + " portal glass");
          }
        }
        if (env.SHELTER)
          console.log("Portals", name, sample.stats.shelter, sample.atmosphere);
        if (env.SKY === "required") {
          assert.ok(
            data.sky.updates && data.sky.programs,
            JSON.stringify(data.sky),
          );
          assert.ok(data.sky.samplers <= 16, JSON.stringify(data.sky));
          if (env.KEYLIGHT) {
            const key = +sample.stats.spotShadow;
            const pool = +sample.stats.litPools;
            assert.equal(key > 0, weather === "night" && pool > 0, name+" lamp pass");
            assert.ok(!key || (key<=768 && !+sample.stats.shadowWidth), name+" shadow budget");
            if (env.KEYLIGHT === "required" && weather === "night") assert.ok(key > 0, name + " no active light");
          }
          const afterDark = weather === "night" || weather === "sunset";
          assert.equal(data.sky.depth, afterDark ? 24 : 14, name + " field depth");
          if (!afterDark) {
            assert.equal(+sample.stats.windowSources, 0, name + " no daylight room spill");
            assert.equal(data.sky.irradiated, 0);
          } else if (env.PORCH === "required") {
            assert.ok(+sample.stats.windowSources > 0, name + " windows");
            assert.ok(data.sky.irradiated > 0, name + " missing irradiance");
            assert.ok(+sample.stats.litEntries <= +sample.stats.litPools && +sample.stats.litPools <= 2);
            console.log("Room spill", name, sample.stats.windowSources, data.sky.irradiated);
          }
        }
        await p.screenshot({ path: dir + "/" + name + ".jpg", quality: 94 });
        if (env.SOLAR_UI) {
          assert.ok(env.HUD,"SOLAR_UI needs visible controls");
          await exerciseSun(f,p,dir+"/"+name);
        }
        if (env.STROLL) {
          assert.ok(
            env.HUD && !env.AERIAL,
            "stroll needs visible, ground-level controls",
          );
          sample.stroll = await traceStroll(
            f,
            p,
            +env.STROLL,
            dir + "/" + name + "-stroll.jpg",
            env.MOVE,
          );
        }
        if (env.MEASURE) {
          // Identical stationary camera at every sample. Exclude the first
          // two redraws; report the actual software/direct GL environment.
          sample.work = await f.evaluate(
            async (count) => {
              const seek = document.querySelector("#seek");
              const canvas = document.querySelector("#world canvas");
              const gl = canvas.getContext("webgl2");
              const ext = gl.getExtension("WEBGL_debug_renderer_info");
              const chip = ext
                ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
                : "WebGL 2";
              const w = window.__workload;
              const frames = [];
              let prev = await new Promise(requestAnimationFrame);
              for (let i = -2; i < count; i++) {
                w.draws = w.triangles = 0;
                seek.dispatchEvent(new Event("input"));
                const now = await new Promise(requestAnimationFrame);
                if (i >= 0) frames.push({ ...w, dt: +(now - prev).toFixed(1) });
                prev = now;
              }
              const median = (k) =>
                frames.map((f) => f[k]).sort((a, b) => a - b)[
                  Math.floor(frames.length / 2)
                ];
              return {
                chip,
                buffer: [canvas.width, canvas.height],
                frames,
                ms: median("dt"),
                draws: median("draws"),
                triangles: median("triangles"),
              };
            },
            Math.max(3, +env.MEASURE || 7),
          );
          console.log(
            "Measured",
            sample.work.chip,
            sample.work.ms,
            sample.work.draws,
            sample.work.triangles,
          );
          assert.ok(sample.work.draws > 0 && sample.work.triangles > 0);
        }
        results.push(sample);
        if (env.GROVE === "empty")
          assert.equal(
            +sample.stats.reflectedTrees,
            0,
            "street with no tree instances",
          );
        if (env.GROVE === "off" || env.GROVE === "required") {
          assert.ok(groveRequests > 0, "window grove request");
          if (env.GROVE === "required")
            assert.ok(
              +sample.stats.reflectedTrees > 0,
              "actual street tree placements",
            );
        }
        if (env.PORCH) {
          const pools = +sample.stats.entryLights;
          assert.ok(Number.isInteger(pools) && pools >= 0);
          if (env.PORCH === "required") assert.ok(pools > 0, "no estimated lobbies in contact field");
        }
        if (env.GALLERY) {
          const { galleryStoreys, splitUnits, deckUnits, galleryPots, unitPass } =
            sample.stats;
          assert.ok(+galleryStoreys >= 0 && +galleryPots >= 0);
          assert.ok(+galleryPots <= (width < 800 ? 10 : 19));
          assert.ok(+deckUnits >= 0 && +deckUnits <= +splitUnits && +splitUnits <= 66);
          if (env.GALLERY === "near") {
            assert.ok(+galleryStoreys > 0 && +splitUnits > 0, "submitted housing and service batch");
            assert.equal(unitPass, "1");
          }
        }
        if (env.SKY === "off") assert.equal(+sample.stats.skySites, 0);
        if (env.SPRAYS) {
          const hedges = +sample.stats.hedgeSprays;
          const patches = +sample.stats.parkSprays;
          assert.ok(hedges >= 0 && hedges <= (width < 800 ? 170 : 270));
          assert.ok(patches >= 0 && patches <= (width < 800 ? 74 : 124));
          if (env.SPRAYS === "required")
            assert.ok(hedges + patches > 0, "a live understory at this stop");
        }
        if (env.AVENUE) {
          const nodes = +sample.stats.mappedTrees,
            rows = +sample.stats.rowTrees,
            nearby = +sample.stats.avenueModels;
          assert.ok(
            nodes >= 0 && rows >= 0 && nodes + rows <= (width < 800 ? 96 : 156),
          );
          assert.ok(
            nearby >= 0 &&
              nearby <= nodes + rows &&
              nearby <= (width < 800 ? 8 : 12),
          );
          if (env.AVENUE === "required") {
            assert.ok(nearby > 0, "mapped tree GLBs at this station");
            assert.ok(
              rows + nodes > nearby,
              "mapped trees outside the full geometry budget",
            );
          }
        }
        if (env.SURVEY_LIGHTS) {
          const { surveyLamps, alignedLamps, pathLamps } = sample.stats;
          assert.ok(+pathLamps >= 0 && +pathLamps <= +alignedLamps);
          assert.ok(+alignedLamps <= +surveyLamps && +surveyLamps <= 12);
          if (env.SURVEY_LIGHTS === "required")
            assert.ok(+alignedLamps > 0, "no lamps following mapped paths");
          console.log("Street lights", name, +surveyLamps, "aligned", +alignedLamps, "paths", +pathLamps);
        }
        if (env.YARDS) {
          const { yardCrowns, yardCrownPages, parkCrowns, crownAnchors, canopy } = sample.stats;
          const total = +yardCrowns + +parkCrowns;
          assert.ok(+yardCrowns >= 0 && total <= +crownAnchors && total <= +canopy);
          assert.ok(+yardCrownPages <= 4 && +yardCrownPages <= yardPages);
          if (env.YARDS === "no-plots" || env.CROWNS === "off") {
            assert.equal(sample.stats.yardMasks, "false");
            assert.equal(yardPages, 0);
            assert.equal(+yardCrowns, 0);
          }
          if (env.YARDS === "required")
            assert.ok(+yardCrowns > 0 && +yardCrownPages > 0, "no supported settlement crowns here");
          if (env.YARDS === "off" || env.CROWNS === "off") {
            assert.equal(+yardCrowns, 0);
            assert.equal(+yardCrownPages, 0);
          }
          console.log("Settlement crowns", name, +yardCrowns, "of", +crownAnchors, "fine pages", +yardCrownPages);
        }
        if (env.PARK_PEAKS) {
          const { parkCrowns, parkCrownPages, crownAnchors, canopy } = sample.stats;
          assert.ok(+parkCrowns >= 0 && +parkCrowns <= +crownAnchors && +parkCrowns <= +canopy);
          assert.ok(+parkCrownPages <= 4 && +parkCrownPages <= parkPages);
          if (env.PARK_PEAKS === "required") {
            assert.ok(+parkCrowns > 0 && +parkCrownPages > 0, "no fine CHM anchors placed");
          }
          if (env.PARK_PEAKS === "off") {
            assert.equal(+parkCrowns, 0);
            assert.equal(+parkCrownPages, 0);
          }
          console.log("Park peaks", name, +parkCrowns, "of", +crownAnchors, "fine pages", +parkCrownPages);
        }
        if (env.CROWNS) {
          const n = +sample.stats.crownHeights,
            anchored = +sample.stats.crownAnchors;
          assert.ok(
            anchored >= 0 && anchored <= n && n <= +sample.stats.canopy,
          );
          if (env.CROWNS === "off") {
            assert.equal(n, 0);
            assert.equal(+sample.stats.greenSites, 0);
          }
        }
        if (env.BOARDS) {
          const { stopBoards, stopPaint, stopShift } = sample.stats;
          assert.ok(+stopBoards >= 0 && +stopBoards <= 6);
          assert.ok(+stopShift >= 0 && +stopShift <= 1.45);
          if (env.BOARDS === "required") {
            assert.ok(+stopBoards > 0, "no mapped stop in the scenery");
            assert.equal(stopPaint, "1", "name panel did not reach the colour pass");
          }
          if (env.BOARDS === "empty") assert.equal(+stopBoards, 0);
        }
        if (env.SUPPORTS) {
          const {
            mappedSupports,
            openFrames,
            hardware,
            taggedTowers,
            taggedPoles,
          } = sample.stats;
          assert.ok(+mappedSupports >= +taggedTowers + +taggedPoles);
          assert.ok(+openFrames <= +taggedTowers);
          assert.ok(+hardware <= +mappedSupports);
          if (env.SUPPORTS === "off") assert.equal(+mappedSupports, 0);
          if (env.SUPPORTS === "poles")
            assert.ok(+taggedPoles > 0 && +hardware > 0);
          if (env.SUPPORTS === "towers") assert.ok(+openFrames > 0);
        }
        if (env.EMITTERS) {
          const { treeBeds, litPools, litSources } = sample.stats;
          assert.ok(+treeBeds >= 0 && +treeBeds <= 28);
          assert.ok(
            +litPools >= 0 &&
              +litPools <= 2 &&
              +litSources >= 0 &&
              +litSources <= 120,
          );
          if (weather !== "night" || env.AERIAL)
            assert.equal(+litPools + +litSources, 0);
          if (env.EMITTERS === "required") {
            assert.ok(+treeBeds > 0, "rendered planting beds at this station");
            if (weather === "night" && !env.AERIAL) {
              assert.ok(
                +litPools > 0,
                "receivers in at least one actual lamp pool",
              );
              assert.ok(+litSources > 0, "local lights in the glow pass");
            }
          }
        }
        writeFileSync(dir + "/stations.json", JSON.stringify(results, null, 2));
        console.log(
          name,
          data.address,
          data.heading,
          data.stats.streetTriangles,
          data.stats.mapErrors,
        );
        if (env.COURTS === "required") {
          assert.ok(+data.stats.entryScreens > 0);
          assert.ok(+data.stats.entryBeds >= +data.stats.entryScreens);
          assert.ok(+data.stats.entryScreens <= (width < 800 ? 3 : 6));
          assert.ok(+data.stats.entryBeds <= (width < 800 ? 9 : 18));
        }
        if (env.FIELDS === "off") {
          assert.ok(fieldRequests >= 5);
          assert.equal(+data.stats.bladeGroups, 0);
        }
        if (env.FIELDS === "required") {
          assert.ok(
            +data.stats.bladeGroups > 0,
            "3D grass models were used near observer",
          );
        }
        if (env.FIXTURES === "off" || env.FIXTURES === "required") {
          const s = data.stats;
          assert.ok(fixtureRequests > 0);
          assert.equal(+s.drinkCabinets + +s.parkSeats + +s.mailBoxes > 0,
            env.FIXTURES === "required");
          if (env.FIXTURES === "off") assert.equal(+s.furnitureCandidates, 0);
        }
        if (env.SHORE) {
          assert.equal(shoreRequests, 1);
          assert.ok(+sample.stats.shore > 0);
          if (env.SHORE === "off")
            for (const key of ["shoreSand", "shoreRock", "shoreHard"])
              assert.equal(+sample.stats[key], 0);
        }
        if (env.CONTACTS === "required")
          assert.ok(+data.stats.landContacts > 0, "prop placement reads terrain triangles");
        if (env.ROOFS === "off") {
          assert.ok(roofRequests > 0);
          for (const k of ["roofPhoto", "roofMapped", "roofEstimated"])
            assert.equal(+data.stats[k], 0);
        }
        if (env.SURVEY === "off") {
          assert.ok(surveyRequests > 0);
          assert.equal(+data.stats.regionalBuildings, 0);
        }
        if (env.RELIEF === "off") assert.equal(+data.stats.distantCells, 0);
        if (env.SHELTER === 'check') checkWeather(sample, !!env.AERIAL);
        assert.equal(data.station, pos);
        assert.deepEqual(errors, []);
      }
    }
    if (env.TERRAIN_TRIAL) {
      console.log("Terrain trial", heights);
      const blocked = env.TERRAIN_TRIAL.split(",");
      if (env.TERRAIN_TRIAL === "outside") {
        assert.equal(heights.source, "fallback");
        assert.equal(heights.f1, 0);
        assert.equal(heights.recovered, false);
      } else {
        assert.equal(heights.source, "active");
        assert.ok(heights.f1 > 0);
        assert.equal(heights.recovered, blocked.includes("f1"));
        if (env.TERRAIN_PROFILE) assert.equal(heights.b2, 0);
      }
    }
    if (env.GLASS) {
      assert.ok(env.HUD && !env.AERIAL && !env.PAN && id[1] === "c");
      const { checkWindscreen } = await import("./cloud-probe.mjs");
      await checkWindscreen(p, f);
      assert.deepEqual(errors, []);
    }
    await p.close();
  }
} finally {
  await browser.close();
}
