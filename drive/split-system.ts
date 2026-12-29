import * as T from "three";
import type { Batch } from "./palm";
import type { unitSite } from "./gallery-plan.ts";
import { receiveBlockLight } from "./block-light.ts";
import { streetImage } from "./drive-assets.ts";

type V = [number, number, number];
type Site = NonNullable<ReturnType<typeof unitSite>>;

// Fit a mobile shell to the baked cabinet. In metres from the back of
// the original 0.80 × 0.374 m feet, with the projecting fan facing +Z.
// The lips, brackets and hose stand off the wall in the sun depth pass too.
export function mountUnit(
  trim: Batch,
  { u, y, onDeck, rust, side }: Site,
  pos: (u: number, v: number, d: number) => V,
  angle: number,
) {
  const part = (
    a: number,
    b: number,
    d: number,
    w: number,
    h: number,
    depth: number,
    color: number,
  ) => trim.box(...pos(u + a, y + b, d), w, h, depth, color, angle);
  const p = (a: number, b: number, d: number) => pos(u + a, y + b, d);
  const box = (
    a: V,
    b: V,
    c: V,
    d: V,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    tint = 0xffffff,
  ) =>
    trim.quad(
      a,
      b,
      c,
      d,
      tint,
      2 + x0 / 2.5,
      (+rust + y0) * 0.5,
      2 + x1 / 2.5,
      (+rust + y1) * 0.5,
    );
  const L = -0.376,
    R = 0.376,
    l = 0.115,
    t = 0.606,
    F = 0.33,
    B = 0.116;
  const lo = 0.376 + l,
    hi = 0.376 + t;
  box(p(L, l, F), p(R, l, F), p(R, t, F), p(L, t, F), 0.041, 0.779, lo, hi);
  box(
    p(R, l, B),
    p(L, l, B),
    p(L, t, B),
    p(R, t, B),
    0.858,
    1.602,
    lo,
    hi,
    0xbbb7ac,
  );
  box(p(R, l, F), p(R, l, B), p(R, t, B), p(R, t, F), 1.709, 1.919, lo, hi);
  box(p(L, l, B), p(L, l, F), p(L, t, F), p(L, t, B), 2.181, 2.391, lo, hi);
  box(
    p(L, t, F),
    p(R, t, F),
    p(R, t, B),
    p(L, t, B),
    0.041,
    0.779,
    0.048,
    0.255,
  );
  box(
    p(L, l, B),
    p(R, l, B),
    p(R, l, F),
    p(L, l, F),
    0.861,
    1.599,
    0.117,
    0.324,
    0xaba99f,
  );
  // Grille return and cap. The grille itself is a separate plane so it
  // catches the sky without polishing the bracket or the fan recess.
  const paint = rust ? 0xb6a18a : 0xd2d0c8;
  const steel = rust ? 0x8b7869 : 0x9da3a5;
  part(-0.089, 0.363, 0.347, 0.5, 0.412, 0.034, paint);
  box(
    p(-0.333, 0.163, 0.365),
    p(0.155, 0.163, 0.365),
    p(0.155, 0.56, 0.365),
    p(-0.333, 0.56, 0.365),
    0.077,
    0.565,
    0.539,
    0.936,
  );
  part(0, 0.599, 0.222, 0.762, 0.019, 0.238, paint);
  for (const s of [-0.257, 0.257]) {
    // Floor feet sit on the lip. Wall brackets have a vertical return,
    // and a horizontal member that goes all the way back to the wall.
    part(s, 0.018, 0.189, 0.044, 0.036, 0.374, steel);
    part(s, 0.076, 0.216, 0.044, 0.082, 0.217, steel);
    if (!onDeck) part(s, 0.174, 0.016, 0.044, 0.348, 0.036, steel);
  }
  // A service bend leading to the wall. Keep the metal cover outside
  // the case and away from the pier at the end of the bay.
  part(0.389, 0.249, 0.143, 0.042, 0.223, 0.169, paint);
  part(0.39, 0.193, 0.044, 0.024, 0.026, 0.09, 0x544b40);
  const drain = -0.355 * side;
  part(drain, 0.107, 0.051, 0.028, 0.029, 0.105, 0xa59873);
}

// The existing trim batch reserves U in [2,3] for these six projections.
// One optional atlas, no additional draw, shadow group or blended cutouts.
export function trimMaterial(
  units: number,
  redraw: () => void,
  wet: { value: number },
) {
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
  });
  const paint = units
    ? streetImage("street/split.webp", "#bcbab5", redraw)
    : undefined;
  mat.customProgramCacheKey = () =>
    paint ? "returns/ac-v1" : "returns/plain-v1";
  mat.onBeforeCompile = (s) => {
    receiveBlockLight(s, true);
    if (!paint) return;
    s.uniforms.housing = { value: paint };
    s.uniforms.wetUnit = wet;
    s.vertexShader =
      "varying vec2 serviceUV;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nserviceUV = uv - vec2(2.,0.);",
      );
    s.fragmentShader =
      "uniform sampler2D housing; uniform float wetUnit;varying vec2 serviceUV;\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
       #include <color_fragment>
       if(serviceUV.x>=0.) {
         vec3 coat=texture2D(housing,serviceUV).rgb;
         diffuseColor.rgb*=coat*vec3(1.17,1.15,1.13)*(1.-.14*wetUnit);
       }`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
       #include <roughnessmap_fragment>
       if(serviceUV.x>=0.) roughnessFactor=.57-.26*wetUnit;
       `,
        );
  };
  return mat;
}
