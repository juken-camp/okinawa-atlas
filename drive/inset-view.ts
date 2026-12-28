// World units match the Mercator grid in main.ts. x points east, z south.
export type Location2 = { x: number; z: number };
export function transform(
  center: Location2,
  scale: number,
  bearing: number,
  cx: number,
  cy: number,
) {
  const c = Math.cos(bearing) * scale,
    s = Math.sin(bearing) * scale;
  return ({ x, z }: Location2) => ({
    x: cx + (x - center.x) * c + (z - center.z) * s,
    y: cy + (z - center.z) * c - (x - center.x) * s,
  });
}
export function fitRoute(points: Location2[], width: number, height: number) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const { x, z } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, z);
    bottom = Math.max(bottom, z);
  }
  // Reserve the right-hand zoom control on wide routes, while keeping
  // vertical routes centered in the pane.
  const scale = Math.min(
    140,
    Math.max(1, width - 120) / (right - left || 0.01),
    Math.max(1, height - 100) / (bottom - top || 0.01),
  );
  const rightInset = (width - (right - left) * scale) / 2;
  return {
    x: (left + right) / 2 + Math.max(0, 75 - rightInset) / scale,
    z: (top + bottom) / 2,
    scale,
  };
}
export function scaleBar(pxPerUnit: number, z: number, maxWidth: number) {
  const latitudeFactor = Math.cosh((1 - (868 + z / 256) / 1024) * Math.PI);
  const metresPerPixel =
    40075016.686 / (2048 * 256 * latitudeFactor * pxPerUnit);
  const target = maxWidth * metresPerPixel;
  const unit = 10 ** Math.floor(Math.log10(target));
  const m = (target >= unit * 5 ? 5 : target >= unit * 2 ? 2 : 1) * unit;
  return {
    width: m / metresPerPixel,
    label: m >= 1000 ? m / 1000 + " km" : Math.round(m) + " m",
  };
}

// Separate the axis-aligned label box from the route on x, y and the
// line normal. A bounding box alone wastes space around diagonal routes.
export function intersects(
  x: number,
  y: number,
  u: number,
  v: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
) {
  if (
    Math.max(x, u) < left ||
    Math.min(x, u) > right ||
    Math.max(y, v) < top ||
    Math.min(y, v) > bottom
  )
    return false;
  const dx = u - x,
    dy = v - y;
  return (
    Math.abs(dx * (top + bottom - 2 * y) - dy * (left + right - 2 * x)) <=
    Math.abs(dx) * (bottom - top) + Math.abs(dy) * (right - left)
  );
}
