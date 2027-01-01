import files from "./tiles.json" with { type: "json" };

// This is a sparse, optional join to the existing lane order. A truncated,
// mismatched or old response must never relabel another segment.
export type Detail = {
  // Left and right follow the stored way, not necessarily the trip.
  left?: number;
  right?: number;
  dm?: number;
  rank?: number;
  paint?: number;
  concrete?: number;
  layer?: number;
  reverse?: number;
  forward?: number;
  slabs?: number;
  stop?: number;
  start?: number;
  end?: number;
  marking?: number;
  tactile?: number;
  // Crossing footway used only for the direction of recorded markings.
  axis?: number;
  pair?: [number, number];
  foot?: number;
};
type Data = { details: Map<number, Detail>; rails: number[][] };
const valid = (v: number, a: number, b: number) =>
  Number.isSafeInteger(v) && v >= a && v <= b;

// Rendering can delay delivery of a completed same-origin response past
// its timer. A non-empty transfer from this request can get one turn to
// finish decoding. Never use the timing entry itself as the payload.
export function delivered(
  type: string,
  id: string,
  requested: number,
  limit: number,
  maxBytes = Infinity,
) {
  if (typeof document === "undefined" || !performance.getEntriesByName)
    return false;
  const url = new URL("./roads/" + type + "/" + id + ".bin", document.baseURI);
  const hit = performance.getEntriesByName(url.href, "resource").at(-1) as
    | PerformanceResourceTiming
    | undefined;
  return (
    !!hit &&
    hit.startTime >= requested &&
    hit.responseEnd > 0 &&
    hit.responseEnd >= hit.startTime &&
    hit.responseEnd - requested <= limit &&
    hit.encodedBodySize > 0 &&
    hit.encodedBodySize <= maxBytes
  );
}

export async function optionalPage(
  type: "v2" | "w1" | "s1" | "b2" | "t1" | "a1" | "h1" | "l1" | "p1",
  id: string,
  life: AbortSignal,
  received?: () => void,
  hints?: { speculative?: boolean; defer?: () => boolean },
) {
  if (life.aborted || !files[type].includes(id)) return;
  // A blocking render may postpone delivery of a completed fetch. The
  // first-paint budget is separate from the lifetime of the response.
  const task = new AbortController();
  const stop = () => task.abort();
  life.addEventListener("abort", stop, { once: true });
  // Bridge profiles can shift the eye by several metres. Give a slow
  // phone time to fetch one before initial paint, but stay well inside
  // the player's 12 s escape deadline even on a missing response.
  const grade = type === "b2" || type === "t1";
  const requested = performance.now();
  const limit = grade ? 4500 : 15000;
  const complete = () => delivered(type, id, requested, limit);
  // A long first frame can delay the fetch notification even after
  // transfer. Only an unread grade may survive the original deadline.
  // It must be ready before the lane data needs it (see pages.ts).
  let until = 0;
  const finish = () => {
    if (task.signal.aborted) return;
    if (
      grade &&
      !until &&
      hints?.defer &&
      delivered(type, id, requested, limit, 16384) &&
      hints.defer()
    ) {
      until = performance.now() + 15000;
      timer = setTimeout(stop, 15000);
    } else stop();
  };
  const expire = () => {
    if (task.signal.aborted) return;
    // A busy draw can also delay decoding of s1 or p1 on foot. Give it one
    // turn only for bytes already transferred within the original
    // deadline. Never extend an unfinished network request.
    if ((grade || type === "s1" || type === "p1") && complete())
      timer = setTimeout(finish, 1800);
    else stop();
  };
  let timer = setTimeout(() => {
    // Some browsers publish a completed resource one task later.
    if (grade && performance.now() - requested > 4720 && !complete())
      timer = setTimeout(expire, 340);
    else expire();
  }, limit);
  try {
    const r = await fetch("./roads/" + type + "/" + id + ".bin", {
      signal: task.signal,
      priority:
        type === "a1" || type === "h1" || grade
          ? "high"
          : hints?.speculative
            ? "low"
            : "auto",
    });
    if (!r.ok || !r.body) return;
    received?.();
    let body = r.body;
    if (grade) {
      // Each current grade file is under 6 KiB. Detach completed bytes
      // from the network deadline before starting asynchronous inflate.
      // A long WebGL render can queue fetch fulfillment, the expired
      // header timer and the body read on successive tasks. Never let
      // the old timer abort a completed response between the two. A
      // stalled body still has its own deadline and tile lifetime.
      if (!until) {
        clearTimeout(timer);
        const elapsed = performance.now() - requested;
        // Never bring the initial deadline forward on a fast response.
        timer = setTimeout(finish, Math.max(2900, 4500 - elapsed));
      }
      const bytes = await r.arrayBuffer();
      clearTimeout(timer);
      if (
        task.signal.aborted ||
        bytes.byteLength > 16384 ||
        (until && performance.now() > until)
      )
        return;
      body = new Blob([bytes]).stream();
    }
    const data = await new Response(
      body.pipeThrough(new DecompressionStream("gzip")),
    ).json();
    if (life.aborted) return;
    if (
      Array.isArray(data) &&
      data[0] === (type === "v2" || type === "b2" ? 2 : 1)
    )
      return data;
  } catch {
    // Local tiles, an older build or offline mode. Never block the route.
  } finally {
    clearTimeout(timer);
    life.removeEventListener("abort", stop);
  }
}

