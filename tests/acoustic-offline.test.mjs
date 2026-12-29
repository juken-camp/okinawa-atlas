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

test("ブラウザ内で遮蔽、左右の反射、坑内、上空、停止を波形で検査", {
  skip: !engine && "AUDIO_ENGINE=chromium または webkit を指定",
}, async () => {
  assert.ok(["webkit", "chromium"].includes(engine));
  const { chromium, webkit } = await import("playwright");
  const browser = await (engine === "webkit" ? webkit : chromium).launch(
    engine === "chromium" ? {
      executablePath: process.env.CHROME,
      args: ["--disable-gpu", "--disable-dev-shm-usage"],
    } : { executablePath: webkit.executablePath() },
  );
  try {
    const page = await browser.newPage();
    const mixer = moduleURL(source("ambience.ts").replace(
      "./street-acoustics.ts", moduleURL(source("street-acoustics.ts")),
    ));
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
      const base = await render({});
      const car = await render({ traffic });
      const bridge = await render({ traffic: high });
      const tyre = await render(drive);
      const step = [[0.42, { metres: 1, seconds: 0.42 }]];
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
        car: difference(car, base),
        behind: difference(await render({ traffic, walls }), base),
        highCar: difference(await render({ traffic: high, walls }), bridge),
        bridge: difference(bridge, base),
        surf: difference(await render({ shore }), base),
        shelteredSurf: difference(await render({ shore, walls }), base),
        right: difference(await render({ ...drive, walls }), tyre),
        film: difference(await render({ ...drive, walls: film }), tyre),
        left: difference(await render({ ...drive, walls, yaw: Math.PI }), tyre),
        foot: difference(await render({ walls }, step), await render({}, step)),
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
    for (const [open, screened] of [
      [data.car, data.behind], [data.surf, data.shelteredSurf],
    ]) {
      assert.ok(screened.rms > 0 && screened.rms < open.rms * 0.6);
      assert.ok(screened.brightness < open.brightness);
    }
    assert.ok(data.bridge.rms > 0 && data.bridge.rms < data.car.rms);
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
