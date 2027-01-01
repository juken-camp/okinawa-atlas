import {
  BufferAttribute,
  MathUtils,
  type BufferGeometry,
  type PlaneGeometry,
} from "three";
import { preparing } from "../drive-assets.ts";
import { matchingPage, optionalPage } from "./supplement.ts";
import files from "./tiles.json" with { type: "json" };

type Deck = (t: number) => number;
const id = "3504-1733";
const way = 164171568,
  size = 176,
  level = 65; // JPCI 1998, Fig. 1, normal water level (not a current reading)
const active = new WeakMap<Deck, Uint8Array>();

// Reject stale maps and mixed releases. A wrong distance field can
// expose the underside of a bank. Fallback is the host's original mesh.
export async function lakeField(packet?: unknown[]) {
  if (!packet || packet.length !== 8) return;
  const [version, ref, step, a, b, n, payload, guard] = packet;
  if (
    version !== 1 ||
    ref !== way ||
    step !== 16 ||
    a !== 573 ||
    b !== 792 ||
    n !== size ||
    typeof payload !== "string" ||
    payload.length !== 4 * Math.ceil((size * size) / 3) ||
    typeof guard !== "string" ||
    guard.length !== payload.length
  )
    return;
  const bytes = new TextEncoder().encode(JSON.stringify(packet)).buffer;
  if (!(await matchingPage(bytes, files.reservoir))) return;
  const safe = atob(guard);
  return Uint8Array.from(atob(payload), (c, i) =>
    Math.min(c.charCodeAt(0), safe.charCodeAt(i)),
  );
}

// One request per trip over a verified deck. Keep it when its anchor
// rows leave the active window. Rebuild the bound street grid on arrival.
export function reservoir(changed: (deck: Deck) => void) {
  let current: BufferGeometry | undefined;
  let life: AbortController | undefined;
  function clear() {
    if (current) {
      current.removeEventListener("dispose", clear);
      active.delete(current.userData.deck);
      current = undefined;
    }
    life?.abort();
    life = undefined;
  }
  return {
    update(geo: BufferGeometry, ref?: number) {
      if (geo === current) return;
      if (current) clear();
      const deck = geo.userData.deck;
      if (ref !== way || typeof deck !== "function") return;
      current = geo;
      geo.addEventListener("dispose", clear);
      const { signal } = (life = new AbortController());
      const job = optionalPage("l1", id, signal)
        .then(lakeField)
        .catch(() => undefined);
      // A surface refinement must not keep the loading screen open
      // while a slow tile is in flight. Keep listening after the budget.
      const apply = job.then((field) => {
        if (signal.aborted || !field) return;
        active.set(deck, field);
        changed(deck);
      });
      const budget = new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 700);
        const done = () => {
          clearTimeout(timeout);
          resolve();
        };
        apply.then(done, done);
      });
      preparing(budget);
    },
    dispose: clear,
  };
}

export function lakeAt(deck: Deck, left: number, top: number) {
  if (left === 0 && top === -384) return active.get(deck);
}

// Only displace vertices whose entire triangle fan lies within both
// fields. Before using a smoother bilinear estimate of the weight,
// test a strict lower bound (sample clearance minus distance travelled).
// The interpolant alone could encroach on land, e.g. a narrow spur.
function clearance(field: Uint8Array, x: number, z: number, guard: number) {
  const u = x * 8 - 573,
    v = z * 8 - 792;
  const a = Math.floor(u),
    b = Math.floor(v);
  if (a < 0 || b < 0 || a + 1 >= size || b + 1 >= size) return 0;
  let best = 0;
  for (let j = b; j <= b + 1; j++)
    for (let i = a; i <= a + 1; i++) {
      const d = field[j * size + i] / 2;
      if (d > best)
        best = Math.max(best, d - (69 / 8) * Math.hypot(u - i, v - j));
    }
  if (best <= guard) return best;
  const a0 = b * size + a;
  const lerp = MathUtils.lerp;
  const linear =
    0.5 *
    lerp(
      lerp(field[a0], field[a0 + 1], u - a),
      lerp(field[a0 + size], field[a0 + size + 1], u - a),
      v - b,
    );
  return Math.min(linear - 0.75, best + Math.min(5, (best - guard) * 1.2));
}

