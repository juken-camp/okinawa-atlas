import type { elevation } from "./elevations.ts";
import type { appearance } from "./frontage.ts";
import { unitSite } from "./gallery-plan.ts";

type V = { x: number; y: number };
type Wall = ReturnType<typeof elevation>;
type Podium = {
  from: number;
  to: number;
  left: number;
  right: number;
  sill: number;
  eave: number;
  depth: number;
  pitch: number;
  piers: boolean;
  low: number;
  high: number;
};

// An inferred ground-floor reveal, never a change to the surveyed envelope.
// Units are metres along and INTO the wall. Keep the threshold of each
// doorway, any recorded shop, and the entire street side of the wall intact.
export function podiumPlan(
  style: ReturnType<typeof appearance>,
  wall: Wall,
  seed: number,
  edge: number,
  longest: number,
  width: number,
  eave: number,
  ring: readonly V[],
  sign: number,
  ground: (x: number, z: number) => number,
): Podium | undefined {
  if (
    style.family >= 2 || style.schoolArea || style.industrial || style.parapet ||
    !style.entrance || style.entrance === 2 || wall.stories < 3 ||
    wall.span > 5 || !(width >= 7.65 && width <= 48 && eave >= 2.8 && eave <= 4)
  ) return;
  const n = ring.length, doorEdge = style.edge;
  if (doorEdge < 0 || doorEdge >= n || (wall.layout !== 0 && wall.layout !== 3)) return;
  const length = (i:number) => {
    const a = ring[i], b = ring[(i+1)%n];
    return 69*Math.hypot(b.x-a.x,b.y-a.y);
  };
  if (wall.layout === 0) {
    // Abrupt rows of repeated office windows: prioritise the long wall
    // (or its near-equal opposite if the entrance is on the longest).
    if (wall.span < (wall.role ? 3 : 2) ||
        (edge !== longest && (longest !== doorEdge || width < .96*length(longest)))) return;
  } else {
    // Glass to the pavement: only the broad return around the corner.
    // The ribbon and sliding styles already have solid raised bases.
    const l = (doorEdge+n-1)%n, r = (doorEdge+1)%n;
    if ((edge !== l && edge !== r) || edge !== (length(l) >= length(r) ? l : r) ||
        width < .5*length(longest)) return;
  }

  const pitch = width / wall.span;
  let from = 0, to = width;
  if (wall.role) {
    // One continuous run. Never move or repeat the doorway's atlas column.
    if (wall.span < 2) return;
    const door = (wall.id >> 12) & 63, after = wall.span - door - 1;
    if (after > door || (door === after && (seed & 4))) from = (door+1)*pitch;
    else to = door*pitch;
  }
  if (!wall.piers && to - from > 20) return;
  // Keep the existing evening bounce sample .54 m ahead of the glass
  // on the street side of the proxy wall.
  const depth = .4 + ((seed >>> 18) % 6) * .024;
  const margin = .73 + ((seed >>> 8) % 4) * .035;
  let left = from + (from ? .33 : margin);
  let right = to - (to < width ? .33 : margin);
  // Reserve masonry under any possible wall bracket, even if the unit is
  // culled or this street is approached from the opposite direction.
  const ac = unitSite(style, wall, seed, width, wall.stories*eave, 1, 1, 0);
  if (ac) {
    const u = width * .5 - sign * ac.u;
    if (u < width * .5) left = Math.max(left, u + .48);
    else right = Math.min(right, u - .48);
  }
  if (right - left < 4.1) return;

  const a = ring[edge], b = ring[(edge+1) % n];
  const dx = (b.x - a.x) * 69 / width, dz = (b.y - a.y) * 69 / width;
  if (!(Math.abs(dx*dx + dz*dz - 1) < .0001 && Math.abs(sign) === 1)) return;
  // Reject narrow wings and re-entrant corners, including a diagonal edge
  // between terrain samples. Pad the rectangle by more than a second
  // reveal's maximum depth, so two eligible walls cannot intersect.
  const cx = (left + right)*.5, cz = depth*.5;
  const rx = (right - left)*.5 + .64, rz = cz + .64;
  let x = 0, z = 0, area = 0;
  for (let i = 0; i < n; i++) {
    const p = ring[(edge + i + 1) % n];
    const u = (p.x - a.x)*69, v = (p.y - a.y)*69;
    const r = u*dx + v*dz, t = (v*dx - u*dz)*sign;
    area += x*t - z*r;
    if (i &&
        Math.max(x,r) >= cx-rx && Math.min(x,r) <= cx+rx &&
        Math.max(z,t) >= cz-rz && Math.min(z,t) <= cz+rz &&
        Math.abs((cx-x)*(t-z) - (cz-z)*(r-x)) <= rx*Math.abs(t-z)+rz*Math.abs(r-x)+1e-6
    ) return;
    x = r;
    z = t;
  }
  if (!(area > 2*width*depth)) return;
  let hi = -Infinity, lo = Infinity;
  const steps = Math.max(2, Math.ceil((right-left)/6));
  for (const d of [0, depth]) {
    for (let i = 0; i <= steps; i++) {
      const u = left + (right-left)*i/steps;
      const y = ground(a.x+(dx*u-sign*dz*d)/69, a.y+(dz*u+sign*dx*d)/69);
      hi = Math.max(y, hi);
      lo = Math.min(y, lo);
    }
  }
  const sill = Math.max(.17, .312 + hi + ((seed >>> 7) % 4)*.026);
  if (!(hi-lo < .64 && hi < .31 && sill-lo < .98 && eave-sill > 2.42)) return;

  // Retain the original ID, floor and circuit for the whole run. On white
  // RC, start above the baked condenser and keep the vertical window mask.
  const rc = wall.layout === 0 && !style.family;
  const low = rc ? .106 : .03, high = rc ? .383 : .478;
  return { from, to, left, right, depth, sill, eave, pitch, piers: wall.piers, low, high };
}

