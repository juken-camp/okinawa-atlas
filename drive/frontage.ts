import { officeReturn } from "./office-return.ts";
import {attachShelters,extraShelters,shelter} from "./open-sided.ts";
import { packed } from "../locality.ts";
import { attachStores, storeAt } from "./store-survey.ts";
import { attachStructures, structure } from "./structure-use.ts";
import { districtFinishes, roofFinish } from "./roof-finish.ts";
import {
  attachFirmHeights,
  readSettlement,
  regionalHeight,
} from "./settlements.ts";
import surveyIndex from "./settlements.json" with { type: "json" };
import audit from "../scripts/plateau-audit.json" with { type: "json" };
// Index-aligned metadata is kept out of the survey footprint arrays. Extra
// geometry is available without sending a route or tile ID to another host.
type Frontage = [number, number[][], number[], number[][], number?];
const facings = new WeakMap<number[], number>();
const localGsi = new WeakSet<number[]>();
// Only the ordered prefix verified against the 211 original PLATEAU B3DMs
// is from the survey. OSM neighbours in these same files follow that prefix.
const plateau = new WeakSet<number[]>();
export function markSurvey(key: string, rows: number[][]) {
  const count = audit[key as keyof typeof audit]?.rows ?? 0;
  if (rows.length < count) return;
  for (let i = 0; i < count; i++) plateau.add(rows[i]);
  attachFirmHeights(key, 0, rows, count);
  attachStructures(key, rows, count);
  attachShelters(key, rows, count);
  attachStores(key, 0, rows);
}
const schoolArea = new WeakSet<number[]>();
const regional = new WeakMap<number[], number>();
// Keep the actual survey code alongside each original record. Only the
// entrance direction, based on nearby recorded streets, is an estimate.
export function attachSurvey(data: ArrayBuffer, key: string) {
  const n = surveyIndex[key as keyof typeof surveyIndex];
  if (!n) throw new Error("未収録の建物区画です");
  const verified = readSettlement(data, key, n, (shape, edge, code) => {
    localGsi.add(shape);
    regional.set(shape, code);
    facings.set(shape, 8 * (edge + 1));
  });
  attachStores(key, 2, verified);
  return verified;
}
async function extraSurvey(key: string) {
  if (!Object.hasOwn(surveyIndex, key)) return [];
  // An optional survey request cannot hold the first street scene hostage.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const r = await fetch("./settlements/" + key + ".bin", {
      signal: controller.signal,
    });
    if (!r.ok || !r.body) return [];
    return attachSurvey(
      await new Response(
        r.body.pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer(),
      key,
    );
  } finally {
    clearTimeout(timeout);
  }
}

export function combine(rows: number[][], data?: Frontage, key?: string) {
  if (
    !data ||
    data[0] !== rows.length ||
    data[2].length !== rows.length + data[1].length
  )
    return rows;
  const all = rows.concat(data[1]);
  // The optional suffix uses verified GSI rings from school-detail tiles.
  // Older files still carry the first four fields without a suffix.
  const recent = data[4] ?? 0;
  if (!Number.isInteger(recent) || recent < 0 || recent > data[1].length)
    return rows;
  if (key) attachFirmHeights(key, 1, data[1], 0);
  for (const b of data[1]) localGsi.add(b);
  for (let i = all.length - recent; i < all.length; i++) schoolArea.add(all[i]);
  for (let i = 0; i < all.length; i++) facings.set(all[i], data[2][i]);
  return all;
}

// The departure block can be requested before the WebGL scene exists.
// Only these two files are useful before the material and landmark tables
// are ready. Keep the response local to the caller and consume it once.
export function primaryFacades(key: string) {
  return Promise.all([
    packed<number[][]>("blocks/" + key),
    packed<Frontage>("frontage/" + key).catch(() => undefined),
  ]).catch(() => undefined);
}

// Start optional survey and baseline concurrently. If the first frame is
// ready, late data can update its own cells, never stall or replace a scene.
export async function district(
  key: string,
  later?: (rows: number[][], finishOnly?: boolean) => void,
  earlyPair?: ReturnType<typeof primaryFacades>,
) {
  let ready = false;
  let early: number[][] = [];
  const finish = districtFinishes(key, (rows) => {
    if (ready) later?.(rows, true);
  });
  let canopies: number[][] = [];
  // Independently stream open roofs. Do not mix the rows into PLATEAU,
  // the address registry or the indexed roof-colour survey.
  const extra = extraShelters(key).then((rows) => {
    if (ready && rows.length) later?.(rows);
    else canopies = rows;
  });
  const more = extraSurvey(key)
    .catch(() => [])
    .then((rows) => {
      if (rows.length) finish.add(2, rows);
      if (ready && rows.length) later?.(rows);
      else early = rows;
    });
  // A failed early attempt must not poison the ordinary request.
  const pair = (earlyPair && (await earlyPair)) || (await primaryFacades(key));
  if (!pair) throw Error(key);
  const [base, data] = pair;
  if (!later) await Promise.all([more, extra, finish.ready]);
  markSurvey(key, base);
  const rows = combine(base, data, key);
  finish.add(0, base);
  if (data && rows !== base) {
    attachStores(key, 1, data[1]);
    finish.add(1, data[1]);
  }
  ready = true;
  return {
    rows: rows.concat(early, canopies),
    lots: (data?.[3] || []) as number[][],
  };
}

