import { roadSpan } from "../street-profile.ts";

// Directions are in the XZ plane. Smoothing *angles*, unwrapped at ±π,
// keeps a quarter turn from concentrating most of the rotation at the apex.
// Distances, including the chord straddling each bend, come from the actual
// centre samples. A fixed 1.5 m here would fail at turns and on short trips.
export function sections(xz: Float64Array, step: number, walking: boolean) {
  const count = xz.length / 2 - 1;
  const heading = new Float64Array(count),
    chord = new Float64Array(count),
    angle = new Float64Array(count + 1),
    half = new Float64Array(count + 1).fill(roadSpan / 2);
  let revolutions = 0;
  for (let i = 0; i < count; i++) {
    const x = xz[2 * i + 2] - xz[2 * i],
      z = xz[2 * i + 3] - xz[2 * i + 1];
    chord[i] = Math.hypot(x, z) * 69;
    const h = Math.atan2(z, x);
    if (i) {
      const diff = h + revolutions - heading[i - 1];
      if (diff > Math.PI) revolutions -= 2 * Math.PI;
      if (diff < -Math.PI) revolutions += 2 * Math.PI;
    }
    heading[i] = h + revolutions;
  }

  const radius = Math.min(
    count,
    Math.max(1, Math.ceil((walking ? 6 : 11) / step)),
  );
  for (let i = 0; i <= count; i++) {
    const a = heading[Math.max(i - 1, 0)],
      b = heading[Math.min(i, count - 1)];
    const mid = (a + b) / 2;
    // At a tight chicane, do not let the next turn drag either adjacent
    // section through the other. Stay within the two forward half planes.
    const limit = Math.max(0, 1.25 - Math.abs(b - a) / 2);
    let sum = 0;
    for (let j = 0; j < radius; j++) {
      sum +=
        heading[Math.max(0, i - j - 1)] + heading[Math.min(count - 1, i + j)];
    }
    angle[i] =
      mid + Math.max(-limit, Math.min(limit, sum / (radius * 2) - mid));
  }

  // The oriented areas of either diagonal are proportional to
  // dot(chord, forward) ± oppositeHalfWidth * sin(turn). Cap only the
  // support that would cross its neighbour. Preserve the exact centres and
  // metre-based UVs. Leave a margin for Float32 at the westernmost islands.
  for (let i = 0; i < count; i++) {
    const s = Math.abs(Math.sin(angle[i + 1] - angle[i]));
    if (s < 1e-7) continue;
    const k = (chord[i] * 0.94) / s;
    half[i] = Math.min(half[i], k * Math.cos(heading[i] - angle[i + 1]));
    half[i + 1] = Math.min(half[i + 1], k * Math.cos(heading[i] - angle[i]));
  }
  return { angle, half };
}

// Along a left turn the inside lane is shorter. At each pair, constrain
// the normal offset by the distance travelled in the mean direction, divided
// by the change of the unit normal. Otherwise a forward step can move the eye
// *backwards* (or across the inside of a wall). Match tour's look-ahead.
export function traceLimits(
  xz: Float64Array,
  step: number,
  half: Float64Array,
  side = 1,
) {
  const n = half.length - 1;
  const limits = Float32Array.from(half, (h) => Math.max(0, h - 0.28));
  let length = 0;
  for (let i = 0; i < n; i++)
    length += Math.hypot(
      xz[2 * i + 2] - xz[2 * i],
      xz[2 * i + 3] - xz[2 * i + 1],
    );
  const ahead = (0.095 * n) / (length || 1);
  const sample = (i: number, k: number) => {
    const s = Math.max(0, Math.min(i, n)),
      j = Math.floor(s);
    const a = xz[2 * j + k],
      b = xz[2 * Math.min(j + 1, n) + k];
    return a + (b - a) * (s - j);
  };
  let px = 0,
    pz = 0;
  for (let i = 0; i <= n; i++) {
    const x = sample(i + ahead, 0) - sample(i - ahead * 0.55, 0),
      z = sample(i + ahead, 1) - sample(i - ahead * 0.55, 1);
    const l = Math.hypot(x, z) || 1,
      dx = x / l,
      dz = z / l;
    if (i && side * (pz * dx - px * dz) > 0.015) {
      const turn = Math.hypot(px - dx, pz - dz);
      const along =
        ((xz[i * 2] - xz[i * 2 - 2]) * (px + dx) +
          (xz[i * 2 + 1] - xz[i * 2 - 1]) * (pz + dz)) *
        69;
      const r = Math.max(
        0,
        (0.8 * along) / (turn * Math.max(0.01, Math.hypot(px + dx, pz + dz))),
      );
      limits[i] = Math.min(limits[i], r);
      limits[i - 1] = Math.min(limits[i - 1], r);
    }
    px = dx;
    pz = dz;
  }
  for (let i = 1; i <= n; i++)
    limits[i] = Math.min(limits[i], limits[i - 1] + step * 0.14);
  for (let i = n - 1; i >= 0; i--)
    limits[i] = Math.min(limits[i], limits[i + 1] + step * 0.14);
  return limits;
}

// The two triangles of a station pair share a diagonal. Straight interpolation
// of metres across that diagonal kinks lane lines at every bend. Supply the
// local basis and its derivative for an inverse bilinear map in the shader.
// Both triangles end at the new station so 'flat' uses the same derivative.
export function sweepBasis(
  xz: Float64Array,
  angle: Float64Array,
  step: number,
) {
  const axes = new Float32Array(angle.length * 4);
  const change = new Float32Array(angle.length * 8);
  for (let i = 0; i < angle.length; i++) {
    const x = Math.sin(angle[i]),
      z = -Math.cos(angle[i]);
    const j = 4 * i;
    axes[j] = axes[j + 2] = x;
    axes[j + 1] = axes[j + 3] = z;
    if (!i || !step) continue;
    for (let k = 0; k < 2; k++) {
      const d = ((xz[2 * i + k] - xz[2 * i + k - 2]) * 69) / step;
      const n = (axes[j + k] - axes[j + k - 4]) / step;
      change[2 * j + k] = change[2 * j + k + 4] = d;
      change[2 * j + k + 2] = change[2 * j + k + 6] = n;
    }
  }
  return { axes, change };
}

export const acrossShader = `
  float detXZ(vec2 a,vec2 b){return a.x*b.y-a.y*b.x;}
  vec2 sweepUV(vec4 local,vec4 delta,float station){
    // Solve cross(P - (C + s*dC), N + s*dN) = 0 for the small root.
    // Use metres relative to the centre to avoid large Mercator products.
    vec2 n=local.xy, p=local.zw, dc=delta.xy, dn=delta.zw;
    float a=-detXZ(dc,dn), b=detXZ(p,dn)-detXZ(dc,n), c=detXZ(p,n);
    float s=clamp(-2.*c/max(.001,b+sqrt(max(0.,b*b-4.*a*c))),-2.,2.);
    n+=s*dn;
    return vec2(dot(p-s*dc,n)/max(.001,dot(n,n)),station+s);
  }
`;
