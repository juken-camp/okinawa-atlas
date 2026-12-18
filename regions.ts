export const regions = [
  "沖縄本島",
  "久米島",
  "宮古島",
  "石垣島",
  "那覇",
  "中部",
  "北部",
  "南部",
];
export const navigation = [0, 6, 5, 4, 7, 1, 2, 3];

export function mainlandArea(address: string) {
  if (/^沖縄県(名護市|国頭郡)/.test(address)) return 6;
  if (address.startsWith("沖縄県那覇市")) return 4;
  if (/^沖縄県(島尻郡|豊見城市|糸満市|南城市)/.test(address)) return 7;
  return 5;
}

// Rotate independently in each area at midnight JST. Keep identical ordering
// while panning, filtering or resizing, and never use admissions data to rank.
export function labelOrder(areas: number[], now = Date.now()) {
  const day = Math.floor((now + 9 * 3600000) / 86400000);
  const groups = navigation
    .slice(1)
    .map((area) => areas.flatMap((a, i) => (a === area ? [i] : [])));
  const result: number[] = [];
  for (
    let round = 0;
    round < Math.max(...groups.map((g) => g.length));
    round++
  ) {
    for (const group of groups) {
      if (round < group.length)
        result.push(group[(day + round) % group.length]);
    }
  }
  return result;
}
