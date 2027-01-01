import type { BufferGeometry } from "three";
import index from "../../map-index.json";
import paths from "./tiles.json" with { type: "json" };
import { preparing } from "../drive-assets";
import { readBores, type Bore } from "./bores.ts";
import { formationCandidate } from "./formations.ts";
import { readSpans, type Span } from "./spans.ts";
import { BRIDGE, UNPAVED } from "../street-profile.ts";
import { tracePaint } from "./paint-phase.ts";
import type { Segment } from "./network.ts";
import {
  optionalPage,
  readDetails,
  readLights,
  readPaths,
  readSides,
} from "./supplement.ts";
import { sideSegments, type SideSegment } from "./sidewalks.ts";

type Cells = Map<number, Segment[]>;
type Profile = () => ReturnType<typeof optionalPage>;
type Tile = {
  roads: Cells;
  lights?: number[][];
  spans?: Span[];
  bores?: Bore[];
  borePacket?: Profile;
  boreBase?: { data: ArrayBuffer; rows: number[][] };
  packet?: Profile;
  bridge?: { data: ArrayBuffer; rows: number[][]; links: Segment[] };
  paths?: Cells;
  rails: Segment[];
  life: AbortController;
};

// Hold initial paint briefly to coalesce a fast supplemental response.
// If slower, show the ordinary road first. The request may still supply
// attributes for this exact tile later, including while paused after seek.
async function firstFrame(job: Promise<void>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const elapsed = new Promise<void>((done) => {
    timer = setTimeout(done, ms);
  });
  try {
    await Promise.race([job, elapsed]);
  } finally {
    clearTimeout(timer);
  }
}
const cell = (x: number, z: number) => Math.floor(x) * 65536 + Math.floor(z);

function insert(cells: Cells, row: Segment) {
  const [, x, z, X, Z] = row;
  for (let i = Math.floor(Math.min(x, X)); i <= Math.max(x, X); i++)
    for (let j = Math.floor(Math.min(z, Z)); j <= Math.max(z, Z); j++) {
      const id = cell(i, j);
      let values = cells.get(id);
      if (!values) cells.set(id, (values = []));
      values.push(row);
    }
}

