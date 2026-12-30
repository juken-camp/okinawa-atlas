import type { Porch } from "./porch-light.ts";
import type { MirrorWall } from "./reflection-grid.ts";

// Only the inputs to the wall intersections and roof / window probes.
// A later fruit stand, tree model or parking plan can invalidate the
// furniture batch without changing any one of these. Coordinates are
// compared in metres, exactly, before the detailed roof trim is sorted.
type Source = {
  x: number;
  y: number;
  z: number;
  sites: readonly { y: number; ring: MirrorWall["ring"]; mirror: MirrorWall }[];
  doors: readonly Porch[];
};

function sameNumbers<T extends Porch | MirrorWall["style"]>(a: T, b: T) {
  for (const k in a) if (a[k] !== b[k]) return false;
  return true;
}

// A fresh neighbourhood has no previous inputs. Keep references only
// for that neighbourhood, alongside localSky, never a per-route cache.
export function sameBlock(a: Source | undefined, b: Source) {
  if (
    !a ||
    a.x !== b.x ||
    a.y !== b.y ||
    a.z !== b.z ||
    a.sites.length !== b.sites.length ||
    a.doors.length !== b.doors.length
  )
    return false;
  for (let i = 0; i < a.doors.length; i++)
    if (!sameNumbers(a.doors[i], b.doors[i])) return false;
  for (let i = 0; i < a.sites.length; i++) {
    const before = a.sites[i],
      after = b.sites[i];
    if (before.y !== after.y) return false;
    const m = before.mirror,
      n = after.mirror;
    // Whether a shell contributes lit rooms follows kind and industrial.
    if (
      // The roof probe and facade must still use the same contour.
      // Re-bake conservatively if a future survey splits them.
      before.ring !== m.ring ||
      after.ring !== n.ring ||
      m.floor !== n.floor ||
      m.height !== n.height ||
      m.rise !== n.rise ||
      m.kind !== n.kind ||
      m.seed !== n.seed ||
      m.sign !== n.sign ||
      m.ring.length !== n.ring.length ||
      !sameNumbers(m.style, n.style)
    )
      return false;
    for (let j = 0; j < m.ring.length; j++) {
      const p = m.ring[j],
        q = n.ring[j];
      if (p.x !== q.x || p.y !== q.y) return false;
    }
  }
  return true;
}

export function blockSurvey() {
  let previous: Source | undefined;
  let reused = 0,
    baked = 0;
  return {
    changed(block: Source) {
      if (sameBlock(previous, block)) {
        reused++;
        return false;
      }
      previous = block;
      baked++;
      return true;
    },
    get reused() {
      return reused;
    },
    get baked() {
      return baked;
    },
    clear() {
      previous = undefined;
    },
  };
}
