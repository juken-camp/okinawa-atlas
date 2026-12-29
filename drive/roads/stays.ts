import { Vector3 } from "three";
import type { Details } from "./details.ts";
import type { Alignment } from "./bridges.ts";
import type { Pickets } from "./pickets.ts";
import type { Tower } from "./spans.ts";
import { member } from "./steel.ts";

// One tapered mast on the real median line. The stays have pairs of
// deck anchors in one central plane. Their top levels, spacing and
// fan follow the longitudinal section. Bevels and coatings are estimates.
export function fan(
  b: Details,
  slats: Pickets,
  at: Alignment,
  middle: number,
  room: number,
  tower: Tower,
) {
  const s = at(middle);
  function point(m: number, d: number, y: number) {
    const q = at(m);
    return new Vector3(
      (q.x - b.ox) * 69 + q.nx * d,
      q.top + y,
      (q.z - b.oz) * 69 + q.nz * d,
    );
  }
  // Limit only the transverse thickness at a tightly mapped island.
  const scale = Math.min(1, (room - 0.38) / 2.2);
  const { rise } = tower;
  let previous = -1;
  function ring(y: number, w: number, l: number, light: number, dark: number) {
    const a = w * scale * 0.5,
      c = l * 0.5,
      u = Math.min(0.17, a * 0.29, c * 0.26);
    const j = b.position.length / 3;
    for (const [x, z, colour] of [
      [-a + u, -c, light],
      [a - u, -c, light],
      [a, -c + u, dark],
      [a, c - u, dark],
      [a - u, c, light],
      [-a + u, c, light],
      [-a, c - u, dark],
      [-a, -c + u, dark],
    ]) {
      const p = point(middle, x, y);
      b.vertex(p.x - s.nz * z, p.y, p.z + s.nx * z, colour);
    }
    if (previous >= 0) {
      b.strip(previous, j, 8);
      b.faces.push(previous, j, previous + 7, previous + 7, j, j + 7);
    } else b.cap(j, 8);
    previous = j;
  }
  const red = 0xbf2545,
    side = 0xad1536;
  ring(-0.4, 2.2, 4.0, 0x8b2339, 0x85263c);
  ring(1.8, 2.2, 4, red, side);
  ring(4.42, 2.2, 3.93, 0xcc294a, side);
  ring(4.56, 2.1, 3.89, red, 0x90112c);
  ring(rise - 0.66, 1.88, 3.0, 0xd52b4a, 0xb01938);
  ring(rise, 1.13, 0.4, 0xf46e73, 0xe74b59);
  b.cap(previous, 8);
  for (const side of [-1, 1]) {
    for (const [i, top] of tower.anchor.entries()) {
      const reach = tower.offset + tower.pitch * i;
      for (const part of [-0.5, 0.5]) {
        const m = middle + side * (reach + part);
        const foot = point(m, 0, 0.42);
        const head = point(middle, 0, top + part);
        slats.wire(foot, head);
        // Taper the sleeve against the cable. Use the same three-
        // dimensional chord as the analytically antialiased strand.
        const axis = head.clone().sub(foot).normalize();
        member(
          b,
          [foot, foot.clone().addScaledVector(axis, 1.28)],
          0.19,
          0.19,
          [0x694a4d, 0x947472, 0xb39b91],
        );
        member(
          b,
          [
            foot.clone().addScaledVector(axis, 1.17),
            foot.clone().addScaledVector(axis, 1.5),
          ],
          0.23,
          0.23,
          [0x50565b, 0x989b98, 0xc2c4bf],
        );
        b.post(
          at(m),
          at(m).top + 0.16,
          0,
          0,
          0.52,
          0.68,
          0.45,
          0x7b7775,
          0xaaa8a0,
        );
      }
    }
  }
}
