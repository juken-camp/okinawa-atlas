import { MathUtils } from "three";
import { plant, stridePose, type Sole } from "./footing.ts";

const { smoothstep: smooth, lerp } = MathUtils;

// The four clothed exports use two skeletons. Coordinates are metres in
// their standing pose, with +Z forward. Rotate a limb in its YZ plane
// about its joint to avoid stretching the limb.
export function walkPose(
  base: Float32Array,
  arms: Float32Array,
  clothes: Int8Array,
  style: number,
  phase: number,
) {
  const compact = style % 2 === 1;
  const hip = compact ? 0.85 : 0.92,
    axis = compact ? 0.007 : 0.019,
    ankle = 0.085,
    link = (hip - ankle) / 2,
    knee = hip - link,
    shoulder = compact ? 1.29 : 1.37,
    elbow = compact ? 0.992 : 1.051;
  const angle = 2 * Math.PI * phase;
  const turn = Math.cos(angle + 0.204),
    sway = 0.027 * Math.sin(angle),
    nod = Math.sin(2 * angle + 0.37);
  // In the two standing exports the heel sits higher than the ball.
  // These pitches balance the heel and ball gaps on the rounded soles.
  // Lower the pelvis with the ankle and anticipate the leading heel,
  // keeping both knees flexed even at the end of the return swing.
  const flat = compact ? 0.156 : 0.07;
  const bob =
    -(compact ? 0.024 : 0.011) -
    (compact ? 0.046 : 0.04) * Math.cos(angle + 0.13) ** 2;
  const pose = base.slice();
  const contact: Sole[] = [];
  for (const side of [-1, 1]) {
    const q = (phase + (side < 0 ? 0.5 : 0)) % 1;
    const { z: stride, roll: tilt, lift } = stridePose(q);
    const roll = flat + tilt;
    // Plant the exported shoe first. The returned centre also drives the
    // contact shadow. Its rigid transform at the sole gives the actual
    // ankle target, including the height of this model's heel.
    const sole = plant(base, pose, side, roll, lift, flat);
    sole.z += stride;
    contact.push(sole);
    const footC = Math.cos(roll),
      footS = Math.sin(roll);
    let ay = ankle + lift,
      az = axis + stride;
    for (let j = 0; j < base.length; j += 3) {
      if (base[j] * side <= 0 || base[j + 1] >= 0.055) continue;
      const dy = ankle - base[j + 1],
        dz = axis - base[j + 2];
      ay = pose[j + 1] + footC * dy + footS * dz;
      az = pose[j + 2] + stride - footS * dy + footC * dz;
      break;
    }
    const hy = hip + bob - side * 0.0035 * turn,
      hz = axis + side * 0.0065 * turn;
    const dy = hy - ay,
      dz = az - hz,
      span = Math.hypot(dy, dz);
    // Of the two circle intersections use the knee in front of the
    // hip-to-ankle line, including during the backswing.
    const bend = Math.sqrt(Math.max(0, link * link - (span * span) / 4)) / span;
    const ky = (hy + ay) / 2 + dz * bend,
      kz = (hz + az) / 2 + dy * bend;
    const thighC = (hy - ky) / link,
      thighS = (kz - hz) / link,
      shinC = (ky - ay) / link,
      shinS = (az - kz) / link;

    // The arm swings opposite the leg. The forearm comes forward about
    // the elbow before the whole arm turns about the shoulder.
    const swing = -side * Math.cos(angle + 0.09);
    const reach = (style < 2 ? 0.235 : 0.211) * swing;
    // Let the forearm finish its swing slightly after the shoulder.
    const flex = 0.116 - side * 0.097 * Math.cos(angle - 0.15);
    // The exported hands lie close to the trouser seams. Open the arm
    // slightly at the shoulder as it passes the hip, then let the hand
    // return inwards during the forward swing.
    const spread =
      (compact ? 0.111 : 0.05) * (1 - 0.48 * smooth(swing, 0.15, 0.85));
    // Ease the wrist inward at each end of the swing. Keep the original
    // arc through the hips and the original sleeve at the shoulder.
    const tuck = (compact ? 0.048 : 0.085) * swing ** 4;
    const tuckC = Math.cos(tuck),
      tuckS = Math.sin(tuck);
    const spreadC = Math.cos(spread),
      spreadS = Math.sin(spread);
    const armC = Math.cos(reach),
      armS = Math.sin(reach),
      foreC = Math.cos(flex),
      foreS = Math.sin(flex);

    for (let i = 0; i < arms.length; i++) {
      const j = 3 * i,
        x = base[j],
        y = base[j + 1],
        z = base[j + 2];
      if ((x < 0 ? -1 : 1) !== side) continue;
      if (y <= ankle) {
        pose[j + 2] += stride;
        continue;
      }
      const arm = clothes[i] < 0 ? 0 : arms[i];
      let upperY = y,
        upperZ = z;
      if (arm > 0) {
        const fore = 1 - smooth(y, elbow - 0.07, elbow + 0.07);
        const ry = y + fore * ((foreC - 1) * (y - elbow) + foreS * (z - axis));
        const rz = z + fore * ((foreC - 1) * (z - axis) - foreS * (y - elbow));
        const joint = side * x - (compact ? 0.192 : 0.212);
        const inward = fore * ((tuckC - 1) * joint + tuckS * (ry - elbow));
        const height = ry + fore * ((tuckC - 1) * (ry - elbow) - tuckS * joint);
        const along = armC * (height - shoulder) + armS * (rz - axis);
        const across = side * x + inward - (compact ? 0.18 : 0.193);
        pose[j] +=
          side * arm * (inward + (spreadC - 1) * across - spreadS * along);
        upperY += arm * (shoulder + spreadC * along + spreadS * across - y);
        upperZ +=
          arm * (axis - armS * (height - shoulder) + armC * (rz - axis) - z);
      }
      const head = smooth(y, hip + 0.48, hip + 0.66),
        pelvis =
          smooth(y, hip - 0.29, hip - 0.015) *
          (1 - smooth(y, hip + 0.01, hip + 0.21)) *
          (1 - arm);
      const torso = smooth(y, hip - 0.06, hip + 0.45) * (1 - 0.78 * head);
      const yaw = turn * (0.104 * lerp(torso, 1, arm) - 0.07 * pelvis);
      pose[j] +=
        (upperZ - axis) * yaw +
        sway * smooth(y, ankle, hip) * (1 - 0.44 * smooth(y, hip, hip + 0.68));
      upperY += bob + 0.006 * nod * head - 0.036 * x * turn * pelvis;
      upperZ += 0.004 * nod * head - x * yaw;

      // The shared fabric at the crotch follows the pelvis. Vertices on
      // opposite sides of that seam must not jump straight to opposite
      // legs as soon as their X coordinate changes sign.
      const seam =
        smooth(y, hip - 0.307, hip - 0.131) *
        (1 - smooth(Math.abs(x), 0, 0.134));
      const leg =
        (1 - arm) * (1 - seam) * (1 - smooth(y, hip - 0.2, hip + 0.025));
      if (leg > 0) {
        // The shoe is rigid through the laces. Round the cuff into
        // the shin on a cubic Hermite curve with matching end tangents.
        // Simply blending the two rotations here stretches long seams
        // and lets the short triangles of the sock poke through them.
        const cuff = 0.16;
        const atAnkle = y < 0.1 + cuff;
        // The knee follows a quadratic Bézier about the joint.
        const radius = 0.164;
        const u = MathUtils.clamp(
          atAnkle ? (y - 0.1) / cuff : 0.5 + (y - knee) / (2 * radius),
          0,
          1,
        );
        const t = atAnkle ? u * u * (3 - 2 * u) : u;
        const arc = u * (1 - u);
        const curve = atAnkle ? 2 * cuff * arc * arc : radius * arc;
        const c0 = atAnkle ? footC : shinC,
          s0 = atAnkle ? footS : shinS,
          dc = (atAnkle ? shinC : thighC) - c0,
          ds = (atAnkle ? shinS : thighS) - s0;
        const c = c0 + dc * t,
          s = s0 + ds * t;
        // Keep the transverse direction unit length around either bend.
        const relY = y - (atAnkle ? ankle : knee);
        const relZ = (z - axis) / Math.sqrt(c * c + s * s);
        const ty = (atAnkle ? ay : ky) + c * relY + s * relZ + curve * dc;
        const tz = (atAnkle ? az : kz) - s * relY + c * relZ - curve * ds;
        upperY = lerp(upperY, ty, leg);
        upperZ = lerp(upperZ, tz, leg);
      }
      pose[j + 1] = upperY;
      pose[j + 2] = upperZ;
    }
  }
  return { pose, contact };
}
