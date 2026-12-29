// Distances in metres, measured at the tyre meshes after modelParts
// height normalisation. The GLB origin is not midway between the axles.
const wheels = {
  kei: { front: -1.129, rear: 1.133, halfTrack: 0.6583 },
  hatch: { front: -1.2958, rear: 1.2477, halfTrack: 0.7477 },
};
export type ParkBody = keyof typeof wheels;
export function tyreContacts(body: ParkBody) {
  const { front, rear, halfTrack: a } = wheels[body];
  return [
    [a, front],
    [-a, front],
    [a, rear],
    [-a, rear],
  ] as const;
}
// Fit a rigid parking pose to the four tyre contacts. Heading is Y,
// fore/aft tilt is local X and the crossfall is local Z, in YXZ order.
// Reject a twisted stall instead of levitating a wheel above the surface.
export function parkedPose(
  body: ParkBody,
  x: number,
  z: number,
  yaw: number,
  ground: (u: number, v: number) => number,
) {
  const dx = Math.sin(yaw),
    dz = Math.cos(yaw);
  const { front, rear, halfTrack } = wheels[body];
  const support = (a: number, b: number) =>
    ground(x + dz * a + dx * b, z - dx * a + dz * b);
  const heights = tyreContacts(body).map(([a, b]) => support(a, b));
  const [f1, f2, r1, r2] = heights;
  const lengthSlope = ((r1 + r2 - (f1 + f2)) * 0.5) / (rear - front);
  const crossSlope = ((f1 - f2 + r1 - r2) * 0.25) / halfTrack;
  const pitch = -Math.atan(lengthSlope);
  const roll = Math.atan(crossSlope * Math.cos(pitch));
  const twist = Math.abs(f1 - f2 - (r1 - r2)) * 0.25;
  const y = (r1 + r2) * 0.5 - rear * lengthSlope;
  if (
    !Number.isFinite(y + pitch + roll) ||
    Math.abs(pitch) > 0.085 ||
    Math.abs(crossSlope) > 0.0575 ||
    twist > 0.019
  )
    return;
  // Also test the underside and the two overhangs. A slope discontinuity
  // between axles or just behind a kerb is not a believable parking spot.
  for (const b of [0, front - 0.52, rear + 0.5]) {
    const residual = support(0, b) - (y + b * lengthSlope);
    if (!(residual >= -0.115 && residual < 0.083)) return;
  }
  return { y, pitch, roll };
}
