import type { PerspectiveCamera } from "three";

// A temporary look around from the same eye position. The route camera sets
// its own orientation each frame. In particular, never change the controls,
// route tangent, walking pose or driver seat when previewing a sunset.
export interface SolarLook {
  azimuth: number;
  altitude: number;
  left: number;
  top: number;
}
const rad = Math.PI / 180;
const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

export function solarView() {
  let active = false;
  let yaw = 0,
    pitch = 0,
    horizontal = 0,
    vertical = 0;
  function restore(camera: PerspectiveCamera) {
    if (active) camera.clearViewOffset();
    active = false;
  }
  return {
    restore,
    align(
      camera: PerspectiveCamera,
      target: SolarLook | undefined,
      width: number,
      height: number,
      elapsedMs: number,
      reduced: boolean,
    ) {
      if (!target || !width || !height) {
        restore(camera);
        return false;
      }
      if (!active) {
        active = true;
        yaw = camera.rotation.y;
        pitch = camera.rotation.x;
        horizontal = vertical = 0;
      }
      // The native dialog is at the bottom of a phone and to the right
      // in landscape. Project the solar direction into the free part of
      // the viewport. Do not slide the observer through scenery to do so.
      const side = target.left > width * 0.29;
      const available = side ? target.left : target.top;
      const limit = side ? width : height;
      const shift = Math.max(
        0,
        Math.min(limit * 0.37, limit * 0.5 - 0.56 * available),
      );
      const angle = wrap(-rad * target.azimuth - yaw);
      const incline = Math.max(0, Math.min(90, target.altitude)) * rad - pitch;
      const dx = (side ? shift : 0) - horizontal;
      const dy = (side ? 0 : shift) - vertical;
      const settled =
        reduced ||
        (Math.max(Math.abs(angle), Math.abs(incline)) < 0.001 &&
          Math.max(Math.abs(dx), Math.abs(dy)) < 0.3);
      const ease = settled
        ? 1
        : 1 - Math.exp(-Math.max(1, Math.min(90, elapsedMs)) / 118);
      yaw += angle * ease;
      pitch += incline * ease;
      horizontal += dx * ease;
      vertical += dy * ease;
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      camera.setViewOffset(width, height, horizontal, vertical, width, height);
      return !settled;
    },
  };
}
