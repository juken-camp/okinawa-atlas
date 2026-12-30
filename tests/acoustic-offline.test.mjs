// Optional PCM integration test. No site, media files, network or speakers.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const engine = process.env.AUDIO_ENGINE;
const source = (name) => stripTypeScriptTypes(
  readFileSync(new URL("../drive/" + name, import.meta.url), "utf8"),
);
const moduleURL = (text) =>
  "data:text/javascript;base64," + Buffer.from(text).toString("base64");

test("樹林・公園・時刻による違い、遮蔽、左右の反射、坑内、上空、停止をブラウザの波形で検査", {
  skip: !engine && "AUDIO_ENGINE=chromium または webkit を指定",
}, async () => {
  assert.ok(["webkit", "chromium"].includes(engine));
  const { chromium, webkit } = await import("playwright");
  const browser = await (engine === "webkit" ? webkit : chromium).launch(
    engine === "chromium" ? {
      executablePath: process.env.CHROME,
      args: ["--disable-gpu", "--disable-webgl", "--disable-dev-shm-usage"],
    } : { executablePath: webkit.executablePath() },
  );
  try {
    const page = await browser.newPage({ offline: true });
    const walls = moduleURL(source("street-acoustics.ts"));
    const outdoors = moduleURL(source("outdoor-sound.ts").replace("./street-acoustics.ts", walls));
    const travel = moduleURL(source("travel-sound.ts"));
    const mixer = moduleURL(source("ambience.ts")
      .replace("./travel-sound.ts", travel)
      .replace("./street-acoustics.ts", walls)
      .replace("./outdoor-sound.ts", outdoors));
    const data = await page.evaluate(async (url) => {
      const { streetMixer } = await import(url);
      const rate = 24000;
      const camera = { x: 0, y: 1.65, z: 0 };
      const walls = {
        origin: { x: 0, y: 0, z: 0 },
        faces: new Float32Array([4, 8, 0, -16, 0, 6, 257, 0]),
      };
      const film = { ...walls, faces: walls.faces.slice() };
      film.faces[7] = -1;
      const traffic = [{ x: 9, y: 0, z: 0, id: 0, speed: 7.5 }];
      const shore = { x: 25, z: 1 };
      const high = [{ ...traffic[0], y: 20 }];
      const drive = { walk: false, speed: 64, wet: true };
      let peak = 0;
      async function render(patch, changes = []) {
        const c = new OfflineAudioContext(2, rate * 1.2, rate);
        // Replay identical random sources. Subtracting the runs isolates
        // the change in the actual stereo samples after the compressor.
        const random = Math.random;
        let seed = 278;
        Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
        const mix = streetMixer(c);
        Math.random = random;
        const state = {
          camera, walk: true, speed: 4.8, moving: true,
          seconds: 0, metres: 0, yaw: 0, lift: 0, wet: false, ...patch,
        };
        mix(state);
        const waits = changes.map(([t]) => c.suspend(t));
        const result = c.startRendering();
        for (let i = 0; i < waits.length; i++) {
          await waits[i];
          mix(Object.assign(state, changes[i][1]));
          await c.resume();
        }
        const output = await result;
        const channels = [output.getChannelData(0), output.getChannelData(1)];
        for (const channel of channels)
          for (const v of channel) peak = Math.max(peak, Math.abs(v));
        return channels;
      }
      function difference(a, b, start = 0.35, end = 1.1) {
        const n = Math.round(rate * start), last = Math.round(rate * end);
        let energy = 0, variation = 0;
        const side = a.map((samples, j) => {
          let power = 0, previous = 0;
          for (let i = n; i < last; i++) {
            const value = samples[i] - (b?.[j][i] ?? 0);
            power += value * value;
            if (i > n) variation += (value - previous) ** 2;
            previous = value;
          }
          energy += power;
          return Math.sqrt(power / (last - n));
        });
        return {
          side, rms: Math.sqrt(energy / (2 * (last - n))),
          brightness: energy && Math.sqrt(variation / energy),
        };
      }
      // Inspect the actual heel attacks after the compressor. An identical
      // stationary trace cancels air noise at each audio render quantum.
      const ticks = Array.from({ length: 34 }, (_, i) => (i + 1) / 30);
      const still = await render({ speed: 12 }, ticks.map(t => [t, { seconds: t }]));
      const run = await render({ speed: 12 }, ticks.map(t => [
        t, { seconds: t, metres: t * 12 / 3.6 },
      ]));
      const contacts = Array.from({ length: 5 }, (_, i) => {
        const expected = (1.5 + 2 * i) * Math.PI * 3.6 / (12 * 8.5);
        let n = Math.floor((expected - 0.005) * rate);
        while (n / rate < expected + 0.08 &&
          Math.max(Math.abs(run[0][n] - still[0][n]), Math.abs(run[1][n] - still[1][n])) < 0.003)
          n++;
        return { dt: n / rate - expected, side: difference(run, still, n / rate, n / rate + 0.024).side };
      });
      const base = await render({});
      // Keep the original air/traffic signal identical, then subtract it
      // after rendering. The grove is on the right of the listener.
      const grove = { month: 7, vegetation: (x, z) => x > 0 && Math.abs(z) < 0.22 ? 2 : 0 };
      const open = await render(grove);
      const night = { ...grove, evening: 1 };
      const dusk = { ...grove, evening: 0.4 };
      const dark = await render(night);
      const park = { ...grove, vegetation: (x, z) => grove.vegetation(x, z) ? 4 : 0 };
      const off = [[0.31, { moving: false }]];
      const back = [...off, [0.56, { moving: true, vegetation: undefined, metres: 700 }]];
      const turn = [[0.38, { yaw: Math.PI }]];
      const move = [[0.31, { camera: { ...camera, x: -120 }, seconds: 60 }]];
      const car = await render({ traffic });
      const bridge = await render({ traffic: high });
      const tyre = await render(drive);
      // The outdoor bed stays audible above the route. Cabin noise from
      // a distant car must no longer dominate the same elevated listener.
      const overhead = { lift: 1, camera: { ...camera, y: 1.65 * 69 } };
      const highWalk = await render(overhead);
      const highDrive = await render({ ...overhead, walk: false, speed: 48 });
      const step = [[0.42, { metres: 1, seconds: 0.42 }]];
      const groundStep = await render({}, step);
      const rise = { lift: 0.2 };
      const resume = [
        [0.28, { moving: false }],
        [0.5, { moving: true, walls: undefined, metres: 813, seconds: 80 }],
      ];
      const fast = await render({ ...drive, walls }, [
        [0.2, { yaw: Math.PI, seconds: 12, metres: 213 }],
        [0.4, { walls: undefined, seconds: 24, metres: 427 }],
        [0.55, { shelter: 1, seconds: 300, metres: 5333 }],
        [0.7, { moving: false }],
      ]);
      return {
        contacts,
        breeze: difference(base),
        shoe: difference(groundStep, base),
        raisedShoe: difference(await render(rise, step), await render(rise)),
        highAir: difference(highWalk, null, 0.7),
        highVehicle: difference(highDrive, highWalk, 0.7),
        grove: difference(open, base),
        city: difference(await render({ vegetation: () => 0 }), base),
        park: difference(await render(park), base),
        dusk: difference(await render(dusk), open),
        dark: difference(dark, open),
        winter: difference(await render({ ...night, month: 1 }), dark),
        rainGrove: difference(await render({ ...grove, wet: true }), await render({ wet: true })),
        carGrove: difference(await render({ ...grove, walk: false }), await render({ walk: false })),
        wallGrove: difference(await render({ ...grove, walls }), base),
        leftGrove: difference(await render(grove, turn), await render({}, turn), 0.62),
        roofGrove: difference(await render({ ...grove, shelter: 1 }), await render({ shelter: 1 })),
        airGrove: difference(await render({ ...grove, lift: 1 }), await render({ lift: 1 })),
        stopGrove: difference(await render(grove, off), null, 0.87),
        backGrove: difference(await render(grove, back), await render({}, back), 0.77),
        seekGrove: difference(await render(grove, move), await render({}, move), 0.78),
        car: difference(car, base),
        behind: difference(await render({ traffic, walls }), base),
        highCar: difference(await render({ traffic: high, walls }), bridge),
        bridge: difference(bridge, base),
        surf: difference(await render({ shore }), base),
        shelteredSurf: difference(await render({ shore, walls }), base),
        right: difference(await render({ ...drive, walls }), tyre),
        film: difference(await render({ ...drive, walls: film }), tyre),
        left: difference(await render({ ...drive, walls, yaw: Math.PI }), tyre),
        foot: difference(await render({ walls }, step), groundStep),
        resumed: difference(await render({ ...drive, walls }, resume),
          await render(drive, resume), 0.65, 1.15),
        sprint: difference(await render({ walls }, [
          ...step, [0.46, { metres: 10 }], [0.49, { metres: 20 }],
        ]), await render({ walls }, [...step, [0.46, {}], [0.49, {}]])),
        rain: difference(await render({ wet: true, walls }), await render({ wet: true })),
        tunnel: difference(await render({ ...drive, walls, shelter: 1 }),
          await render({ ...drive, shelter: 1 })),
        aerial: difference(await render({ ...drive, walls, lift: 1 }),
          await render({ ...drive, lift: 1 })),
        moving: difference(fast, null, 0.3, 0.6),
        stopped: difference(fast, null, 1, 1.15),
        peak,
      };
    }, mixer);
    console.log(engine, JSON.stringify(data));
    for (const [i, { dt, side }] of data.contacts.entries()) {
      assert.ok(dt >= -0.006 && dt < 0.055);
      assert.ok(side[i % 2] > side[1 - (i % 2)] * 1.15);
    }
    const trees = data.grove.rms;
    assert.ok(trees > 0.00005 && trees < data.breeze.rms);
    assert.ok(data.grove.side[1] > 1.4 * data.grove.side[0]);
    assert.ok(data.leftGrove.side[0] > 1.4 * data.leftGrove.side[1]);
    for (const v of [data.city, data.roofGrove, data.airGrove, data.stopGrove, data.backGrove, data.seekGrove])
      assert.ok(v.rms < 1e-6);
    for (const v of [data.park, data.carGrove, data.rainGrove, data.wallGrove])
      assert.ok(v.rms > 0 && v.rms < trees * 0.85);
    assert.ok(data.wallGrove.brightness < data.grove.brightness);
    for (const v of [data.dusk, data.dark, data.winter]) assert.ok(v.rms > trees * 0.01);
    for (const [open, screened] of [
      [data.car, data.behind], [data.surf, data.shelteredSurf],
    ]) {
      assert.ok(screened.rms > 0 && screened.rms < open.rms * 0.6);
      assert.ok(screened.brightness < open.brightness);
    }
    assert.ok(data.bridge.rms > 0 && data.bridge.rms < data.car.rms);
    assert.ok(data.raisedShoe.rms > 0 && data.raisedShoe.rms < data.shoe.rms * 0.6);
    assert.ok(data.highAir.rms > 0 && data.highVehicle.rms < data.highAir.rms * 0.5);
    for (const v of [data.rain, data.tunnel, data.aerial, data.highCar, data.resumed, data.sprint])
      assert.ok(v.rms < 1e-6);
    for (const v of [data.right, data.foot])
      assert.ok(v.side[1] > v.side[0] * 2 && v.side[0] > 0);
    assert.ok(data.film.rms > 0 && data.film.rms < data.right.rms);
    assert.ok(data.film.brightness < data.right.brightness);
    assert.ok(data.left.side[0] > data.left.side[1] * 2);
    assert.ok(data.peak > 0.001 && data.peak < 0.96);
    assert.ok(data.moving.rms > 0.0001 && data.stopped.rms < 1e-6);
  } finally {
    await browser.close();
  }
});
