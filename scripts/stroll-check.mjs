// Optional scene-gallery check. Read cameraPosition passed to WebGL, not the
// requested route. A reduced-motion pass removes intentional gait oscillation.
import assert from "node:assert/strict";

export function recordEye() {
  const proto = window.WebGL2RenderingContext?.prototype;
  if (!proto) return;
  const locations = new WeakSet();
  const find = proto.getUniformLocation,
    send = proto.uniform3f;
  proto.getUniformLocation = function (program, name) {
    const u = find.call(this, program, name);
    if (u && name === "cameraPosition") locations.add(u);
    return u;
  };
  proto.uniform3f = function (loc, x, y, z) {
    if (locations.has(loc) && this.canvas.closest?.("#world"))
      window.__strollEye = [x * 69, y * 69, z * 69];
    return send.call(this, loc, x, y, z);
  };
}

export async function traceStroll(frame, page, distance, path, code = "KeyW") {
  const before = await frame.evaluate(
    () => document.querySelector("#seek").value,
  );
  await frame.click("#stroll");
  const track = await frame.evaluate(
    async ([distance, code]) => {
      const panel = document.getElementById("tour");
      const capture = () => ({
        eye: window.__strollEye,
        offset: Number(panel.dataset.roam),
        tick: performance.now(),
        seconds: Number(panel.dataset.streetTime),
      });
      const sample = () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => resolve(capture())),
        );
      await sample();
      const first = await sample(),
        trace = [first];
      let still = 0;
      window.dispatchEvent(new KeyboardEvent("keydown", { code }));
      try {
        for (let i = 0; i < 160; i++) {
          const frame = await sample();
          const previous = trace.at(-1);
          if (frame.offset === previous.offset) still++;
          else if (frame.eye) {
            trace.push(frame);
            still = 0;
          }
          if (
            frame.offset >= distance ||
            still >= 10 ||
            frame.tick - first.tick > 45000
          )
            break;
        }
      } finally {
        window.dispatchEvent(new KeyboardEvent("keyup", { code }));
      }
      const released = await sample();
      const end = await sample();
      const stop = document.querySelector("#onFoot small").innerText;
      return { trace, end, stop, released };
    },
    [distance, code],
  );
  await page.screenshot({ path, quality: 92 });
  await frame.click("#onFoot button:not(#stick)");
  await frame.waitForSelector("#tour:not(.roaming)");
  assert.equal(await frame.inputValue("#seek"), before);
  assert.equal(await frame.innerText("#play"), "再生");
  const frames = track.trace;
  assert.ok(
    frames.every((i) => i.eye?.length === 3 && i.eye.every(Number.isFinite)),
    "tracked WebGL camera",
  );
  const jumps = frames
    .slice(1)
    .map((p, i) => Math.abs(p.eye[1] - frames[i].eye[1]));
  const maxCm = 100 * Math.max(...jumps, 0);
  const length = frames.at(-1).offset;
  console.log(
    "Stroll",
    code,
    frames.length,
    track.stop,
    "max Δy",
    maxCm.toFixed(2),
    "cm",
  );
  assert.ok(length > 0.1 || track.stop.includes("手前"), track.stop);
  assert.ok(length <= 35.01);
  assert.equal(track.released.seconds, track.end.seconds, "street pauses on release");
  assert.ok(frames.every((p, i) => !i || p.seconds >= frames[i - 1].seconds));
  const elapsed = track.end.seconds - frames[0].seconds;
  assert.ok(Number.isFinite(elapsed));
  if (length > 0.1) assert.ok(elapsed > 0, "walking advances street motion");
  console.log("Street clock", elapsed.toFixed(3), "s over", length.toFixed(2), "m");
  assert.ok(Math.abs(length - track.end.offset) < 0.01);
  return { ...track, maxCm };
}
