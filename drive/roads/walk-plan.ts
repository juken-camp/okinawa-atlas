import type { BufferGeometry } from "three";
import { preparing } from "../drive-assets.ts";
import files from "./tiles.json" with { type: "json" };
import { optionalPage } from "./supplement.ts";

// An ordinary sidewalk, an explicit side tag and a dimensioned bridge
// in increasing order of reliability. Zero is a transverse paint anchor.
// The records never grant access, place stripes or change the graph.
export function walkRows(
  id: string,
  packet?: unknown[],
): number[][] | undefined {
  if (
    !packet ||
    packet.length !== 4 ||
    packet[0] !== 1 ||
    packet[1] !== id ||
    typeof packet[2] !== "string" ||
    !/^[0-9a-f]{64}$/.test(packet[2])
  )
    return;
  const rows = packet[3];
  if (!Array.isArray(rows) || !rows.length || rows.length > 8192) return;
  let last = -1;
  for (const row of rows) {
    if (!Array.isArray(row) || !row.every(Number.isSafeInteger)) return;
    const [i, code, x, z, a, b] = row;
    if (
      i <= last ||
      i > 100000 ||
      Math.abs(code) > 3 ||
      x < -2048 ||
      x > 18432 ||
      z < -2048 ||
      z > 18432
    )
      return;
    if (code === 0) {
      if (row.length !== 5 || a < 0 || a >= 180) return;
    } else if (
      row.length !== 6 ||
      (!a && !b) ||
      Math.abs(a) > 2800 ||
      Math.abs(b) > 2800
    )
      return;
    last = i;
  }
  return rows;
}

// Whole walks can be many kilometres long. Minimise disagreement with
// available evidence, measured in metres, between changes of street.
// Changing sides is expensive. Allow it within a street only at a recorded
// crossing. Short gaps or isolated opposite fragments are not crossings.
export function selectSides(
  evidence: Int8Array,
  breaks: Uint8Array,
  step: number,
) {
  const result = new Int8Array(evidence.length);
  const prevLeft = new Int8Array(evidence.length),
    prevRight = new Int8Array(evidence.length);
  let left = 0,
    right = 0,
    start = 0;
  for (let i = 0; i < result.length; i++) {
    // A 10 m change of offset consumes about 45 m of route at the
    // lateral rate used in placement. Avoid doing that for short gaps.
    const fee = breaks[i] === 1 ? 45 : Infinity;
    prevLeft[i] = left <= right + fee ? 1 : -1;
    prevRight[i] = right <= left + fee ? -1 : 1;
    const vote = evidence[i],
      w = Math.abs(vote) === 3 ? vote * 1000 : vote;
    const a = Math.min(left, right + fee) + Math.max(0, -w) * step;
    right = Math.min(right, left + fee) + Math.max(0, w) * step;
    left = a;
    if (i + 1 < result.length && breaks[i + 1] !== 2) continue;
    let side = left <= right ? 1 : -1;
    for (let j = i; j >= start; j--) {
      result[j] = side;
      side = side === 1 ? prevLeft[j] : prevRight[j];
    }
    start = i + 1;
    left = right = 0;
  }
  return result;
}

