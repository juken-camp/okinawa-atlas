import * as T from "three";
import type { Part } from "./model-parts.ts";
import type { wheelPanel } from "./wheel-well.ts";

type Panel = ReturnType<typeof wheelPanel>;

// The kei and taxi were originally solid props with opaque windows.
// Their sill is a painted lid running through both seats and the steering
// column. The glass is also capped underneath. Open both and line the
// cavity in the existing trim batch, even when seats load asynchronously.
export function cabinShell(
  body: Panel,
  trim: Panel,
  colours: number[],
  glass: Part,
  radius: number,
  frontAxle: number,
) {
  const geometry = glass.mesh.geometry;
  const index = geometry.index;
  // Only the two original unproxied, box-shaped window shells.
  const { start, count: visible } = geometry.drawRange;
  if (!index || start !== 0 || visible < index.count) return;
  const { position } = geometry.attributes;
  const pane = Array.from({ length: position.count }, (_, i) =>
    new T.Vector3()
      .fromBufferAttribute(position, i)
      .applyMatrix4(glass.base)
      .divideScalar(radius),
  );
  const bounds = new T.Box3().setFromPoints(pane);
  const panes: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    if (Math.max(pane[a].y, pane[b].y, pane[c].y) > bounds.min.y + 0.001)
      panes.push(a, b, c);
  }
  const removed = (index.count - panes.length) / 3;
  if (removed !== 6 && removed !== 8) return;

  // The lid has a separate normal seam. Its sixteen perimeter vertices
  // form four rounded corners, all just above the bottom of the windows.
  const { points } = body;
  const lid = new Set<number>();
  let count = 0;
  body.visit((a, b, c) => {
    const low = Math.min(points[a].y, points[b].y, points[c].y);
    const high = Math.max(points[a].y, points[b].y, points[c].y);
    if (high - low > 0.001 || low <= bounds.min.y || high >= bounds.min.y + 0.2)
      return;
    lid.add(a).add(b).add(c);
    count++;
  });
  if (count !== 14 || lid.size !== 16) return;
  const perimeter = [...lid];
  const deck = new T.Box3().setFromPoints(perimeter.map((i) => points[i]));
  if (deck.max.y - deck.min.y > 0.001) return;
  const centre = deck.getCenter(new T.Vector3());
  const angle = (i: number) =>
    Math.atan2(points[i].z - centre.z, points[i].x - centre.x);
  perimeter.sort((a, b) => angle(a) - angle(b));
  // Coordinates in wheel radii. Leave a continuous painted sill inside
  // the window seals and taper the footwell clear of both wheel housings.
  const y = centre.y;
  const w = Math.min(deck.max.x, -deck.min.x) - 0.064;
  const front = bounds.min.z + 0.2;
  // On the short kei the rear window extends over the curved end.
  // Stop the opening before the chord that closes the boot.
  const rear = Math.min(
    bounds.max.z - 0.27,
    Math.min(points[perimeter[8]].z, points[perimeter[15]].z) - 0.08,
  );
  if (
    bounds.min.x >= -w ||
    bounds.max.x <= w ||
    front <= Math.max(points[perimeter[0]].z, points[perimeter[7]].z) ||
    front + 0.72 >= rear
  )
    return;
  const lip: T.Vector3[] = [];
  const floor: T.Vector3[] = [];
  for (let j = 0; j < 4; j++) {
    const x = j === 0 || j === 3 ? -1 : 1;
    const z = j < 2 ? -1 : 1;
    const end = z < 0 ? front : rear;
    for (const i of perimeter.slice(j * 4, j * 4 + 4)) {
      if (points[i].x * x <= 0 || (points[i].z - centre.z) * z <= 0) return;
    }
    const side = new T.Vector3(w * x, y, end - z * 0.36);
    const across = new T.Vector3((w - 0.36) * x, y, end);
    if (j % 2) lip.push(across, side);
    else lip.push(side, across);
    // Follow the axle under the dashboard. The two models have different
    // wheelbases and a fixed toe board can pass through the instrument panel.
    const foot = z < 0 ? frontAxle + 1.1 : 2.08;
    floor.push(new T.Vector3((w - 0.25) * x, y - 1.54, foot));
  }

  // Keep the rounded ends separate from the cabin. Triangles crossing
  // the whole bonnet or boot can cause narrow bands on the lacquer.
  geometry.setIndex(panes);
  const inside = lip.map((p) => body.add(p, new T.Vector3(0, 1, 0)));
  // Match the original division of the boot, where it is visible
  // outside the window. Bridge each side only along its own sill.
  const [a, b, c, d, e, f, g, h] = perimeter.slice(8);
  body.faces.push(a, c, b, e, d, c, e, c, a, a, h, e, h, g, e, g, f, e);
  const corners = [perimeter[0], perimeter[7], a, h];
  for (let i = 0; i < 4; i++) {
    const outer = corners[i],
      next = corners[(i + 1) % 4];
    const first = inside[i * 2],
      second = inside[i * 2 + 1],
      last = inside[(i * 2 + 2) % 8];
    body.faces.push(outer, first, second);
    if (i) body.faces.push(outer, second, next, next, second, last);
  }
  // Preserve the triangles at the rounded nose. The former central
  // diagonal ended at the rear quarter, beyond the new cabin opening.
  const [i0, i1, i2, i3, i4, i5, i6, i7] = perimeter;
  const right = inside[2];
  body.faces.push(
    right, i7, i6, i6, i5, i4, right, i6, i4,
    i4, i3, i2, i4, i2, i0, right, i4, i0, i2, i1, i0,
    right, i0, inside[1],
  );
  // Flat surfaces with a gradual falloff from the window to the footwell.
  function lining(a: T.Vector3, b: T.Vector3, c: T.Vector3) {
    const normal = T.Triangle.getNormal(a, b, c, new T.Vector3());
    for (const p of [a, b, c]) {
      const value = p.y === y ? 143 : 23;
      colours.push(value, value, value);
      trim.faces.push(trim.add(p.clone(), normal.clone()));
    }
  }
  for (let i = 0; i < lip.length; i++) {
    const next = (i + 1) % lip.length;
    const a = lip[i],
      b = lip[next],
      c = floor[i >> 1],
      d = floor[next >> 1];
    lining(a, c, b);
    if (c !== d) lining(c, d, b);
  }
  lining(floor[0], floor[3], floor[2]);
  lining(floor[0], floor[2], floor[1]);
  return lid;
}
