import type { Point } from "./explore.ts";
import { packed } from "./locality.ts";
import { areaOf } from "./map-state.ts";

// Geolonia Japanese Addresses v2, CC BY 4.0. See scripts/address-points.py.
// Town name, reading, chome and numbering system are separate: parcel
// numbers and residential block/house numbers are NOT interchangeable.
type Town = [
  city: string,
  area: string,
  kana: string,
  chome: number,
  residential: number,
  batch: number,
  start: number,
  size: number,
];
type Index = { parts: string[]; towns: Town[] };
type Query = { key: string; chome?: number; tail: number[] };
export type AddressMatches = {
  points: Point[];
  fallback?: string;
  message?: string;
};

const digits = "〇一二三四五六七八九十";
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/\s/g, "")
    .replace(
      /^(?:〒?\d{3}[-−]?\d{4})?(?:沖縄県)?(?:(?:島尻|中頭|国頭|宮古|八重山)郡)?/,
      "",
    )
    .replace(/大字|字/g, "");

export function parseAddress(input: string): Query | undefined {
  const cleaned = normalize(input)
    .replace(
      /([一二三四五六七八九十])丁目/g,
      (_, n) => digits.indexOf(n) + "丁目",
    )
    .replace(/(\d)[ー–‐−‑―－—の]/g, "$1-")
    .replace(/(\d)(?:番地?|号)の?/g, "$1-")
    .replace(/-$/, "");
  const m =
    /^([^0-9]{1,42}?)(?:(\d{1,2})丁目-?)?(\d{1,6}(?:-\d{1,6}){0,3})$/.exec(
      cleaned,
    );
  if (!m) return;
  const tail = m[3].split("-").map(Number);
  if (tail.includes(0) || (m[2] && !Number(m[2]))) return;
  return { key: m[1], chome: m[2] ? +m[2] : undefined, tail };
}

function numbers(t: Town, q: Query) {
  const [city, area, kana, chome] = t;
  const key =
    q.key.startsWith(city) && q.key !== city ? q.key.slice(city.length) : q.key;
  if (normalize(area) !== key && normalize(kana).replace(/あざ/g, "") !== key)
    return;
  if (q.chome && chome !== q.chome) return;
  if (chome && !q.chome && chome !== q.tail[0]) return;
  if (!chome && q.chome) return;
  const tail = chome && !q.chome ? q.tail.slice(1) : q.tail;
  if (tail.length && tail.length <= 3) return tail;
}

function decode(t: Town, tail: number[], data: Uint8Array): Point[] {
  const [city, area, , chome, residential, , start, length] = t;
  let at = start,
    a = 0,
    b = 0,
    lon = 0,
    lat = 0;
  const end = start + length;
  if (end > data.length) throw Error("住所データの長さが一致しません");
  const next = () => {
    let value = 0;
    for (let shift = 0; shift <= 28 && at < end; shift += 7) {
      const n = data[at++];
      value |= (n & 127) << shift;
      if (n < 128) return value;
    }
    throw Error("住所データの読み取りに失敗しました");
  };
  const delta = (n: number) => (n >>> 1) ^ -(n & 1);
  const found: Point[] = [];
  while (at < end) {
    const advance = next();
    if (advance) b = 0;
    a += advance;
    b += next();
    const c = next();
    lon += delta(next());
    lat += delta(next());
    if (a > tail[0] || (a === tail[0] && b > tail[1])) break;
    if (
      a !== tail[0] ||
      (tail.length > 1 && b !== tail[1]) ||
      (tail.length > 2 && c !== tail[2])
    )
      continue;
    const suffix = residential
      ? a + "番" + b + "号" + (c ? "-" + c : "")
      : [a, b, c].filter(Boolean).join("-");
    const p = {
      name: city + area + (chome ? chome + "丁目" : "") + suffix,
      lon: lon / 1e5,
      lat: lat / 1e5,
      kind: residential ? "住居表示" : "地番",
    };
    if (areaOf(p) < 0) throw Error("地図の範囲外です");
    // A parent parcel may also have subparcels. Never auto-select a child.
    if (tail.length === (c ? 3 : b ? 2 : 1)) return [p];
    found.push(p);
    if (found.length >= 6) break;
  }
  return found;
}

async function fetchPart(id: string) {
  if (!/^[0-9a-f]{12}$/.test(id)) throw Error("住所ファイルの識別子が不正です");
  const r = await fetch("./addresses/" + id + ".bin");
  if (!r.ok || !r.body) throw Error("番地情報");
  return new Uint8Array(
    await new Response(
      r.body.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
}

export function addressBook(
  loadIndex = () => packed<Index>("addresses/index"),
  loadPart = fetchPart,
) {
  let index: Promise<Index> | undefined;
  const recent = new Map<string, Promise<Uint8Array>>();
  function get(id: string) {
    let part = recent.get(id);
    if (!part) {
      part = loadPart(id).catch((err) => {
        if (recent.get(id) === part) recent.delete(id);
        throw err;
      });
      if (recent.size >= 4) recent.delete(recent.keys().next().value!);
      recent.set(id, part);
    }
    return part;
  }
  return async function lookup(q: Query): Promise<AddressMatches> {
    const { parts, towns } = await (index ??= loadIndex().catch((err) => {
      index = undefined;
      throw err;
    }));
    const matches = towns.flatMap((t) => {
      const tail = numbers(t, q);
      return tail ? [{ t, tail }] : [];
    });
    if (!matches.length) return { points: [] };
    if (matches.length > 4)
      return {
        points: [],
        message: "同じ町名が複数あります。市町村名を追加してください。",
      };
    const results = await Promise.all(
      matches.map(async ({ t, tail }) =>
        decode(t, tail, await get(parts[t[5]])),
      ),
    );
    const points = results.flat();
    const [city, area, , chome] = matches[0].t;
    const fallback =
      matches.length === 1
        ? city + area + (chome ? chome + "丁目" : "")
        : q.key;
    return points.length
      ? { points }
      : {
          points,
          fallback,
          message: "該当する番地がありません。地図で位置を指定できます。",
        };
  };
}

const lookup = addressBook();

export const addressCaption = (kind: string) =>
  kind === "住所"
    ? "町名・丁目の代表点"
    : kind === "住居表示"
      ? "住所の参考位置・入口は地図で確認"
      : kind === "地番"
        ? "土地の参考位置・建物の入口と異なる場合あり"
        : "";

// Each dialog has its own generation counter. A slow download must never
// replace results for newer input, even when the POI index also finishes.
export function addressInput(
  input: HTMLInputElement,
  render: (m: AddressMatches) => void,
) {
  let last = "",
    generation = 0,
    timer = 0;
  let state: AddressMatches = { points: [] };
  return function update() {
    if (!input.isConnected) return;
    const key = input.value.trim();
    if (key !== last) {
      last = key;
      const token = ++generation;
      window.clearTimeout(timer);
      state = { points: [] };
      const q = parseAddress(key);
      if (q) {
        state.message = "番地を確認中…";
        timer = window.setTimeout(async () => {
          if (!input.isConnected || input.value.trim() !== key) return;
          const result = await lookup(q).catch(() => ({
            points: [],
            message: "番地を取得できません。地図でも指定できます。",
          }));
          if (
            token === generation &&
            input.isConnected &&
            input.value.trim() === key
          ) {
            state = result;
            render(state);
          }
        }, 145);
      }
    }
    render(state);
  };
}