// Refine just the coarse triangles meeting this arm of the reservoir.
// Neighbours test the same edge by its endpoints, so a split is shared.
// A vertex inserted on dry land carries the interpolated height of the
// original triangle even after a cut is changed.
export function lakePatch(
  xs: number[],
  zs: number[],
  field: Uint8Array,
  eyeX: number,
  eyeZ: number,
) {
  const n = xs.length,
    total = n * zs.length;
  const x: number[] = [],
    z: number[] = [],
    pairs: number[] = [];
  const xOf = (k: number) => (k < total ? xs[k % n] : x[k - total]);
  const zOf = (k: number) => (k < total ? zs[Math.floor(k / n)] : z[k - total]);
  const keyed = new Map<number, number>();
  const blocks = new Map<number, number[]>();
  const limits: number[] = [];
  let extra = 0;
  function midpoint(a: number, b: number) {
    const key = Math.max(a, b) * 1048576 + Math.min(a, b);
    let mid = keyed.get(key);
    if (mid === undefined) {
      mid = total + x.length;
      keyed.set(key, mid);
      x.push((xOf(a) + xOf(b)) / 2);
      z.push((zOf(a) + zOf(b)) / 2);
      pairs.push(a, b);
    }
    return mid;
  }
  function square(a: number, b: number) {
    return (xOf(a) - xOf(b)) ** 2 + (zOf(a) - zOf(b)) ** 2;
  }
  function rank(a: number, b: number) {
    const len = square(a, b);
    // Squared distances in local units. The existing fine grid
    // already has a diagonal under 9.8 m. Refine only coarser cells.
    if (len <= 0.0201) return 0;
    const px = (xOf(a) + xOf(b)) / 2,
      pz = (zOf(a) + zOf(b)) / 2;
    const radius =
      Math.hypot(px - 10573 / 128, pz - 14072 / 128) - 0.5 * Math.sqrt(len);
    if (radius > 3.15) return 0;
    const u = Math.round(px * 8) - 573,
      v = Math.round(pz * 8) - 792;
    const room = field[v * size + u] / 2;
    if (room > 52 + 56 * Math.sqrt(len)) return 0;
    const away = Math.hypot(px - eyeX, pz - eyeZ) - 0.5 * Math.sqrt(len);
    if (away > 11) return 0;
    const step =
      away > 10.5 ? 0.25 : room === 0 ? 0.46 : radius > 2.54 ? 0.44 : 0.025;
    if (len <= step) return 0;
    return Math.min(5, Math.ceil(0.5 * Math.log2(len / step)));
  }
  function divide(
    out: number[],
    a: number,
    b: number,
    c: number,
    i = rank(a, b),
    j = rank(b, c),
    k = rank(c, a),
  ): void {
    // Subdivide a shared edge the same number of times on either side.
    // Only a lower rank may be assigned to a new internal edge. Along
    // any descent each rank is therefore processed at most three times.
    if (i + j + k) {
      if (j > i && j >= k) return divide(out, b, c, a, j, k, i);
      if (k > i) return divide(out, c, a, b, k, i, j);
      const m = midpoint(a, b);
      const interior = i === 1 ? 0 : Math.min(i - 1, rank(m, c));
      divide(out, a, m, c, i - 1, interior, k);
      divide(out, m, b, c, i - 1, j, interior);
    } else {
      const ab = square(a, b),
        bc = square(b, c),
        ca = square(c, a);
      out.push(a, b, c);
      limits[a] = Math.max(limits[a] ?? 0, ab, ca);
      limits[b] = Math.max(limits[b] ?? 0, ab, bc);
      limits[c] = Math.max(limits[c] ?? 0, bc, ca);
    }
  }
  for (let j = 0; j < zs.length - 1; j++) {
    if (zs[j] > 121 || zs[j + 1] < 98) continue;
    for (let i = 0; i < n - 1; i++) {
      if (xs[i] > 94 || xs[i + 1] < 71) continue;
      const k = i + j * n;
      const diagonal = (xs[i + 1] - xs[i]) ** 2 + (zs[j + 1] - zs[j]) ** 2;
      if (diagonal <= 0.0201) continue;
      const ids: number[] = [];
      divide(ids, k, k + n, k + 1);
      divide(ids, k + n, k + n + 1, k + 1);
      if (ids.length > 6) {
        blocks.set(k, ids);
        extra += ids.length - 6;
      }
    }
  }
  const smooth = MathUtils.smoothstep;
  const restore: number[] = [],
    levels: number[] = [];
  function initialize(g: PlaneGeometry) {
    const p = g.attributes.position;
    const material = new Uint8Array(p.count * 3);
    const h = Math.hypot(325, 214);
    for (let k = 0; k < p.count; k++) {
      const x = xOf(k),
        z = zOf(k);
      if (x < 71 || x > 94 || z < 98 || z > 121) continue;
      const r = Math.hypot(x - 10573 / 128, z - 14072 / 128) * 69;
      if (r >= 726) continue;
      const d = Math.sqrt(Math.max(0.0201, limits[k] ?? 0)) * 69;
      const old = p.getY(k);
      const shore = clearance(field, x, z, d);
      const u = (x - 10700 / 128) * 69,
        v = (z - 14155 / 128) * 69;
      const m = (-325 * u - 214 * v) / h;
      const b = Math.abs(-214 * u + 325 * v) / h;
      // The fill under the deck tapers more steeply than the natural
      // banks. Restrict both profiles to the protected water interior.
      const blend = MathUtils.lerp(
        9,
        Math.max(14, Math.abs(old * 69 - level) * 0.78),
        smooth(b, 12, 27),
      );
      const w =
        old > 0 ? smooth(shore - d, 0, blend) * (1 - smooth(r, 516, 703)) : 0;
      if (w) levels.push(k, w);
      const strip =
        d >= 22
          ? 0
          : (1 - smooth(b, 5.85, 9.65)) *
            smooth(m, 9, 19) *
            (1 - smooth(m, 181, 192));
      const mix = Math.max(
        strip,
        smooth(shore, 0, 7) * (1 - smooth(r, 562, 726)),
      );
      material[3 * k] = Math.round(255 * w);
      material[3 * k + 1] = Math.round(255 * mix);
      material[3 * k + 2] = Math.round(255 * strip);
    }
    g.setAttribute("lakeBank", new BufferAttribute(material, 3, true));
  }
  return {
    blocks,
    extra,
    vertices: x.length,
    shape(g: PlaneGeometry, reset: boolean) {
      const v = g.attributes.position;
      if (reset) {
        for (let i = 0; i < restore.length; i += 2)
          v.setY(restore[i], restore[i + 1]);
        restore.length = 0;
        return;
      }
      const first = !g.hasAttribute("lakeBank");
      for (let i = 0; i < x.length; i++) {
        const y = (v.getY(pairs[2 * i]) + v.getY(pairs[2 * i + 1])) * 0.5;
        if (first) {
          v.setXYZ(total + i, x[i], y, z[i]);
          g.attributes.uv.setXY(total + i, x[i] / 128, 1 - z[i] / 128);
        } else v.setY(total + i, y);
      }
      if (first) initialize(g);
      for (let i = 0; i < levels.length; i += 2) {
        const k = levels[i],
          old = v.getY(k);
        if (k < total) restore.push(k, old);
        v.setY(k, MathUtils.lerp(old, level / 69, levels[i + 1]));
      }
    },
  };
}
