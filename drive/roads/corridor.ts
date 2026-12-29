import type { BufferGeometry } from "three";
import { preparing } from "../drive-assets.ts";
import files from "./tiles.json" with { type: "json" };
import { optionalPage } from "./supplement.ts";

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
    let headers = 0;
    // Keep the original budget when even one response is missing.
    // When every tile has answered, give the small compressed bodies
    // a separate, bounded window to drain off a busy render queue.
    let timer = setTimeout(() => {
      if (headers === ids.length) timer = setTimeout(cancel, 1800);
      else cancel();
    }, 2700);
    const jobs = ids.map((id) => {
      const cached = prepared?.get(id);
      if (cached !== undefined) {
        headers++;
        return Promise.resolve(cached);
      }
      return optionalPage(type, id, life.signal, () => {
        headers++;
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