export function readLights(id: string, packet: unknown) {
  const points: number[][] = [];
  if (
    !Array.isArray(packet) ||
    packet.length !== 3 ||
    packet[0] !== 1 ||
    packet[1] !== id ||
    !files.p1.includes(id)
  )
    return points;
  const rows = packet[2];
  if (!Array.isArray(rows) || rows.length > 2048) return points;
  const [a, b] = id.split("-").map(Number);
  let prev = -1;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 3) return [];
    const [i, u, v] = row;
    if (
      !valid(i, prev + 1, 999999) ||
      !valid(u, 0, 88319) ||
      !valid(v, 0, 88319)
    )
      return [];
    points.push([((a - 3504) * 88320 + u) / 10, ((b - 1736) * 88320 + v) / 10]);
    prev = i;
  }
  return points;
}

export async function matchingPage(bytes: ArrayBuffer, hash: unknown) {
  if (
    typeof hash !== "string" ||
    hash.length !== 64 ||
    !globalThis.crypto?.subtle
  )
    return false;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return (
    Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("") === hash
  );
}

export async function readDetails(
  bytes: ArrayBuffer,
  rows: number[][],
  packet?: unknown[],
): Promise<Data | undefined> {
  if (
    !packet ||
    packet[0] !== 2 ||
    packet[2] !== rows.length ||
    packet.length !== 7 ||
    !globalThis.crypto?.subtle
  )
    return;
  const [, hash, , lines, points, refs, rails] = packet;
  if (
    !Array.isArray(lines) ||
    !Array.isArray(points) ||
    !Array.isArray(refs) ||
    !Array.isArray(rails)
  )
    return;
  if (!(await matchingPage(bytes, hash))) return;

  const details = new Map<number, Detail>();
  let last = -1;
  for (const row of lines) {
    if (!Array.isArray(row) || row.length < 2 || row.length > 12) return;
    const [
      i,
      left = 0,
      right = 0,
      dm = 0,
      rank = 0,
      paint = 0,
      concrete = 0,
      layer = 0,
      reverse = 0,
      forward = 0,
      slabs = 0,
      stop = 0,
    ] = row;
    if (
      !valid(i, last + 1, rows.length - 1) ||
      rows[i][0] <= 0 ||
      !valid(left, 0, 4) ||
      !valid(right, 0, 4) ||
      !(dm === 0 || valid(dm, 15, 160)) ||
      !(valid(rank, 0, 5) || valid(rank, 11, 15)) ||
      !valid(paint, 0, 2) ||
      !valid(concrete, 0, 1) ||
      !valid(layer, -4, 4) ||
      !valid(reverse, 0, 1) ||
      !valid(forward, 0, 6) ||
      !valid(slabs, 0, 15) ||
      !valid(stop, 0, 3)
    )
      return;
    last = i;
    details.set(i, {
      left,
      right,
      dm,
      rank,
      paint,
      concrete,
      layer,
      reverse,
      forward,
      slabs,
      stop,
    });
  }
  last = -1;
  for (const row of points) {
    if (!Array.isArray(row) || row.length < 2 || row.length > 4) return;
    const [i, bits, a, b] = row;
    if (
      !valid(i, last + 1, rows.length - 1) ||
      rows[i][0] >= 0 ||
      !valid(bits, 1, 11)
    )
      return;
    last = i;
    const detail: Detail = { marking: bits & 3, tactile: bits >> 2 };
    if (row.length > 2) {
      if ((bits & 3) < 2) return;
      if (row.length === 3) {
        if (!valid(a, 0, 179)) return;
        detail.axis = a;
      } else {
        if (
          !valid(a, -39, 39) ||
          !valid(b, -39, 39) ||
          Math.hypot(a, b) < 8 ||
          Math.hypot(a, b) > 39
        )
          return;
        detail.pair = [a, b];
      }
    }
    details.set(i, detail);
  }
  last = -1;
  for (const row of refs) {
    if (!Array.isArray(row) || row.length !== 3) return;
    const [i, start, end] = row;
    if (
      !valid(i, last + 1, rows.length - 1) ||
      rows[i][0] <= 0 ||
      !valid(start, 0, 1e12) ||
      !valid(end, 0, 1e12)
    )
      return;
    last = i;
    const detail = details.get(i) ?? {};
    detail.start = start;
    detail.end = end;
    details.set(i, detail);
  }
  for (const line of rails)
    if (
      !Array.isArray(line) ||
      line.length !== 4 ||
      line.some((v) => !valid(v, -32768, 163840))
    )
      return;
  return { details, rails };
}

