import type { elevation } from "./elevations.ts";
import type { appearance } from "./frontage.ts";

type Style = ReturnType<typeof appearance>;
type Wall = ReturnType<typeof elevation>;
type V = { x: number; y: number };
export type Court = {
  from: number;
  to: number;
  width: number;
  span: number;
  deck: number;
  depth: number;
  eave: number;
  seed: number;
};

// Slab at the first floor, opening on the inferred entrance edge only.
// Keep all recesses INSIDE the footprint and away from schools, shops,
// service facades and unclassified walls. No changes to the collision
// boundary or walking graph. Coordinate axes are along / into the wall.
export function entranceCourt(
  style: Style,
  wall: Wall,
  seed: number,
  edge: number,
  width: number,
  eave: number,
  ring: readonly V[],
  sign: number,
  ground: (x: number, z: number) => number,
): Court | undefined {
  if (
    style.edge !== edge ||
    style.entrance !== 2 ||
    wall.role !== 2 ||
    style.family < 2 ||
    style.schoolArea ||
    style.industrial ||
    wall.stories < 2 ||
    wall.stories > 8 ||
    eave < 2.86 ||
    eave > 3.95 ||
    width < 6.25 ||
    width > 32 ||
    (seed >>> 13) % 7 >= 4
  )
    return;
  const n = ring.length;
  const a = ring[edge],
    b = ring[(edge + 1) % n];
  const X = b.x - a.x,
    Z = b.y - a.y;
  const norm = Math.hypot(X, Z);
  if (!(norm > 0 && Math.abs(norm * 69 - width) < 0.001)) return;
  const dx = X / norm,
    dz = Z / norm;
  const w = width / wall.span;
  const bay = Math.floor(wall.span / 2);
  const reveal = Math.max(0.372, w * (0.074 + (seed % 3) * 0.015));
  const from = bay * w + reveal,
    to = (bay + 1) * w - reveal;
  const depth = 0.88 + ((seed >>> 4) % 7) * 0.145;
  // Convex and concave buildings both occur. Reject an opening if any
  // other edge touches the padded rectangle, even a corner entering it
  // halfway between samples. Reject zero area and a reversed winding.
  const along = (v: V) => ((v.x - a.x) * dx + (v.y - a.y) * dz) * 69;
  const into = (v: V) => ((v.y - a.y) * dx - (v.x - a.x) * dz) * 69 * sign;
  let area = 0;
  for (let i = 0; i < n; i++) {
    if (i === edge) continue;
    const u = ring[i],
      v = ring[(i + 1) % n];
    const x = along(u),
      z = into(u),
      r = along(v),
      t = into(v);
    area += x * t - r * z;
    if (
      Math.min(x, r) > to + 0.19 ||
      Math.max(x, r) < from - 0.19 ||
      Math.min(z, t) > depth + 0.24 ||
      Math.max(z, t) < -0.08
    )
      continue;
    // Remaining separating axis of segment vs rectangle: edge normal.
    const mx = (from + to) * 0.5,
      mz = (depth + 0.16) * 0.5;
    const radius =
      (0.5 * (to - from) + 0.19) * Math.abs(t - z) +
      (0.5 * depth + 0.16) * Math.abs(r - x);
    if (Math.abs((mx - x) * (t - z) - (mz - z) * (r - x)) <= radius + 1e-6)
      return;
  }
  if (!(area > 2 * depth * (to - from))) return;
  let hi = -Infinity,
    lo = Infinity;
  for (const d of [0, depth])
    for (const u of [from, (from + to) * 0.5, to]) {
      const level = ground(
        a.x + (dx * u - dz * d * sign) / 69,
        a.y + (dz * u + dx * d * sign) / 69,
      );
      hi = Math.max(hi, level);
      lo = Math.min(lo, level);
    }
  if (!(hi - lo < 0.153 && hi < 0.24 && lo > -0.24 && eave - hi >= 2.72))
    return;
  return {
    from,
    to,
    width,
    span: wall.span,
    deck: hi + 0.048,
    depth,
    eave,
    seed,
  };
}

