import type { BufferGeometry } from "three";
import { preparing } from "../drive-assets.ts";
import files from "./tiles.json" with { type: "json" };
import { optionalPage, delivered } from "./supplement.ts";

type Variant = "a1" | "h1";
function required(geo: BufferGeometry, index: Set<string>, margin: number) {
  const wanted = new Set<string>();
  const p = geo.attributes.position;
  // One quadrant is ~4.4 km on a side. Include both the support radius
  // and the corner between two consecutive queries.
  const reach = margin + 1;
  for (let k = 0; k < p.count; k += 32) {
    const x = (p.getX(k) + p.getX(k + 1)) * 0.5,
      z = (p.getZ(k) + p.getZ(k + 1)) * 0.5;
    for (
      let u = Math.floor((x - reach) / 64);
      u <= Math.floor((x + reach) / 64);
      u++
    )
      for (
        let v = Math.floor((z - reach) / 64);
        v <= Math.floor((z + reach) / 64);
        v++
      ) {
        const id = 7008 + u + "-" + (3472 + v);
        if (index.has(id)) wanted.add(id);
      }
  }
  return [...wanted].sort();
}

// Life of one leg, including the initial preparation deadline. An
// incomplete corridor must not change either height or side mid-trip.
export function corridor<T>(
  type: Variant,
  margin: number,
  refresh: () => void,
  needed: (g: BufferGeometry, length: number) => boolean,
  receive: (id: string, data?: unknown[]) => T | undefined,
  start: (g: BufferGeometry, pages: number) => void,
  finish: (g: BufferGeometry, length: number, rows?: Map<string, T>) => void,
  prepared?: ReadonlyMap<string, T>,
) {
  const index = new Set(files[type]);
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
    if (!needed(geo, length)) return;
    const ids = required(geo, index, margin);
    if (!ids.length) return;
    start(geo, ids.length);
    const life = (controller = new AbortController());
    const apply = (data?: Map<string, T>) => {
      if (active !== geo || controller !== life) return;
      controller = undefined;
      finish(geo, length, data);
      refresh();
    };
    const cancel = () => {
      life.abort();
      apply();
    };
    const pending = new Set(ids);
    // On a busy frame the initial timer and the fetch callbacks can be
    // delivered out of order. A same-origin resource entry may already
    // record a completed transfer. Never count a previous trip, a stalled
    // response or an empty payload as a completed download.
    const requested = performance.now();
    const transferred = () => {
      for (const id of pending)
        if (!delivered(type, id, requested, 9000)) return false;
      return true;
    };
    const check = () => {
      if (life.signal.aborted) return;
      // Keep the normal body deadline. Only when the headers are
      // queued behind a long render and the complete payload is
      // already local, allow up to the profile's decode budget. Do
      // not extend a slow network request or reset the timer twice.
      if (!pending.size) timer = setTimeout(cancel, 1800);
      // Never resume a suspended trip's side/height request after
      // the original 9 s cutoff, even with a dated transfer record.
      else if (performance.now() - requested < 9000 && transferred()) {
        const elapsed = performance.now() - requested;
        const budget =
          elapsed > 2920
            ? Math.max(1800, Math.min(2900, 9000 - elapsed))
            : 1800;
        timer = setTimeout(cancel, budget);
      } else cancel();
    };
    let timer = setTimeout(() => {
      if (life.signal.aborted) return;
      const elapsed = performance.now() - requested;
      // A long WebGL task can queue the expired timer immediately before
      // a response already received by the browser. Yield once in that
      // case, leaving room for the body before initial scene preparation
      // ends. On a normal network timeout keep the original deadline.
      if (pending.size && elapsed > 2920 && elapsed < 9000 && !transferred())
        timer = setTimeout(check, 340);
      else check();
    }, 2700);
    const jobs = ids.map((id) => {
      const cached = prepared?.get(id);
      if (cached !== undefined) {
        pending.delete(id);
        return Promise.resolve(cached);
      }
      return optionalPage(type, id, life.signal, () => {
        pending.delete(id);
      }).then((data) => receive(id, data));
    });
    void preparing(
      Promise.all(jobs)
        .then((values) => {
          if (life.signal.aborted || active !== geo) return;
          if (values.some((v) => v === undefined)) return apply();
          apply(new Map(ids.map((id, i) => [id, values[i]!])));
        })
        .finally(() => clearTimeout(timer)),
    );
  }
  return { update, dispose: clear };
}
