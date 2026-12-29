import type { StoreForm } from "./storefront-plan.ts";
import type { StoreKind } from "./store-survey.ts";

// Generic categories only. No business name, real logo, phone, price,
// opening hours or promise of a service. The fixture itself is inferred.
export const verticalCopy: Record<StoreKind, string> = {
  meal: "お食事",
  shops: "商店",
  local: "コンビニ",
  market: "スーパー",
  pharmacy: "くすり",
  cafe: "カフェ",
  bread: "パン",
  barber: "サロン",
  dry: "クリーニング",
  linen: "ランドリー",
  dive: "ダイビング",
  gift: "おみやげ",
  fruit: "青果",
  treat: "菓子",
  flower: "お花",
  book: "書店",
  bank: "銀行",
  post: "郵便",
  pub: "居酒屋",
  bar: "バー",
  food: "軽食",
  soba: "そば",
  noodle: "ラーメン",
};

// Keep both plates on the existing, measured facade. An inferred retail
// screen can take the header instead of the smaller fascia. No invented
// storey and no duplicate header. Dimensions are in local metres.
export function upperSign(f: StoreForm) {
  if (!f.parapet || f.span < 6.7 || f.top < f.h + 1.95 || f.clear < 0.62)
    return;
  const height = Math.min((f.top - f.h - 0.72) * 0.65, 1.76, f.span * 0.145);
  const width = height * 4.82;
  const x =
    Math.sign(f.offset) *
    Math.min(Math.abs(f.offset), (f.span - width) * 0.5 - 0.41);
  const y = f.h + Math.min((f.top - f.h) * 0.525, 2.84);
  return { x, y, height, width };
}

export type Sleeve = NonNullable<ReturnType<typeof projectingSign>>;
export function projectingSign(
  f: StoreForm,
  ground: number,
  available: (x: number, z: number, y: number) => boolean,
) {
  const { seed, top, h, span, clear, kind } = f;
  if (
    f.parapet ||
    span < 3.88 ||
    clear < 0.88 ||
    !Number.isFinite(ground + top + h + span + clear)
  )
    return;
  const chars = verticalCopy[kind].length;
  // Below the eaves. Above the canopy drip, hanging lamps and shop door.
  const bottom = Math.max(h + 0.155, 2.89 + ground);
  const inner = 0.19 + 0.024 * ((seed >>> 4) % 3);
  const width = Math.min(
    clear - inner - 0.11,
    0.55 + 0.053 * ((seed >>> 9) % 4),
  );
  const height = Math.min(
    top - bottom - 0.27,
    width * (chars * 0.83 + 0.84),
    2.54,
  );
  if (
    height < Math.max(1.16, chars * 0.31) ||
    width < 0.5 ||
    height < width * 1.88
  )
    return;
  const outer = inner + width;
  const side = (seed >>> 5) & 1 ? 1 : -1;
  for (const direction of [side, -side]) {
    const x = (span * 0.5 - 0.315) * direction;
    if (!available(x, outer, bottom)) continue;
    return {
      x,
      inner,
      outer,
      bottom,
      top: bottom + height,
      reverse: !!((seed >>> 12) & 1),
    };
  }
}

// Each face has a separate left edge as read from the street. Mirroring
// a single plane makes the lettering backwards on the return trip.
export function signFace(s: Sleeve, side: 1 | -1) {
  return {
    x: s.x + side * 0.087,
    left: side === 1 ? s.outer - 0.019 : s.inner + 0.019,
    right: side === 1 ? s.inner + 0.019 : s.outer - 0.019,
    base: s.bottom + 0.024,
    head: s.top - 0.024,
  };
}

// A second mask in the green channel of the existing fascia atlas.
// Tile dimensions are fixed even if additional categories are appended.
export const verticalCols = 12;
export const verticalRows = 2;
export function sleeveUV(
  index: number,
  reverse: boolean,
): [number, number, number, number] {
  const u = index % verticalCols,
    v = Math.floor(index / verticalCols),
    base = reverse ? 2 : 3;
  return [
    base + (u + 0.049) / verticalCols,
    1 - (v + 0.978) / verticalRows,
    base + (u + 0.951) / verticalCols,
    1 - (v + 0.022) / verticalRows,
  ];
}