// A shallow tiled sunshade is a regional interpretation, never a claim
// about a surveyed roof. Stay behind the wall and below the first slab.
function lobbyHeight(c: Court) {
  const tiled = ((c.seed >>> 23) & 3) === 3 && c.eave - c.deck >= 2.88;
  return {
    tiled,
    head: Math.min(c.eave - (tiled ? 0.41 : 0.2), c.deck + 3.12),
  };
}

// Whole 40 cm cast units reused from garden walls. Store one anchor per
// qualifying lobby, in the tile's local metres. Only the nearest few are
// later instanced by the same mesh as the garden walls. The centre is
// always open. No extra transparent surface, sampler or shadow pass.
export type LobbyScreen = {
  x: number;
  y: number;
  z: number;
  angle: number;
  height: number;
  seed: number;
  rows: number;
  columns: number;
};

export function lobbyScreen(
  c: Court,
  a: V,
  b: V,
  sign: number,
  floor: number,
): LobbyScreen | undefined {
  const width = c.to - c.from;
  const columns = Math.min(2, Math.floor((width - 3.4) / 0.8));
  if (columns < 1 || ((c.seed >>> 20) & 3) === 0) return;
  const { head } = lobbyHeight(c);
  const height = head - c.deck;
  const rows = Math.min(6, Math.floor((height - 0.37) / 0.4));
  const left = (c.seed >>> 12) % 2 === 0;
  const offset = 0.2 * columns + 0.068;
  const centre = left ? c.from + offset : c.to - offset;
  const dx = ((b.x - a.x) * 69) / c.width,
    dz = ((b.y - a.y) * 69) / c.width;
  return {
    x: 69 * a.x + centre * dx - 0.151 * sign * dz,
    z: 69 * a.y + centre * dz + 0.151 * sign * dx,
    y: floor + c.deck,
    angle: Math.atan2(-dz, dx),
    seed: c.seed,
    columns,
    rows,
    height,
  };
}

type Emit = (
  u: number,
  depth: number,
  h: number,
  x: number,
  y: number,
  id: number,
  tone: number,
) => void;
const render = -50,
  paving = -51,
  ceiling = -52,
  header = -53,
  edge = -55,
  lamp = -56;