type Point = [number, number, number];
type Emit = (u:number, d:number, h:number, s:number, t:number, part:number, tone:number) => void;

// The stone sill, shaded soffit, splays and rear wall are part of the
// permanent shell. No transparent overlay, new material or shadow pass.
export function podiumMesh(p: Podium, panel: number, bottom: number, emit: Emit) {
  const { left:L, right:R, depth:D, sill:Y, eave:H, pitch:w } = p;
  const l = L+.052, r = R-.052, y = Y+.024, h = H-.13;
  const quad = (
    a: Point, b: Point, c: Point, d: Point, part: number,
    s0: number, s1: number, t0: number, t1: number, near: number, far = near,
  ) => {
    emit(...a, s0, t0, part, near);
    emit(...b, s0, t1, part, far);
    emit(...c, s1, t1, part, far);
    emit(...a, s0, t0, part, near);
    emit(...c, s1, t1, part, far);
    emit(...d, s1, t0, part, near);
  };
  // Existing courtyard render, small tiles and concrete. The front feet
  // run all the way down to the original footing, including on slopes.
  for (const [u,v] of [[p.from,L],[R,p.to]]) {
    quad([u,0,bottom],[u,0,H],[v,0,H],[v,0,bottom],-53,u,v,bottom,H,.84,.98);
  }
  quad([L,0,bottom],[L,0,Y],[R,0,Y],[R,0,bottom],-51,L,R,bottom-Y,0,.45,.81);
  quad([L,0,Y],[l,D,y],[r,D,y],[R,0,Y],-51,L,R,0,D,.87,.5);
  quad([L,0,H],[l,D,h],[l,D,y],[L,0,Y],-52,H,Y,0,D,.94,.59);
  quad([R,0,Y],[r,D,y],[r,D,h],[R,0,H],-52,Y,H,0,D,.94,.59);
  quad([R,0,H],[r,D,h],[l,D,h],[L,0,H],-52,R,L,0,D,.87,.53);
  // Keep all intermediate bay seams directly behind the existing piers.
  // Only the two returns need narrower end bays. No clipped outer panels.
  const glass = (a:number, b:number, u:number, v:number) =>
    quad([a,D,y],[a,D,h],[b,D,h],[b,D,y],panel,u,v,p.low,p.high,.81,.64);
  const start = Math.round(p.from/w), end = Math.round(p.to/w);
  if (p.piers && (end-start > 2 || (end-start === 2 && Math.abs(l+r-p.from-p.to) > .001))) {
    glass(l,(start+1)*w,start+.004,start+1);
    if (end-start > 2) glass((start+1)*w,(end-1)*w,start+1,end-1);
    glass((end-1)*w,r,end-1,end-.004);
  } else glass(l,r,start+.004,end-.004);
}