// A driver may seek between islands or switch from the car to a walk
// without reloading the scene. Bound both caches, ignore late responses,
// and keep the visible set independent of which tiles were seen before.
export function roadPages(
  refresh: () => void,
  observe?: (job: Promise<void>) => void,
  profiles?: ReadonlyMap<string, unknown[]>,
  passProfiles?: ReadonlyMap<string, unknown[]>,
) {
  // The offline model measures the final state, even when gzip or the
  // digest finishes after the first paint. Do not extend the player's
  // initial wait or disable the actual late-response path in tests.
  function preview(job: Promise<void>, ms: number) {
    observe?.(job);
    return firstFrame(job, ms);
  }
  const localProfile = (type: "b2" | "t1", id: string) =>
    (type === "b2" ? profiles : passProfiles)?.get(id);
  function request(type: "b2" | "t1", id: string, signal: AbortSignal) {
    const packet = {
      used: false,
      ready: false,
      late: false,
      data: optionalPage(type, id, signal, undefined, {
        defer(): boolean {
          if (packet.used) return false;
          packet.late = true;
          return true;
        },
      }),
    };
    void packet.data.then(() => {
      packet.ready = true;
    });
    return packet;
  }
  const known = new Set(index);
  const limits: Record<string, number[][]> = paths.spanLimits;
  const tunnels: Record<string, number[][]> = paths.boreLimits;
  const lampLimits: Record<string, number[]> = paths.lightBounds;
  const cache = new Map<string, Tile>();
  // A seek keeps old neighbourhoods warm. Apply their late responses
  // to the cached data, but rebuild only for the currently used tiles.
  const active = new Set<Tile>();
  // A full-screen software draw can delay JavaScript long enough for a
  // distant seek's grade request to time out even on localhost. Warm
  // only small profiles whose bounds meet this route. No lane pages,
  // no extra wait on first paint, no change until the actual street page
  // is available for the digest and row/coordinate checks below.
  const warmed = new Map<string, ReturnType<typeof request>>();
  const life = new AbortController();
  let planned: BufferGeometry | undefined;
  function prime(g: BufferGeometry, length: number) {
    if (g === planned) return;
    planned = g;
    if (length < 850) return;
    // Do not spend data on distant pavements when the device
    // requests a reduced transfer or reports a slow connection.
    const link = (
      globalThis.navigator as
        | { connection?: { saveData?: boolean; effectiveType?: string } }
        | undefined
    )?.connection;
    const warmWalk =
      g.userData.walk &&
      !link?.saveData &&
      link?.effectiveType !== "2g" &&
      link?.effectiveType !== "slow-2g";
    const p = g.attributes.position,
      n = p.count / 2 - 1;
    const stride = Math.max(1, Math.floor((20 * n) / length));
    const want = (
      type: "b2" | "t1",
      id: string,
      boxes: number[][] | undefined,
      x: number,
      z: number,
    ) => {
      if (!boxes || localProfile(type, id)) return;
      const key = type + "/" + id;
      if (warmed.has(key)) return;
      const page = cache.get(id);
      if (
        page &&
        (type === "b2"
          ? page.packet || page.spans
          : page.borePacket || page.bores)
      )
        return;
      if (
        !boxes.some(
          ([a, b, c, d]) =>
            x >= a - 0.5 && x <= c + 0.5 && z >= b - 0.5 && z <= d + 0.5,
        )
      )
        return;
      const job = request(type, id, life.signal);
      warmed.set(key, job);
      void job.data.then((data) => {
        if (!data && warmed.get(key) === job) warmed.delete(key);
      });
    };
    for (let i = 0; ; i = Math.min(n, i + stride)) {
      const k = i * 2,
        x = (p.getX(k) + p.getX(k + 1)) * 0.5,
        z = (p.getZ(k) + p.getZ(k + 1)) * 0.5;
      for (
        let a = Math.floor((x - 0.5) / 128);
        a <= Math.floor((x + 0.5) / 128);
        a++
      )
        for (
          let b = Math.floor((z - 0.5) / 128);
          b <= Math.floor((z + 0.5) / 128);
          b++
        ) {
          const id = 3504 + a + "-" + (1736 + b);
          want("t1", id, tunnels[id], x, z);
          want("b2", id, limits[id], x, z);
        }
      // A seek can expose the default verge before s1 arrives, moving
      // a stationary walker several metres. Use only spare slots, near
      // the walking route, without extending the first-frame deadline.
      if (warmWalk && sides.size < 6) sidewalks(x, z, true);
      if (i === n) break;
    }
  }
  function profile(type: "b2" | "t1", id: string, signal: AbortSignal) {
    // Bundled profiles take the same validation path. Neither coverage
    // nor the terrain digest can stand in for lane data validation.
    const local = localProfile(type, id);
    if (local) return () => Promise.resolve(local);
    const job = warmed.get(type + "/" + id);
    const packet = job ?? request(type, id, signal);
    const data = job
      ? job.data.then((bytes) =>
          bytes || job.late ? bytes : optionalPage(type, id, signal),
        )
      : packet.data;
    // Consume at the original join with validated lane rows. If a
    // notification is still missing past the deadline, skip it exactly
    // as before. Never hold paint or revise an already published tile.
    return () => {
      packet.used = true;
      return packet.late && !packet.ready ? Promise.resolve(undefined) : data;
    };
  }
  type SidePage = {
    life: AbortController;
    view: number;
    rows?: number[][];
    segments: SideSegment[];
  };
  const sides = new Map<string, SidePage>();
  const hasSides = new Set(paths.s1);
  let sideView = 0;
  function sidewalks(x: number, z: number, warm = false) {
    const view = warm ? -1 : ++sideView;
    const reach = warm ? 1 : 5;
    const lines: SideSegment[] = [];
    // One quarter of a lanes tile per axis. 345 m covers the active
    // neighbourhood plus a 65 m update step and the maximum 61 m
    // midpoint displacement of an s1 piece. No walk graph needed.
    for (
      let u = Math.floor((x - reach) / 32);
      u <= Math.floor((x + reach) / 32);
      u++
    )
      for (
        let v = Math.floor((z - reach) / 32);
        v <= Math.floor((z + reach) / 32);
        v++
      ) {
        const id = 14016 + u + "-" + (6944 + v);
        if (!hasSides.has(id)) continue;
        const hit = sides.get(id);
        if (warm && (hit || sides.size >= 6)) continue;
        if (!hit) {
          const life = new AbortController();
          const page: SidePage = { life, view, segments: [] };
          sides.set(id, page);
          const job = optionalPage("s1", id, life.signal, undefined, {
            speculative: warm,
          }).then((packet) => {
            if (life.signal.aborted || sides.get(id) !== page) return;
            page.rows = readSides(id, packet);
            if (page.rows.length) {
              if (page.view === sideView) refresh();
            } else if (warm) sides.delete(id);
          });
          if (warm) observe?.(job);
          else void preparing(preview(job, 150));
        } else {
          hit.view = view;
          // A future page may never be visited. Expand the validated
          // coordinate rows only when the first query actually uses it.
          if (hit.rows) {
            hit.segments = sideSegments(hit.rows, u * 32, v * 32);
            delete hit.rows;
          }
          sides.delete(id);
          sides.set(id, hit);
          for (const e of hit.segments)
            if (
              Math.abs(e.x + 0.5 * e.u - x) < 6 + Math.abs(0.5 * e.u) &&
              Math.abs(e.z + 0.5 * e.v - z) < 6 + Math.abs(0.5 * e.v)
            )
              lines.push(e);
        }
      }
    while (sides.size > 6) {
      // Discard a speculative page before any page already visited.
      const [k, old] =
        [...sides].find(([, page]) => page.view < 0) ??
        sides.entries().next().value!;
      sides.delete(k);
      old.life.abort();
    }
    return lines;
  }
  function applySpans(id: string, u: number, v: number, page: Tile) {
    const { bridge, packet } = page;
    if (!bridge || !packet) return;
    page.spans = [];
    delete page.bridge;
    delete page.packet;
    const { data, rows, links } = bridge;
    void preparing(
      packet()
        .then((message) => readSpans(data, rows, u, v, message))
        .then((spans) => {
          if (!spans || cache.get(id) !== page) return;
          for (const span of spans)
            for (const [i, k] of span.rows) {
              const e = links[i],
                a = span.line[k],
                b = span.line[k + 1];
              const forward = e[1] * 128 === a[0] && e[2] * 128 === a[1];
              e[7] = {
                span,
                start: forward ? a[2] : b[2],
                end: forward ? b[2] : a[2],
              };
            }
          for (const span of spans)
            for (const bank of span.banks ?? [])
              bank.rows.forEach((i, k) => {
                const a = bank.line[k][2],
                  b = bank.line[k + 1][2];
                links[i][8] = {
                  bank,
                  start: bank.end ? a : b,
                  end: bank.end ? b : a,
                };
              });
          page.spans = spans;
          if (active.has(page)) refresh();
        })
        .catch(() => {}),
    );
  }
  function applyBores(id: string, u: number, v: number, page: Tile) {
    const { boreBase, borePacket } = page;
    if (!boreBase || !borePacket) return;
    page.bores = [];
    delete page.boreBase;
    delete page.borePacket;
    void preparing(
      borePacket()
        .then((data) => readBores(boreBase.data, boreBase.rows, u, v, data))
        .then((result) => {
          if (result?.length && cache.get(id) === page) {
            page.bores = result;
            if (active.has(page)) refresh();
          }
        })
        .catch(() => {}),
    );
  }
  async function lanes(id: string, u: number, v: number, page: Tile) {
    const { signal } = page.life;
    const packet = optionalPage("v2", id, signal);
    try {
      const response = await fetch("./lanes/" + id + ".bin", { signal });
      if (!response.ok || !response.body || cache.get(id) !== page) return;
      const data = await new Response(
        response.body.pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
      const rows: number[][] = JSON.parse(new TextDecoder().decode(data));
      if (cache.get(id) !== page) return;
      const links: Segment[] = [];
      for (let i = 0; i < rows.length; i++) {
        const [k, a, b, c = a, d = b, flags = 0] = rows[i];
        const row: Segment = [
          k,
          u * 128 + a / 128,
          v * 128 + b / 128,
          u * 128 + c / 128,
          v * 128 + d / 128,
          flags,
        ];
        links.push(row);
        insert(page.roads, row);
      }
      tracePaint(links, id);
      if (paths.b2.includes(id)) {
        // Retain only the lane bytes for the digest and references to
        // candidate rows. A long drive can enter a bridge approach well
        // after fetching its street tile. No second request for lanes.
        const fill = paths.formations.includes(id);
        const chords: number[][] = new Array(rows.length),
          edges: Segment[] = [];
        for (let i = 0; i < rows.length; i++)
          if (rows[i][5] & BRIDGE || (fill && formationCandidate(rows[i]))) {
            chords[i] = rows[i];
            edges[i] = links[i];
          }
        if (edges.length) {
          page.bridge = { data, rows: chords, links: edges };
          applySpans(id, u, v, page);
        }
      }
      if (tunnels[id]) {
        const cut: number[][] = new Array(rows.length);
        for (let i = 0; i < rows.length; i++)
          if (rows[i][0] > 10) cut[i] = rows[i];
        page.boreBase = { data, rows: cut };
        applyBores(id, u, v, page);
      }
      let published = false;
      const enrich = packet
        .then((message) => {
          if (signal.aborted || !message) return;
          return readDetails(data, rows, message);
        })
        .then((extra) => {
          if (!extra || cache.get(id) !== page) return;
          for (const [i, detail] of extra.details) links[i][6] = detail;
          for (const [x, z, X, Z] of extra.rails)
            page.rails.push([
              0,
              u * 128 + x / 1024,
              v * 128 + z / 1024,
              u * 128 + X / 1024,
              v * 128 + Z / 1024,
              0,
            ]);
          if (published && active.has(page)) refresh();
        })
        .catch(() => {
          /* Keep original rows after a failed check. */
        });
      await preview(enrich, 50);
      published = true;
      if (active.has(page)) refresh();
    } catch {
      // No retry loop on a missing source tile. Keep the route fallback.
    }
  }
  async function walk(id: string, u: number, v: number, page: Tile) {
    const rows = readPaths(id, await optionalPage("w1", id, page.life.signal));
    if (cache.get(id) !== page || !rows.length) return;
    for (const [a, b, dx, dz, bits] of rows) {
      const x = u * 128 + a / 256,
        z = v * 128 + b / 256;
      insert(page.paths!, [
        2,
        x,
        z,
        x + dx / 256,
        z + dz / 256,
        bits & 8 ? UNPAVED : 0,
        { foot: bits & 7 },
      ]);
    }
    if (active.has(page)) refresh();
  }
  async function lamps(id: string, page: Tile) {
    const rows = readLights(id, await optionalPage("p1", id, page.life.signal));
    if (!rows.length || page.life.signal.aborted || cache.get(id) !== page)
      return;
    page.lights = rows;
    if (active.has(page)) refresh();
  }
  function around(x: number, z: number, walking: boolean) {
    active.clear();
    const near = new Set<Segment>(),
      withinReach = new Set<Segment>(),
      foot = new Set<Segment>(),
      spans: Span[] = [],
      bores: Bore[] = [],
      lights: number[][] = [],
      rails: Segment[] = [];
    const centre = cell(x, z);
    for (
      let u = Math.floor((x - 13) / 128);
      u <= Math.floor((x + 13) / 128);
      u++
    ) {
      for (
        let v = Math.floor((z - 13) / 128);
        v <= Math.floor((z + 13) / 128);
        v++
      ) {
        const id = 3504 + u + "-" + (1736 + v);
        if (!known.has(id) && !(walking && paths.w1.includes(id))) continue;
        let page = cache.get(id);
        if (!page) {
          page = { roads: new Map(), rails: [], life: new AbortController() };
          cache.set(id, page);
          if (known.has(id)) void preparing(lanes(id, u, v, page));
        } else {
          cache.delete(id);
          cache.set(id, page);
        }
        active.add(page);
        if (
          !page.spans &&
          !page.packet &&
          limits[id]?.some(
            ([a, b, c, d]) =>
              x >= a - 13 && z >= b - 13 && x <= c + 13 && z <= d + 13,
          )
        ) {
          // In range from the start: race lanes and the small packet.
          // On approach from outside: reuse the already verified tile.
          page.packet = profile("b2", id, page.life.signal);
          applySpans(id, u, v, page);
        }
        if (
          !page.bores &&
          !page.borePacket &&
          tunnels[id]?.some(
            ([a, b, c, d]) =>
              x >= a - 13 && z >= b - 13 && x <= c + 13 && z <= d + 13,
          )
        ) {
          page.borePacket = profile("t1", id, page.life.signal);
          applyBores(id, u, v, page);
        }
        if (walking) {
          const box = lampLimits[id],
            a = x - u * 128,
            b = z - v * 128;
          if (
            box &&
            a >= box[0] - 5 &&
            a <= box[2] + 5 &&
            b >= box[1] - 5 &&
            b <= box[3] + 5
          ) {
            if (!page.lights) {
              page.lights = [];
              void preparing(preview(lamps(id, page), 150));
            }
            for (const p of page.lights)
              if (
                Math.abs(x * 69 - p[0]) <= 250 &&
                Math.abs(z * 69 - p[1]) <= 250
              )
                lights.push(p);
          }
        }
        if (walking && !page.paths && paths.w1.includes(id)) {
          page.paths = new Map();
          void preparing(preview(walk(id, u, v, page), 300));
        }
        for (let i = -11; i <= 11; i++)
          for (let j = -11; j <= 11; j++) {
            const k = centre + i * 65536 + j;
            for (const row of page.roads.get(k) ?? []) {
              if (Math.abs(i) <= 5 && Math.abs(j) <= 5) near.add(row);
              withinReach.add(row);
            }
            if (walking && page.paths)
              for (const row of page.paths.get(k) ?? []) foot.add(row);
          }
        if (page.spans) spans.push(...page.spans);
        if (page.bores) bores.push(...page.bores);
        for (const row of page.rails)
          if (Math.abs(row[1] - x) < 4 && Math.abs(row[2] - z) < 4)
            rails.push(row);
      }
    }
    // At most four tiles intersect the window. Keep neighbours warm on
    // a boundary without retaining a full cross-island route's data.
    while (cache.size > 6) {
      const [key, old] = cache.entries().next().value!;
      cache.delete(key);
      old.life.abort();
    }
    return {
      near,
      withinReach,
      foot,
      lights,
      rails,
      spans,
      bores,
      sides: sidewalks(x, z),
    };
  }
  return {
    around,
    prime,
    dispose() {
      life.abort();
      warmed.clear();
      planned = undefined;
      for (const page of cache.values()) page.life.abort();
      active.clear();
      cache.clear();
      for (const page of sides.values()) page.life.abort();
      sides.clear();
    },
  };
}
