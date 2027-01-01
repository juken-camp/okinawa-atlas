import test from "node:test";
import assert from "node:assert/strict";
import { cockpitExposure, eyeFov, lookDrag } from "../drive/camera-look.ts";
import { smoothReturn } from "../drive/journey-camera.ts";

test("指がわずかに動いても運転席を残し、横を向くにつれて薄くする", () => {
  for (const [width, height] of [[393, 852], [844, 390], [1280, 720]]) {
    const pan = lookDrag(
      { pointerId: 1, pointerType: "touch", clientX: 100, clientY: 100 },
      0, 0, width, height, eyeFov(width, height),
    );
    let previous = 1;
    for (let dx = 0; dx <= width - 32; dx++) {
      const { yaw, tilt } = pan.move(100 + dx, 100, false);
      const next = cockpitExposure(yaw, tilt, 0);
      if (dx <= 5) assert.equal(next, 1);
      assert.ok(next <= previous && previous - next < 0.08);
      assert.equal(next, cockpitExposure(-yaw, tilt, 0));
      previous = next;
    }
    assert.equal(previous, 0);
  }
});

test("正面への復帰で運転席が滑らかに戻り、真上では見えない", () => {
  for (const angle of [Math.PI, -2.4, 1.1, 0.6]) {
    const move = smoothReturn();
    move.start(angle, 0.23, false);
    let last = 0, frames = 0;
    while (move.active && frames++ < 120) {
      const { yaw, tilt } = move.step(1000 / 60);
      const next = cockpitExposure(yaw, tilt, 0);
      assert.ok(next >= last && next - last < 0.4);
      assert.equal(cockpitExposure(yaw, tilt, 1), 0);
      last = next;
    }
    assert.equal(last, 1);
  }
  for (const lift of [0, 0.05, 0.1, 0.5, 1]) {
    assert.equal(cockpitExposure(Math.PI * 2, 0, lift), Math.max(0, 1 - lift * 6));
  }
});