// Positions use metres from the start of the entrance edge. A single
// wall batch also casts the porch shadow. No alpha cards or dark overlays.
export function courtMesh(c: Court, panel: number, emit: Emit) {
  const { from: L, to: R, depth: D, eave: H, deck: Y, seed } = c;
  type Point = [number, number, number];
  const quad = (
    a: Point,
    b: Point,
    d: Point,
    e: Point,
    part: number,
    tone: number,
    s0: number,
    s1: number,
    t0: number,
    t1: number,
    farTone = tone,
  ) => {
    emit(...a, s0, t0, part, tone);
    emit(...b, s1, t0, part, tone);
    emit(...d, s1, t1, part, farTone);
    emit(...a, s0, t0, part, tone);
    emit(...d, s1, t1, part, farTone);
    emit(...e, s0, t1, part, farTone);
  };
  const wall = (
    l: number,
    r: number,
    depth: number,
    bottom: number,
    top: number,
    part: number,
    tone: number,
    farTone = tone,
  ) =>
    quad(
      [l, depth, bottom],
      [r, depth, bottom],
      [r, depth, top],
      [l, depth, top],
      part,
      tone,
      l,
      r,
      bottom - Y,
      top - Y,
      farTone,
    );
  const side = (
    u: number,
    near: number,
    end: number,
    bottom: number,
    top: number,
    part: number,
    tone: number,
    farTone = tone,
  ) =>
    quad(
      [u, near, bottom],
      [u, near, top],
      [u, end, top],
      [u, end, bottom],
      part,
      tone,
      bottom - Y,
      top - Y,
      near,
      end,
      farTone,
    );
  const lid = (
    l: number,
    r: number,
    near: number,
    end: number,
    h: number,
    part: number,
    tone: number,
    inner = tone,
  ) =>
    quad(
      [l, near, h],
      [r, near, h],
      [r, end, h],
      [l, end, h],
      part,
      tone,
      l,
      r,
      near,
      end,
      inner,
    );

  const { head, tiled } = lobbyHeight(c);
  const cap = H - 0.14,
    step = Y - 0.032;
  // Existing photo, light mask and door stay in register, on the back
  // plane. The same entrance bay is used across the other storeys.
  const u0 = (L * c.span) / c.width,
    u1 = (R * c.span) / c.width;
  quad(
    [L, D, Y],
    [R, D, Y],
    [R, D, cap],
    [L, D, cap],
    panel,
    0.83,
    u0,
    u1,
    0.002,
    0.485,
    0.635,
  );
  wall(L, R, 0, Y - 0.42, step, edge, 0.59);
  wall(L, R, 0, step, Y, paving, 0.85);
  lid(L, R, 0, D, Y, paving, 0.97, 0.48);
  lid(L, R, tiled ? 0.41 : 0, D, cap, ceiling, 0.86, 0.65);
  for (const u of [L, R]) {
    side(u, 0, D, Y, cap, render, 0.985, 0.61);
    if (tiled) side(u, 0, 0.41, cap, H, render, 0.78);
  }
  const bandHead = (seed >>> 17) % 3 ? 0.046 : 0;
  if (bandHead) wall(L, R, 0, head, head + bandHead, edge, 0.68);
  if (tiled) {
    // The soffit and the slab close the recess, including views from
    // above. Same lime joints, rain response and relief as tiled roofs.
    const inset = 0.41,
      lip = head + 0.086,
      peak = lip + 0.186;
    wall(L, R, 0, head + bandHead, lip, header, 0.96);
    quad(
      [L, 0, lip],
      [R, 0, lip],
      [R, inset, peak],
      [L, inset, peak],
      -42,
      0.89,
      L,
      R,
      0.0,
      Math.hypot(inset, peak - lip),
      0.82,
    );
    wall(L, R, inset, peak, H, header, 0.76);
    lid(L, R, 0, inset, H, header, 0.9);
    lid(L, R, 0, inset, head, ceiling, 0.81, 0.58);
    wall(L, R, inset, head, cap, render, 0.62);
  } else {
    wall(L, R, 0, head + bandHead, H, header, 1);
    lid(L, R, 0, 0.23, head, ceiling, 0.76);
    wall(L, R, 0.23, head, cap, render, 0.54);
  }
  const centre = (L + R) * 0.5;
  const mid = D * 0.62;
  const lw = Math.min((R - L) * 0.19, 0.68);
  lid(
    centre - lw,
    centre + lw,
    mid - 0.073,
    mid + 0.073,
    cap - 0.042,
    lamp,
    0.9,
  );
}

// Existing facade material in linear space. UVs are in metres, except
// the photographic entrance itself which still uses the regular address.
export const courtShader = /* glsl */ `
 if (facade.z < -49.5) {
   float part=-facade.z;
   float mixStone=clamp(.71+aging.r+minerals.r*.23,.57,1.23);
   vec2 p=facade.xy;
   vec3 coat=vec3(.86,.84,.77);
   if(part>55.5) {
     // Fluorescent fixture; a warm interior, never a turn or road light.
     coat=vec3(.74,.77,.736);
     totalEmissiveRadiance+=vec3(1.53,1.245,.88)*evening;
   }else if(part>54.5){
     coat=vec3(.135,.30,.287);
     roughSheet=.47;
   }else if(part>52.5){
     float runoff=.65+.9*texture2D(concrete,p*vec2(.135,.021)).r;
     coat=vec3(.945,.932,.891)*clamp(runoff,.61,1.12);
   }else if(part>51.5){
     coat=vec3(.78,.79,.761);
   }else if(part>50.5){
     // Small ceramic landing tiles. Fade the grout before minification.
     vec2 tile=p*3.;
     vec2 uv=abs(fract(tile+.5)-.5);
     vec2 fw=max(vec2(.001),fwidth(tile));
     float vis=1.-smoothstep(.14,.64,max(fw.x,fw.y));
     vec2 grout=1.-smoothstep(vec2(.008),vec2(.021)+fw*.71,uv);
     float dirt=fract(dot(floor(tile),vec2(.359,.712)));
     float border=mix(.037,.48*max(grout.x,grout.y),vis);
     coat=vec3(.575,.531,.468)*(1.+.137*vis*(dirt-.5)-border);
     roughSheet=.58;
   }
   diffuseColor.rgb*=coat*mixStone;
   diffuseColor.rgb*=1.-.14*rainGloss;
 }else `;
