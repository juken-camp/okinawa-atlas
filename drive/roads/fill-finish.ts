// Separate vertices already close the sides of each fill triangle.
// Keep the tall faces on a metric, world-fixed projection. With eight
// possible directions, horizontal scale stays within 2% even on the
// diagonal. The sign of the edge and local origin must not affect it.
export function wallCoordinates(
  vertices: number[],
  first: number,
  ox: number,
  oz: number,
  uv: Float32Array,
) {
  const j = first * 3;
  const dx = vertices[j + 9] - vertices[j],
    dz = vertices[j + 11] - vertices[j + 2];
  const octant = Math.round((Math.atan2(dz, dx) * 8) / Math.PI);
  const angle = (((octant + 8) % 8) * Math.PI) / 8;
  const x = Math.cos(angle),
    z = Math.sin(angle);
  const a = (vertices[j] + 69 * ox) * x + (vertices[j + 2] + 69 * oz) * z;
  const b = a + dx * x + dz * z;
  // The period is 100 whole panels. Keep texture coordinates small
  // even when a row straddles the wrap.
  const base = Math.floor(Math.min(a, b) / 448) * 448;
  for (let i = 0; i < 6; i++) {
    const k = first + i;
    const edge = i < 3 ? 0 : 3;
    uv[2 * k] = (edge ? b : a) - base;
    uv[2 * k + 1] = -512 - (vertices[j + 3 * edge + 1] - vertices[3 * k + 1]);
  }
}

// Four vertices per section on a short, buried ledge. Unroll
// the end face as well, using the horizontal distance between
// its rims to prevent a stripe of identical texels at the end.
export function cutCoordinates(
  p: number[],
  span: [number, number],
  ox: number,
  oz: number,
  uv: Float32Array,
) {
  const [first, last] = span;
  const k = 3 * first;
  const dx = p[k + 6] - p[k],
    dz = p[k + 8] - p[k + 2];
  const distance = Math.hypot(dx, dz);
  if (!(distance > 0.1)) return;
  const sign = Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) : Math.sign(dz);
  const x = (-dz / distance) * sign,
    z = (dx / distance) * sign;
  function along(k: number) {
    return (p[k] + 69 * ox) * x + (p[k + 2] + 69 * oz) * z;
  }
  const anchor = Math.floor(along(k) / 448) * 448;
  for (let i = first; i < last; i += 4) {
    const u = along(3 * i + 6) - anchor;
    for (let n = 0; n < 4; n++) {
      const j = i + n;
      uv[2 * j] = u + (n < 2 ? distance : 0);
      uv[2 * j + 1] = -512 - (p[3 * i + 4] - p[3 * j + 1]);
    }
  }
}

// The ground projection collapses to a line on a near-vertical
// abutment. Measure the taper along the road rim and down each bend.
// The first row stays on the bridge side when the trip is reversed.
// The full drop (17 m + 0.4 m) and run (9.08 m) fit in 22 m.
export function bankCoordinates(
  p: number[],
  first: number,
  last: number,
  uv: Float32Array,
) {
  let u = 0;
  function span(i: number, j: number) {
    return Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]);
  }
  for (let i = first; i < last; i += 3) {
    if (i > first) u += span(3 * i, 3 * i - 9);
    let v = 0;
    for (let j = i; j < i + 3; j++) {
      if (j > i) v += span(3 * j, 3 * j - 3);
      uv[2 * j] = u;
      uv[2 * j + 1] = 0.1 + v / 64;
    }
  }
}

// Local tone and saltNoise use metres on the plane of the wall.
// Retain the vertex shade and contact at the underside of the deck.
export const fillFinish = `
         if(tall){
            float scale=max(span.x,span.y);
            float stain=saltNoise(vec2(m.x*2.2,m.y*.24));
            float runoff=saltNoise(vec2(m.x*6.1,m.y*.64));
            float rock=saltNoise(m*3.1);
            float grime=smoothstep(.38,.86,stain*.72+runoff*.28)*smoothstep(.06,1.7,depth);
            float flecks=(rock-.5)*(1.-smoothstep(.13,.34,scale));
            float occlusion=.56+.44*smoothstep(.03,.72,depth);
            diffuseColor.rgb*=occlusion*(1.12+.27*flecks+.21*(stain-.5)-.34*grime);
            diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.68,.85,.57),
               smoothstep(1.1,4.3,depth)*smoothstep(.35,.75,rock*.35+stain*.65));
            roughnessFactor=clamp(.87+.1*flecks-.10*grime,.69,.97);
            vec3 up=viewMatrix[1].xyz;
            vec3 n=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
            pathBump+=cross(up,n)*(.12*flecks+.08*line.x*sign(fract(m.x/block.x+.5)-.5))
               +up*(.055*line.y*sign(fract(m.y/block.y+.5)-.5)+.04*salt);
         }
`;
