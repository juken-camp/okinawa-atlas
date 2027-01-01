import type { BufferGeometry, Vector3 } from "three";
import type { Station } from "./openings.ts";
import { LIT, SIDEWALK } from "../street-profile.ts";
import { ease, limitPosition, type Placement } from "./placement.ts";

type Probe = { k: number; f: number; d: number; along: number };
// On the clear side of a lamp use space that already exists. A
// separate walking path can move by up to 32 cm on either side.
// For a raised sidewalk avoid drawing the route across the curb.
function passOutside(samples: Station[], probes: Probe[], step: number) {
  let changed = false;
  for (const { k, f, d, along } of probes) {
    const station = samples[k],
      m = station.m + step * f;
    const off = station.offset * (1 - f) + samples[k + 1].offset * f;
    if ((off - d) ** 2 + along * along >= 0.54 ** 2) continue;
    const way = station.width < 2.6;
    const sign = (way ? -1 : 1) * Math.sign(d);
    const goal = way ? Math.min(0.32, 0.61 - Math.abs(d)) : Math.abs(d) + 0.615;
    if (
      !sign ||
      goal <= 0 ||
      (!way &&
        (off * sign < 0.5 || Math.abs(d) - 0.59 > station.width * 0.5 + 0.33))
    )
      continue;
    const valid = (s: Station) => {
      if (s.span || s.bankPath || (s.link?.kind ?? 0) > 10) return false;
      if (s.width < 2.6) return s.width >= 1.38 && Math.abs(s.offset) < 0.321;
      if (way) return false;
      return s.offset * sign > 0;
    };
    function room(s: Station) {
      return s.width < 2.6
        ? 0.32
        : s.width * 0.5 + (sign > 0 ? s.vergeL : s.vergeR) - 0.32;
    }
    const near = samples.slice(Math.max(0, k - 1), k + 3);
    if (near.some((s) => !valid(s) || room(s) < goal)) continue;
    // A transition from a separate footpath may already run at the
    // maximum lateral rate. Lead into the same side from that path,
    // never sweeping across a recorded street to find extra space.
    const reach = Math.ceil(Math.max(9, goal / 0.224 + 4) / step);
    for (const dir of [-1, 1]) {
      for (let j = dir > 0 ? 1 : 0; j <= reach; j++) {
        const s = samples[k + dir * j];
        if (!s || !valid(s)) break;
        const u = Math.min(1, Math.max(0, Math.abs(s.m - m) - 1) / 8);
        const a = (1 + Math.cos(Math.PI * u)) * 0.5;
        const before = sign * s.offset;
        const lead = way
          ? 0
          : Math.max(0, goal + 0.15 - 0.218 * Math.abs(s.m - m));
        const target = Math.min(
          room(s),
          Math.max(lead, before + a * (goal - before)),
        );
        if (target < 0.01 || target <= before + 0.00001) continue;
        s.offset = sign * target;
        changed = true;
      }
    }
  }
  return changed;
}

type Post = { i: number; x: number; z: number };

// The host tests mapped lights against a three-metre road sample,
// independent of both the ribbon spacing and pedestrian interpolation.
function mappedLights(
  posts: Post[],
  samples: Station[],
  g: BufferGeometry,
  at: (t: number) => Vector3,
  length: number,
  station: number,
  height: (x: number, z: number) => number,
) {
  const { streetLights, lampSites } = g.userData;
  if (!streetLights?.length) return;
  const n = g.attributes.roadWidth.count / 2 - 1;
  const track = [];
  for (
    let j = Math.max(0, Math.floor((station - 210) / 3));
    j * 3 <= Math.min(length, station + 210);
    j++
  ) {
    const m = j * 3,
      t = m / length;
    const i = Math.round(t * n) - samples[0].index,
      p = at(t);
    track.push({ i, x: p.x * 69, z: p.z * 69 });
  }
  const focus = at(station / length);
  for (const [X, Z] of streetLights) {
    let closest = Infinity;
    let q: (typeof track)[number] | undefined;
    for (const a of track) {
      const r = (a.x - X) ** 2 + (a.z - Z) ** 2;
      if (r < closest) {
        q = a;
        closest = r;
      }
    }
    if (!q || closest > 11 ** 2) continue;
    const s = samples[q.i];
    if (!s || (s.link?.kind ?? 0) > 10 || s.span) continue;
    const half = Math.fround(s.width) * 0.5;
    if (closest < (half + 0.4) ** 2) continue;
    const x = X / 69,
      z = Z / 69;
    if (closest >= (half + 2) ** 2) {
      const diff =
        (height(x, z) - g.attributes.position.getY(s.index * 2)) * 69;
      if (diff > 1.81 || diff < -7.7) continue;
    }
    if (Math.max(Math.abs(focus.x * 69 - X), Math.abs(focus.z * 69 - Z)) < 90)
      lampSites.push(x, z);
    posts.push({ i: q.i, x, z });
  }
}

