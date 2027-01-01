// Browser checks must still fail for an eager load. The optional local map
// may reuse only an existing district of a previously served close-up tile.
import grid from "../detail-gsi-grid.json" with { type: "json" };
const allowed = new WeakMap();
export function rideResource(raw, i, urls) {
  return (
    !allowed.get(urls)?.has(i) &&
    /\/(?:trip|drive|launcher|kokusai|blocks|lanes|frontage|settlements|canopy|park-canopy|garden-canopy|street-gsi-data|wayside|car)(?:\/|\.|-)/.test(
      new URL(raw).pathname,
    )
  );
}

export function watchMapResources(base, urls) {
  const root = new URL(base),
    served = new Set(),
    shared = new Set(),
    readers = new Map();
  allowed.set(urls, shared);
  function relative(raw) {
    const u = new URL(raw);
    return u.origin === root.origin &&
      u.pathname.startsWith(root.pathname) &&
      !u.search &&
      !u.hash
      ? u.pathname.slice(root.pathname.length)
      : "";
  }
  return {
    response(raw, main, status) {
      if (!main || status !== 200) return;
      const key = /^streets\/(\d+-\d+)\.bin$/.exec(relative(raw))?.[1];
      if (!key || !Object.hasOwn(grid, key)) return;
      const [x, y] = key.split("-").map(Number);
      served.add((x >> 2) + "-" + (y >> 2));
    },
    request(raw, main, navigation) {
      if (main && navigation) {
        served.clear();
        readers.clear();
      }
      if (main && !navigation && served.size) {
        const path = relative(raw);
        const group = /^settlements\/(\d+-\d+)\.bin$/.exec(path)?.[1];
        const reader =
          /^assets\/(street-gsi-data|settlements)-[a-zA-Z0-9_-]{8}\.js$/.exec(
            path,
          )?.[1];
        if (reader && !readers.has(reader)) readers.set(reader, path);
        if ((reader && readers.get(reader) === path) || served.has(group))
          shared.add(urls.length);
      }
      urls.push(raw);
    },
  };
}
