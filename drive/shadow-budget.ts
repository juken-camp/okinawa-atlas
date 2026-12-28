import type { DirectionalLight } from "three";

// A 10 cm ankle occupies at most one shadow texel on the mobile moving
// preset. Buy resolution while inspecting a stopped street, or once there
// is measured headroom. Never enlarge the launch pass, and don't lower
// the framebuffer quality to pay for more detailed shadows.
export function shadowBudget(compact: boolean) {
  const normal = compact ? 512 : 1024;
  const detail = normal * 2;
  const cruise = normal * 1.5;
  let previous = 0,
    stable = 0,
    slow = 0,
    upgraded = false,
    limited = false;
  return (now: number, started: boolean, moving: boolean, level: number) => {
    if (!started || !moving) {
      previous = stable = slow = 0;
      return started ? detail : normal;
    }
    const dt = previous ? now - previous : 0;
    previous = now;
    if (upgraded) {
      if (dt >= 31) slow++;
      else if (dt > 0) slow = Math.max(0, slow - 1);
      if (level || slow >= 4) {
        upgraded = false;
        // Do not repeatedly resize on a marginal device.
        limited = true;
      }
    } else if (!level && !limited) {
      if (dt > 0 && dt < 23) stable += dt;
      else stable = 0;
      if (stable >= 1750) upgraded = true;
    } else stable = 0;
    return upgraded ? cruise : normal;
  };
}

export function shadowResolution(sun: DirectionalLight, texels: number) {
  const s = sun.shadow;
  if (s.mapSize.x === texels && s.mapSize.y === texels) return;
  // Keep depth offsets proportional to texel width. Reuse the render target;
  // Three r180 doesn't resize an allocated directional map from mapSize alone.
  s.bias *= s.mapSize.x / texels;
  s.normalBias *= s.mapSize.x / texels;
  s.mapSize.setScalar(texels);
  s.map?.setSize(texels, texels);
}
