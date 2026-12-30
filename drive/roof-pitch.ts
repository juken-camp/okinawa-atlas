import { regionalHeight } from "./settlements.ts";
import { Color, Vector2, Vector3 } from "three";
import { roofFinish, type Finish } from "./roof-finish.ts";

// These are approximate slopes within the source building's total height.
// All plan calculations use metres. Only the mesh sink uses scene units.
type Pitch = {
  order: number;
  form: "hip" | "gable" | "pyramid";
  rise: number;
  inset: number;
};
export function roofPlan(
  b: number[],
  finish = roofFinish(b),
): Pitch | undefined {
  const metres = regionalHeight(b);
  if (
    !finish ||
    b.length !== 9 ||
    ![2, 3, 4, 6].includes(finish.form) ||
    metres < 3 ||
    metres > 32
  )
    return;
  const p = Array.from({ length: 4 }, (_, i) =>
    new Vector2(b[1 + 2 * i], b[2 + 2 * i]).multiplyScalar(69 / 128),
  );
  const side = p.map((q, i) => p[(i + 1) % 4].clone().sub(q));
  const w = side.map((a) => a.length());
  if (Math.min(...w) < 3.65 || Math.max(...w) > 44) return;
  const sign = Math.sign(side[0].cross(side[1]));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    if (
      sign * side[i].cross(side[j]) < 0.971 * w[i] * w[j] ||
      w[i] > 1.18 * w[(i + 2) % 4]
    )
      return;
  }
  const shortFirst = w[0] + w[2] < w[1] + w[3];
  const order = Number(shortFirst !== finish.across);
  const length = (w[order] + w[order + 2]) / 2;
  const depth = (w[order + 1] + w[(order + 3) % 4]) / 2;
  const form =
    finish.form === 3
      ? "gable"
      : finish.form === 4 || length < depth * 1.09
        ? "pyramid"
        : "hip";
  // Reserve headroom on *each* of the original storeys. A 6.6 m
  // two-storey envelope must not lose its upper storey to a wide hip.
  const floors = Math.max(1, Math.round(metres / 3.35));
  const rise = Math.min(
    depth * (finish.metal ? 0.135 : 0.19),
    metres - 2.56 * floors,
    2.65,
  );
  if (rise < 0.34) return;
  const inset =
    form === "gable"
      ? 0
      : form === "pyramid"
        ? 0.5
        : Math.min(0.44, (0.43 * depth) / length);
  return { order, form, rise, inset };
}

type Emit = (
  x: number,
  y: number,
  z: number,
  c: Color,
  u: number,
  v: number,
  id: number,
) => void;
const ridgeLight = new Color("#e4d8bc");
const faceLight = new Color("#dfdaca");

// Four end points, two ridge points. Each sloping face has its own UV basis
// parallel to its eave, so the tile courses meet at a hip rather than running
// through a corner. No additional materials, texture units or draw calls.
export function emitPitch(
  plan: Pitch,
  finish: Finish,
  shape: Vector2[],
  high: number,
  color: Color,
  push: Emit,
) {
  const { order, form, rise, inset } = plan;
  const p = Array.from({ length: 4 }, (_, i) => shape[(order + i) % 4]);
  const e = high + 0.115 / 69;
  const top = high + (rise - 0.074) / 69;
  const v = (q: Vector2, y = e) => new Vector3(q.x, y, q.y);
  const edge = p.map((a, i) => {
    const prev = p[(i + 3) % 4],
      next = p[(i + 1) % 4];
    return a
      .clone()
      .addScaledVector(a.clone().sub(prev).normalize(), 0.26 / 69)
      .addScaledVector(a.clone().sub(next).normalize(), 0.26 / 69);
  });
  const a = edge[0].clone().lerp(edge[3], 0.5),
    d = edge[1].clone().lerp(edge[2], 0.5);
  const h = v(a.clone().lerp(d, inset), top),
    k = v(d.clone().lerp(a, inset), top);
  const id = finish.tiles ? -42 : finish.metal ? -43 : -44;
  const underside = color.clone().multiplyScalar(0.44);
  const cap = finish.tiles ? ridgeLight : color.clone().multiplyScalar(1.1);
  const capSide = cap.clone().multiplyScalar(0.64);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const u = v(edge[i]),
      w = v(edge[j]),
      t = v(edge[i], high),
      s = v(edge[j], high);
    const right = i === 0 || i === 1 ? k : h;
    const left = i === 1 || i === 2 ? k : h;
    const end = (i & 1) === 1 && form === "gable";
    const tangent = w.clone().sub(u).normalize();
    const emit = (q: Vector3, c: Color, code = -1) => {
      const dx = q.x - u.x,
        dz = q.z - u.z;
      const along = dx * tangent.x + dz * tangent.z;
      const height = Math.hypot(dx * tangent.z - dz * tangent.x, q.y - u.y);
      push(q.x, q.y, q.z, c, along * 69, height * 69, code);
    };
    for (const q of [u, w, right])
      emit(q, end ? faceLight : color, end ? -1 : id);
    if (form !== "pyramid" && right !== left)
      for (const q of [u, right, left]) emit(q, color, id);
    for (const q of [u, t, w, w, t, s]) emit(q, capSide);
    // Tie the eave to the original wall, keeping the soffit in shadow.
    const l = v(p[i], high),
      r = v(p[j], high);
    for (const q of [l, t, r, r, t, s]) emit(q, underside);
  }
  function crest(start: Vector3, end: Vector3) {
    const n = new Vector3(start.z - end.z, 0, end.x - start.x)
      .normalize()
      .multiplyScalar(0.084 / 69);
    const low = (q: Vector3, side: number) =>
      q
        .clone()
        .addScaledVector(n, side)
        .addScaledVector(up, -0.066 / 69);
    const up = new Vector3(0, 1, 0);
    const u = start.clone().addScaledVector(up, 0.074 / 69),
      v = end.clone().addScaledVector(up, 0.074 / 69);
    for (const sign of [-1, 1]) {
      const l = low(start, sign),
        r = low(end, sign);
      for (const q of [l, u, r, r, u, v])
        push(
          q.x,
          q.y,
          q.z,
          sign === 1 ? cap : capSide,
          q === l || q === u ? 0 : l.distanceTo(r) * 8,
          q === u || q === v ? 0.9 : 0,
          -1,
        );
    }
  }
  if (form !== "pyramid") crest(h, k);
  if (form !== "gable")
    for (let i = 0; i < 4; i++) crest(v(edge[i]), i === 0 || i === 3 ? h : k);
}
