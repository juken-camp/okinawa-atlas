import { MathUtils, Vector3, type DirectionalLight } from "three";
import { lightGrid } from "./sun.ts";

// Perspective in the light's image plane, never along a ray of the sun.
// Thus all points on the same ray still use exactly the same shadow texel.
// Both the three.js depth and receiver passes divide by clip.w, as does
// the frustum used by the instance batches. No second pass or atlas.
export function streetShadow(mobile: boolean) {
  const snap = lightGrid();
  const east = new Vector3(),
    up = new Vector3();
  return (
    sun: DirectionalLight,
    eye: Vector3,
    look: Vector3,
    light: Vector3,
    deck: number,
    lift: number,
    pilot: boolean,
    horizontal: number,
  ) => {
    const map = sun.shadow,
      camera = map.camera;
    const base = pilot ? 0.49 : 0.56;
    // Give the edges of very wide desktop and landscape views more room.
    const wide = MathUtils.smoothstep(horizontal, 0.55, 1.55);
    const focus =
      (1 - MathUtils.smoothstep(lift, 0, 0.43)) *
      MathUtils.smoothstep(light.y, 0.21, 0.55) *
      MathUtils.smoothstep(1 - Math.abs(look.y), 0.01, 0.23);
    const fit = 1 - focus * (0.48 - 0.16 * wide);
    const extent = base * fit + lift * (mobile ? 0.93 : 1.56);
    if (camera.right !== extent) {
      camera.left = camera.bottom = -extent;
      camera.right = camera.top = extent;
      camera.updateProjectionMatrix();
    }
    east.set(light.z, 0, -light.x).normalize();
    up.crossVectors(light, east);
    const a = look.dot(east),
      b = look.dot(up);
    // Bound the stretch at all four corners. Behind the observer w can
    // change sign, but |x| or |y| then exceeds |w|, so an off-screen
    // fragment cannot sample a false shadow from across the street.
    const lens =
      focus *
      Math.min(
        (0.615 - 0.115 * wide) / Math.max(0.42, Math.hypot(a, b)),
        0.685 / (Math.abs(a) + Math.abs(b) || 1),
      );
    const m = camera.projectionMatrix.elements;
    m[3] = (a * lens) / extent;
    m[7] = (b * lens) / extent;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    const target = sun.target.position;
    target.copy(eye).addScaledVector(look, (0.21 - 0.082 * focus) * (1 - lift));
    if (lift > 0) target.y = deck + 0.024;
    // Preserve the original world axes, including on a turn. Keep the
    // snapped point and the depth offset in step with the current budget.
    const pixels = map.mapSize.x;
    snap(target, light, (2 * extent) / pixels);
    const relative = ((mobile ? 512 : 1024) * fit) / pixels;
    map.bias = (mobile ? -0.00018 : -0.000095) * relative;
    map.normalBias = (mobile ? 0.00067 : 0.00043) * relative;
    sun.position.copy(target).addScaledVector(light, 3.49);
  };
}