// Select one transverse wall using only this ring and its likely frontage.
// The stair is illustrative. Nothing about access or actual facilities is
// inferred for a recorded entrance, school, shop, home or industrial site.
function stairSide(b: number[], front: number) {
  const n = (b.length - 1) / 2;
  if (n < 4 || front < 0 || front >= n || n % 1) return 0;
  const a = 1 + front * 2, d = 1 + ((front + 1) % n) * 2;
  const fx = b[d] - b[a], fz = b[d + 1] - b[a + 1];
  const scale = (69 / 128) ** 2, depth = fx * fx + fz * fz;
  if (depth * scale < 25) return 0;
  let best = 0, side = 0;
  for (let i = 0; i < n; i++) {
    if (i === front) continue;
    const j = 1 + i * 2, k = 1 + ((i + 1) % n) * 2;
    const dx = b[k] - b[j], dz = b[k + 1] - b[j + 1];
    const width = dx * dx + dz * dz;
    if (width * scale < 7.65 ** 2 || width * scale > 21 ** 2 ||
        width > 2.25 * depth) continue;
    const cross = fx * dz - fz * dx;
    if (cross * cross < .58 * width * depth) continue;
    // Prefer an orthogonal return. Keep the sign of the end furthest
    // from the frontage even if the polygon's winding is reversed.
    const score = Math.abs(cross);
    if (score > best) {
      const start = fx * (b[j + 1] - b[a + 1]) - fz * (b[j] - b[a]);
      side = Math.abs(start) > Math.abs(start + cross) ? i + 1 : -i - 1;
      best = score;
    }
  }
  return side;
}

export function appearance(b: number[], variant: number) {
  const code = facings.get(b) ?? 0;
  const use = code & 7;
  const edge = (code >> 3) - 1;
  // Use 1–4 denotes a mapped building/POI. 5–7 denotes only the land use.
  // Neutral, small buildings default to residential, never a random shop.
  const retail = storeAt(b);
  const store = !!retail || use === 1 || (use === 6 && variant % 5 < 2);
  const industrial = use === 4 || use === 7;
  const home =
    use === 2 ||
    (use !== 3 &&
      !store &&
      !industrial &&
      regionalHeight(b) < 12 &&
      (use === 5 || variant % 5 !== 0));
  const family = home
    ? (variant >>> 8) % 4 === 0
      ? 3
      : 2
    : industrial
      ? 0
      : (variant >>> 5) % 2;
  const entrance = retail
    ? 0
    : store
      ? variant % 2
        ? 1
        : 3
      : home
        ? 2
        : industrial
          ? 0
          : 4;
  const kind = (variant >>> 16) % 10;
  const office = entrance === 4 && use !== 3 && !schoolArea.has(b);
  // A registered wall colour, facility, shelter or pitched roof takes
  // precedence over the illustrative glazing of a plain office.
  let rear = -1;
  if (office && edge >= 0 && kind >= 3 && kind < 8 && regionalHeight(b) >= 8.5) {
    const known = roofFinish(b);
    if ((!known || (known.wall < 0 && known.form < 2)) && !structure(b) && !shelter(b))
      rear = officeReturn(b, edge);
  }
  return {
    rear,
    edge: retail && retail.door >= 0 ? retail.door : edge,
    parapet: !!retail?.parapet && !plateau.has(b) && !localGsi.has(b),
    family,
    entrance,
    stair: office && regionalHeight(b) >= 5.8
      ? stairSide(b, edge) : 0,
    industrial,
    plateau: plateau.has(b),
    surveyed: localGsi.has(b),
    schoolArea: schoolArea.has(b),
    regional: regional.get(b) ?? 0,
  };
}

// No mapped building use or POI. Exclude industrial land as well.
export function inferredUse(b: number[]) {
  const use = (facings.get(b) ?? 0) & 7;
  return use === 0 || use === 5 || use === 6;
}