const key = (i: number, j: number) => i * 65536 + j;
const grid = (x: number) => Math.floor(x / 24);
const index = new Set(files.a1);
function prepare(
  geo: BufferGeometry,
  length: number,
  requests: Map<string, number[][]>,
) {
  const pos = geo.attributes.position,
    n = pos.count / 2;
  const x = new Float64Array(n),
    z = x.slice(),
    dx = x.slice(),
    dz = x.slice();
  const cells = new Map<number, number[]>();
  const flags = new Uint8Array(n),
    score = new Float32Array(n).fill(Infinity);
  const evidence = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const k = 2 * i;
    x[i] = (pos.getX(k + 1) + pos.getX(k)) * 34.5;
    z[i] = (pos.getZ(k + 1) + pos.getZ(k)) * 34.5;
    const id = key(grid(x[i]), grid(z[i]));
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id)!.push(i);
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1),
      b = Math.min(n - 1, i + 1);
    const d = Math.hypot(x[b] - x[a], z[b] - z[a]) || 1;
    dx[i] = (x[b] - x[a]) / d;
    dz[i] = (z[b] - z[a]) / d;
    if (i >= 2 && dx[i] * dx[i - 2] + dz[i] * dz[i - 2] < 0.55) flags[i] = 2;
  }
  // Match to a route tangent and the nearest point of the source segment.
  // A crossing needs to hit the actual span between two route samples.
  const unit = 69 / 128;
  for (const [id, rows] of requests) {
    const [u, v] = id.split("-").map((t) => Math.floor(Number(t) / 2));
    for (const [, sign, U, V, A, B] of rows) {
      const a = ((u - 3504) * 16384 + U) * unit,
        b = ((v - 1736) * 16384 + V) * unit;
      const l = sign ? Math.hypot(A, B) * unit : 0;
      const tx = sign ? (A * unit) / l : Math.cos((A * Math.PI) / 180);
      const tz = sign ? (B * unit) / l : Math.sin((A * Math.PI) / 180);
      for (
        let r = grid(a + Math.min(0, tx * l) - 3);
        r <= grid(a + Math.max(0, tx * l) + 3);
        r++
      )
        for (
          let s = grid(b + Math.min(0, tz * l) - 3);
          s <= grid(b + Math.max(0, tz * l) + 3);
          s++
        ) {
          const group = cells.get(key(r, s));
          if (!group) continue;
          for (const i of group) {
            const dot = tx * dx[i] + tz * dz[i];
            if (Math.abs(dot) < 0.88) continue;
            const rx = x[i] - a,
              rz = z[i] - b;
            if (!sign) {
              if (i + 1 >= n) continue;
              const ex = x[i + 1] - x[i],
                ez = z[i + 1] - z[i];
              const f = -(rx * ex + rz * ez) / (ex * ex + ez * ez || 1);
              if (
                f < 0 ||
                f > 1 ||
                (rx + f * ex) ** 2 + (rz + f * ez) ** 2 > 0.53 ** 2
              )
                continue;
              const k = i + Math.round(f);
              if (!flags[k]) flags[k] = 1;
              continue;
            }
            const t = Math.min(l, Math.max(0, rx * tx + rz * tz));
            const d = (rx - t * tx) ** 2 + (rz - t * tz) ** 2;
            const cost = d + 0.7 * (1 - dot * dot);
            if (d > 0.63 ** 2 || cost > score[i]) continue;
            evidence[i] = dot < 0 ? -sign : sign;
            score[i] = cost;
          }
        }
    }
  }
  return selectSides(evidence, flags, length / (n - 1));
}

function required(geo: BufferGeometry) {
  const wanted = new Set<string>();
  const p = geo.attributes.position;
  // A 64-unit quadrant is assigned by source segment midpoint. Include
  // the half-length of even the longest accepted segment at a boundary.
  for (let k = 0; k < p.count; k += 32) {
    const x = p.getX(k),
      z = p.getZ(k);
    for (let u = Math.floor((x - 12) / 64); u <= Math.floor((x + 12) / 64); u++)
      for (
        let v = Math.floor((z - 12) / 64);
        v <= Math.floor((z + 12) / 64);
        v++
      ) {
        const id = 7008 + u + "-" + (3472 + v);
        if (index.has(id)) wanted.add(id);
      }
  }
  return [...wanted].sort();
}

// Compute once, never vote again when a side page leaves the view.
// Abort on leg change. A missing or slow page cannot delay playback
// indefinitely or move someone across the road later in a walk.
export function walkPlan(refresh: () => void) {
  let active: BufferGeometry | undefined,
    controller: AbortController | undefined;
  function clear() {
    active = undefined;
    controller?.abort();
    controller = undefined;
  }
  function update(geo: BufferGeometry, length: number) {
    if (active === geo) return;
    clear();
    active = geo;
    const data = geo.userData;
    if (!data.walk || length <= 230 || data.walkSides) return;
    const ids = required(geo);
    data.walkPages = ids.length;
    if (!ids.length) return;
    const life = (controller = new AbortController());
    // A partial corridor is not a reliable vote. Keep a single conservative
    // default through missing tiles. Dimensioned local bridges take priority.
    data.walkPlanStatus = "loading";
    const fallback = () => {
      if (active !== geo || controller !== life) return;
      data.walkPlanStatus = "fallback";
      data.walkSides = new Int8Array(geo.attributes.position.count / 2).fill(1);
      refresh();
    };
    const timer = setTimeout(() => {
      life.abort();
      fallback();
    }, 1800);
    const jobs = ids.map((id) =>
      optionalPage("a1", id, life.signal).then((r) => walkRows(id, r)),
    );
    void preparing(
      Promise.all(jobs)
        .then((values) => {
          if (life.signal.aborted || active !== geo) return;
          if (values.some((v) => !v)) return fallback();
          const rows = new Map(ids.map((id, i) => [id, values[i]!]));
          data.walkSides = prepare(geo, length, rows);
          data.walkPlanStatus = "ready";
          refresh();
        })
        .finally(() => clearTimeout(timer)),
    );
  }
  return { update, dispose: clear };
}
