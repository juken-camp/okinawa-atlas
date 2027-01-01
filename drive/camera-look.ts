import { MathUtils } from "three";

export function eyeFov(width: number, height: number) {
  const aspect = width / Math.max(1, height);
  return MathUtils.lerp(83, 62, MathUtils.smootherstep(aspect, 0.7, 1.3));
}

// Integral of a smoothstep in sensitivity, followed by a steady turn.
function arc(x: number, rise: number, fine: number, fast: number) {
  if (x >= rise) return fast * x - (fast - fine) * rise * 0.5;
  const t = x / rise;
  return x * (fine + (fast - fine) * t * t * (1 - 0.5 * t));
}

// The dashboard belongs to the forward view. A small drag or the last
// part of a recenter must not remove the entire foreground in one frame.
export function cockpitExposure(yaw: number, tilt: number, blend: number) {
  const forward = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  const away = Math.hypot(forward, tilt * 1.4);
  return Math.max(0, 1 - blend * 6) * (1 - MathUtils.smoothstep(away, 0.04, 0.46));
}

export function canLook(
  pointer: Pick<PointerEvent, "isPrimary" | "pointerType">,
  roaming: boolean,
) {
  // A thumb on the walk stick can own the primary touch. The caller
  // still allows only one pointer on the view itself.
  return pointer.isPrimary || (roaming && pointer.pointerType === "touch");
}

export function lookTilt(
  current: number,
  delta: number,
  high: boolean,
  lift: number,
) {
  // On the way up the user's pitch still contributes to the view.
  // Clearing it at the first touch can drop the horizon by 60°.
  if (high) return lift < 1 ? current : 0;
  return MathUtils.clamp(current + delta, -0.95, 1.1);
}

export function lookDrag(
  start: Pick<PointerEvent, "pointerId" | "pointerType" | "clientX" | "clientY">,
  yaw: number,
  tilt: number,
  width: number,
  height: number,
  fov: number,
) {
  // Freeze CSS dimensions at pointer-down. A small drag moves the centre
  // of the picture with the finger, using the current perspective lens.
  const { pointerId, pointerType, clientX, clientY } = start;
  const slop = pointerType === "touch" ? 3 : pointerType === "pen" ? 1 : 0;
  const span = MathUtils.clamp(width - 32, 120, 520);
  const scale = (2 * Math.tan(MathUtils.degToRad(fov) / 2)) / Math.max(1, height);
  const fine = Math.min(scale, Math.PI / span);
  const rise = 0.34 * span;
  const brake = 0.16 * span;
  const fast = (Math.PI - fine * rise * 0.5) / (span - (rise + brake) * 0.5);
  const vertical = MathUtils.clamp(height * 0.38, 145, 220);
  const distance = (d: number) => Math.max(0, Math.abs(d) - slop);
  return {
    id: pointerId,
    move(x: number, y: number, high: boolean, lift = Number(high)) {
      // Use displacement from the original press. Coalescing move events
      // cannot change the final angle or introduce drift on the way back.
      const dx = x - clientX;
      const dy = y - clientY;
      const turn = Math.min(span, distance(dx));
      const angle = turn < span - brake
        ? arc(turn, rise, fine, fast)
        : Math.PI - arc(span - turn, brake, 0, fast);
      const pitch = arc(distance(dy), vertical * 0.4, fine, 1.45 / vertical);
      return {
        yaw: yaw + Math.sign(dx) * angle,
        tilt: lookTilt(tilt, Math.sign(dy) * pitch, high, lift),
      };
    },
  };
}