export function readPaths(id: string, packet?: unknown[]): number[][] {
  if (!packet || packet.length !== 3 || packet[0] !== 1 || packet[1] !== id)
    return [];
  const rows = packet[2];
  if (!Array.isArray(rows)) return [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 5) return [];
    const [x, z, dx, dz, bits] = row;
    if (
      !valid(x, -8192, 40960) ||
      !valid(z, -8192, 40960) ||
      !valid(dx, -16384, 16384) ||
      !valid(dz, -16384, 16384) ||
      (!dx && !dz) ||
      !valid(bits, 1, 11) ||
      !(bits & 3) ||
      bits & 4
    )
      return [];
  }
  return rows;
}

// An s1 record starts with the finish, bridge flag, signed level and
// optional literal width. The following positions use delta coding.
export function readSides(id: string, packet?: unknown[]): number[][] {
  if (!packet || packet.length !== 3 || packet[0] !== 1 || packet[1] !== id)
    return [];
  const rows = packet[2];
  if (!Array.isArray(rows)) return [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5 || !(row.length % 2)) return [];
    let [code, x, z] = row;
    const slab = code & 7,
      dm = code >> 8;
    if (
      !valid(code, 2, 12973) ||
      slab < 2 ||
      slab > 5 ||
      ((code >> 4) & 15) > 10 ||
      (dm && dm < 8) ||
      !valid(x, -2048, 10240) ||
      !valid(z, -2048, 10240)
    )
      return [];
    for (let k = 3; k < row.length; k += 2) {
      const a = row[k],
        b = row[k + 1];
      if (!valid(a, -446, 446) || !valid(b, -446, 446) || (!a && !b)) return [];
      x += a;
      z += b;
      if (!valid(x, -2048, 10240) || !valid(z, -2048, 10240)) return [];
    }
  }
  return rows;
}