// Traffic lights and crosswalk signs in scenery.ts depend on the final
// carriageway width. Leave the width and side choice alone. Walk past a
// post on the existing side if possible, then recheck after easing.
export function controlSupports(
  samples: Station[],
  g: BufferGeometry,
  at: (t: number) => Vector3,
  length: number,
  station: number,
  controls: Map<number, number>,
  mouths: Set<number>,
  height: (x: number, z: number) => number,
  other?: () => boolean,
) {
  g.userData.lampSites = [];
  if (!length || (!controls.size && !g.userData.streetLights?.length)) return;
  const { look, walk, poleWalls } = g.userData;
  const n = g.attributes.roadWidth.count / 2 - 1,
    step = length / n;
  const reach = Math.ceil(11 / step);
  const count = Math.ceil(step * 5);
  const posts: Post[] = [];
  const probes: Probe[] = [];
  for (const [slot, kind] of controls) {
    if (kind !== -1 && !(kind === -2 && !mouths.has(slot * 3 + 1))) continue;
    const m = slot * 2;
    if (m < 0 || m >= length) continue;
    const i = Math.round((m / length) * n) - samples[0].index,
      s = samples[i];
    if (!s || (s.link?.kind ?? 0) > 10) continue;
    const w = Math.fround(s.width);
    if (w < 4.5 && (w < 2.6 || !(s.bits & (LIT | SIDEWALK)))) continue;
    const p = at(m / length),
      d = at((m + 2) / length).sub(p);
    if (d.lengthSq() < 1e-9) continue;
    d.normalize();
    const a = (w * 0.5 + (kind === -1 ? 1.56 : 1.44)) / 69;
    const x = p.x + a * d.z,
      z = p.z - a * d.x;
    // Scenery covers -190 to +290 m on a 20 m grid. Road geometry can
    // be reused for 65 m; keep stroll collisions inside their overlap.
    if (m >= station - 125 && m <= station + 205) poleWalls.push(x, z, x, z);
    if (walk) posts.push({ i, x, z });
  }
  const firstLight = posts.length;
  if (walk) mappedLights(posts, samples, g, at, length, station, height);
  let firstProbe = Infinity;
  for (let pi = 0; pi < posts.length; pi++) {
    const { i, x, z } = posts[pi];
    if (pi === firstLight) firstProbe = probes.length;
    // Check both ends of each interpolation interval, including sharp
    // turns between the post's 2 m grid and the walk's 1.5 m grid.
    for (
      let k = Math.max(0, i - reach);
      k < Math.min(samples.length - 1, i + reach);
      k++
    ) {
      for (let j = 0; j <= count; j++) {
        const f = j / count,
          t = (samples[k].m + step * f) / length;
        const q = at(t);
        const u = (x - q.x) * 69,
          v = (z - q.z) * 69;
        if (u * u + v * v > 8.5 ** 2 + 0.62 ** 2) continue;
        // Check the two lane tangents used by the original and current
        // player. Free look never changes the centre of the body.
        for (const r of [
          at(t + look)
            .sub(at(t - 0.55 * look))
            .normalize(),
          at(t + 1.56 / length)
            .sub(at(t - 1.56 / length))
            .normalize(),
        ]) {
          const along = u * r.x + v * r.z;
          if (Math.abs(along) > 0.62) continue;
          const side = u * r.z - v * r.x;
          if (Math.abs(side) > 8.5) continue;
          probes.push({ k, f, d: side, along });
        }
      }
    }
  }
  if (
    firstProbe < probes.length &&
    passOutside(samples, probes.slice(firstProbe), step)
  ) {
    limitPosition(samples, g.userData as Placement, step, at, length);
    if (other?.()) ease(samples, step, true);
  }
  // A correction at one signal may leave less room for a second post
  // or a power pole. Use the same speed and bend limits on each pass.
  for (let pass = 0; pass < 4; pass++) {
    let changed = pass > 0 && !!other?.();
    for (const { k, f, d, along } of probes) {
      if (Math.abs(d) < 0.59) continue;
      const delta = d - samples[k].offset * (1 - f) - samples[k + 1].offset * f;
      // A 27 cm body radius plus the signal post (12.54 cm), walking
      // sway, float rounding and allowance for the 20cm sample step.
      if (delta * delta + along * along >= 0.54 ** 2) continue;
      // Only trim this interval. Distant legs of a hairpin may be
      // on the same perpendicular but well outside the cylinder.
      for (let j = k; j <= k + 1; j++) {
        const sign = Math.sign(d);
        if (sign * samples[j].offset <= Math.abs(d) - 0.59) continue;
        samples[j].offset = d - sign * 0.59;
        g.userData.poleStations++;
        changed = true;
      }
    }
    if (!changed) break;
    ease(samples, step, true);
  }
}
