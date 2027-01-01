// An ordinary seek may be drawn several times before an optional sidewalk
// arrives. Record all actual screen passes and the first image of each pose.
// This adapter runs only under SEEK_TRACE, never inside the game.
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";

export function watchSeek() {
  const samples = [],
    shots = [];
  roadProbe.visit = 1;
  roadProbe.seekLog = { samples, shots };
  roadProbe.observeSeek = (row, canvas, memory) => {
    const visit = roadProbe.visit;
    samples.push({ visit, ...row, memory: { ...memory } });
    const last = shots.at(-1);
    if (
      !last ||
      last.visit !== visit ||
      Math.hypot(...row.camera.map((v, k) => v - last.camera[k])) * 69 > 0.05
    ) {
      shots.push({
        visit,
        ...row,
        image: canvas.toDataURL("image/jpeg", 0.95),
      });
    }
  };
}

export async function visitAgain(frame, settle, dir, later, length) {
  const marks = later.split(",").filter(Boolean).map(Number);
  for (let i = 0; i <= marks.length; i++) {
    if (i) {
      const station = marks[i - 1];
      assert.ok(station >= 0 && station <= length);
      const seek = Math.round((10000 * station) / length);
      await frame.evaluate(
        ({ seek, visit }) => {
          roadProbe.visit = visit;
          const input = document.getElementById("seek");
          input.value = String(seek);
          input.dispatchEvent(new Event("input"));
        },
        { seek, visit: i + 1 },
      );
      await frame.waitForFunction(
        ({ seek, visit }) => {
          const last = roadProbe.seekLog.samples.at(-1);
          return (
            last?.visit === visit &&
            Math.abs(last.metres - (parent.ride.route.length * seek) / 10000) <
              0.001
          );
        },
        { seek, visit: i + 1 },
      );
      await settle();
    }
    // Allow pending callbacks to run without injecting a network delay.
    await frame.waitForFunction(() =>
      window.roadIO.every(
        (r) =>
          !/\/roads\/(s1|p1)\//.test(r.url) ||
          r.error ||
          r.abort ||
          (r.headers && performance.now() - r.headers >= 1400),
      ),
    );
    await frame.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
  }
  const { samples, shots, requests, timers } = await frame.evaluate(() => ({
    ...roadProbe.seekLog,
    requests: window.roadIO,
    timers: window.roadTimers,
  }));
  const views = {};
  for (const { image, ...row } of shots) {
    const key =
      "visit" +
      row.visit +
      "-" +
      samples.filter((x) => x.visit === row.visit && x.n <= row.n).length;
    writeFileSync(
      dir + "/" + key + ".jpg",
      Buffer.from(image.split(",")[1], "base64"),
    );
    views[key] = row;
  }
  assert.equal(new Set(samples.map((r) => r.visit)).size, marks.length + 1);
  console.log(
    "seek",
    shots.map((r) => [r.n, r.metres, r.offset]),
  );
  return { samples, views, requests, timers };
}
