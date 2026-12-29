import index from "./roof-finish.json" with { type: "json" };

// An observed colour is a small, stable hint, independent of the currently
// visible aerial tile. It does not replace the surveyed footprint or height.
export type Finish = {
  paint: number;
  wall: number;
  photo: number; // native zoom of the sample. 0 means no aerial tint.
  form: number; // 1 flat, 2 hip, 3 gable, 4 pyramid, 5 other, 6 inferred fold
  tiles: boolean;
  metal: boolean;
  across: boolean;
};
type Batch = [number, number, number[]] | null;
type Survey = [number, string, Batch, Batch, Batch];
const finishes = new WeakMap<number[], Finish>();
export function roofFinish(b: number[]) {
  return finishes.get(b);
}
export function fingerprint(rows: number[][]) {
  let value = 2166136261;
  for (const b of rows) {
    value = Math.imul(value ^ b.length, 16777619);
    for (const n of b) value = Math.imul(value ^ Math.round(n * 100), 16777619);
  }
  return value >>> 0;
}
// Validate the whole response before exposing any hints to either pass.
export function readFinishes(key: string, value: unknown): Survey {
  const n = index[key as keyof typeof index];
  if (
    !n ||
    !Array.isArray(value) ||
    value.length !== 5 ||
    value[0] !== 1 ||
    value[1] !== key
  )
    throw Error("屋根データの区画が一致しません");
  let count = 0;
  for (const part of value.slice(2)) {
    if (part === null) continue;
    if (
      !Array.isArray(part) ||
      part.length !== 3 ||
      !Number.isInteger(part[0]) ||
      part[0] <= 0 ||
      part[1] >>> 0 !== part[1] ||
      !Array.isArray(part[2]) ||
      part[2].length % 4 !== 0
    )
      throw Error("屋根データの形式が違います");
    const [length, , data] = part;
    let last = -1;
    for (let i = 0; i < data.length; i += 4) {
      const id = data[i],
        paint = data[i + 1],
        code = data[i + 2],
        wall = data[i + 3],
        photo = code >> 6;
      if (
        !Number.isInteger(id) ||
        id <= last ||
        id >= length ||
        !Number.isInteger(paint) ||
        paint < -1 ||
        paint > 0xffffff ||
        !Number.isInteger(wall) ||
        wall < -1 ||
        wall > 0xffffff ||
        !Number.isInteger(code) ||
        code < 0 ||
        code >= 19 * 64 ||
        (code & 7) > 6 ||
        (photo !== 0 && (photo < 15 || paint < 0)) ||
        ((code & 7) === 6 && (photo < 17 || !(code & 8)))
      )
        throw Error("屋根データに不正な値があります");
      count++;
      last = id;
    }
  }
  if (count !== n) throw Error("屋根データの件数が一致しません");
  return value as Survey;
}

export function attachFinishes(
  survey: Survey,
  source: 0 | 1 | 2,
  rows: number[][],
) {
  const part = survey[source + 2] as Batch;
  if (!part || part[0] !== rows.length || fingerprint(rows) !== part[1])
    return [];
  const data = part[2],
    matches: number[][] = [];
  for (let i = 0; i < data.length; i += 4) {
    const b = rows[data[i]],
      code = data[i + 2];
    finishes.set(b, {
      paint: data[i + 1],
      wall: data[i + 3],
      photo: code >> 6,
      form: code & 7,
      tiles: !!(code & 8),
      metal: !!(code & 16),
      across: !!(code & 32),
    });
    matches.push(b);
  }
  return matches;
}

// Load alongside the three footprint groups. Late arrivals invalidate the
// affected cells without inserting their footprints again. Legacy, missing,
// partial and stale tiles are all safe on the original material path.
export function districtFinishes(
  key: string,
  refresh?: (rows: number[][]) => void,
) {
  const groups: (number[][] | undefined)[] = [];
  let survey: Survey | undefined;
  async function load() {
    if (!Object.hasOwn(index, key)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch("./roof-finish/" + key + ".bin", {
        signal: controller.signal,
      });
      if (!response.ok || !response.body) return;
      const raw = await new Response(
        response.body.pipeThrough(new DecompressionStream("gzip")),
      ).json();
      survey = readFinishes(key, raw);
      const matched: number[][] = [];
      for (const source of [0, 1, 2] as const) {
        const rows = groups[source];
        if (rows)
          for (const b of attachFinishes(survey, source, rows)) matched.push(b);
      }
      if (matched.length) refresh?.(matched);
    } finally {
      clearTimeout(timer);
    }
  }
  const ready = load().catch(() => {});
  return {
    ready,
    add(source: 0 | 1 | 2, rows: number[][]) {
      if (survey) attachFinishes(survey, source, rows);
      else groups[source] = rows;
    },
  };
}
