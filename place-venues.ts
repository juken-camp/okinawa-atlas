import type { Point } from "./explore.ts";

// The offline importer and the result list use the same limits. In
// particular never repurpose a school, stop, address, or parking entry.
export const venues: ReadonlySet<string> = new Set([
  "コンビニ",
  "スーパー",
  "薬局",
  "ドラッグストア",
  "商店",
  "商業施設",
  "飲食店",
  "カフェ",
  "パン屋",
  "書店",
  "お土産",
  "宿泊",
  "ランドリー",
  "銀行",
  "郵便局",
  "ガソリンスタンド",
  "レンタカー",
  "レンタサイクル",
  "病院",
  "クリニック",
  "観光",
  "観光案内",
  "ビーチ",
  "公園",
  "スポーツ施設",
  "ゴルフ場",
]);

export function venueGroups(
  points: readonly Point[],
  districts: readonly string[],
) {
  const groups = new Map<string, number[]>();
  points.forEach((p, i) => {
    if (!venues.has(p.kind) || p.school != null || p.ref || p.byAddress) return;
    // A pair of beaches may already have the same generic access note.
    const key = [p.name, p.kind, districts[i], p.amenity ?? ""].join("\t");
    const ids = groups.get(key) ?? [];
    ids.push(i);
    groups.set(key, ids);
  });
  return Array.from(groups.values()).filter((ids) => ids.length > 1);
}
