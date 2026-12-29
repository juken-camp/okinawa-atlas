import type { Porch } from "./porch-light.ts";
import type { Store, StoreKind } from "./store-survey.ts";

// Generic copy only. No inferred operator, business hours, parking,
// route instruction, phone number, price or promise of service.
export const copy: Record<
  StoreKind,
  readonly [string, string, number, number]
> = {
  meal: ["お食事処", "DINING", 0x713b29, 0x343b3c],
  shops: ["SHOP", "", 0x465556, 0x4d6b70],
  local: ["コンビニ", "STORE", 0x14655c, 0x244d70],
  market: ["スーパー", "MARKET", 0x245a40, 0x97302c],
  pharmacy: ["くすり", "DRUG STORE", 0x9c3330, 0x116c56],
  cafe: ["CAFE", "", 0x534434, 0x325d59],
  bread: ["ベーカリー", "BAKERY", 0x894931, 0x543828],
  barber: ["SALON", "", 0x45565e, 0x665148],
  dry: ["クリーニング", "CLEANING", 0x18466c, 0x6c1d3f],
  linen: ["ランドリー", "LAUNDRY", 0x136692, 0x08767c],
  dive: ["DIVE SHOP", "DIVING", 0x126783, 0x104974],
  gift: ["おみやげ", "GIFTS", 0x8b322d, 0x245163],
  fruit: ["青果店", "FRUIT & VEG", 0x346932, 0x25764b],
  treat: ["菓子店", "SWEETS", 0x7e403d, 0x7b3451],
  flower: ["FLOWERS", "", 0x586242, 0x803345],
  book: ["書店", "BOOKS", 0x253d5e, 0x363f55],
  bank: ["銀行", "BANK", 0x375679, 0x1f645e],
  post: ["郵便", "POST", 0xaa3935, 0x8a3730],
  pub: ["居酒屋", "", 0x89362b, 0x423732],
  bar: ["BAR", "", 0x233a4d, 0x49383a],
  food: ["FOOD", "", 0x963b28, 0x8a391f],
  soba: ["そば", "", 0x2d435b, 0x854c35],
  noodle: ["ラーメン", "", 0x8c3529, 0x873329],
};
export type StoreForm = NonNullable<ReturnType<typeof counterPlan>>;
export function counterPlan(
  store: Store,
  seed: number,
  width: number,
  clear: number,
  top: number,
  slope: number,
) {
  const shallow = top < 2.94;
  if (
    ![width, clear, top, slope].every(Number.isFinite) ||
    width < 3.12 ||
    clear < 0.48 ||
    (shallow &&
      (store.anchor === undefined ||
        width > 5.2 ||
        top < 2.64 ||
        slope > 0.28)) ||
    slope > 0.61
  )
    return;
  const { kind, parapet } = store;
  const modern = [
    "local",
    "market",
    "pharmacy",
    "bank",
    "post",
    "linen",
    "food",
  ].includes(kind);
  const timber = ["meal", "noodle", "soba", "pub", "bar"].includes(kind);
  const open = [
    "fruit",
    "gift",
    "treat",
    "flower",
    "bread",
    "cafe",
    "dive",
  ].includes(kind);
  const main = parapet || modern;
  // One continuous storefront, even on a long span. A narrow restaurant
  // and a full-width grocer have different bay counts and proportions.
  const span = Math.min(width, main ? 15.4 : timber ? 7.6 : 9.5);
  const h = Math.min(
    top - (shallow ? 0.08 : 0.12),
    main ? (parapet ? 3.8 : 3.25) : 3.14,
  );
  const band = Math.min(h - 2.25, parapet ? 0.96 : main ? 0.76 : 0.64);
  const shade = Math.min(clear - 0.17, main ? 1.28 : open ? 1.1 : 0.72);
  const beam = Math.min(
    shade,
    shallow ? 0.41 : 1.2,
    parapet ? 1.2 : main ? 0.71 : 0.5,
  );
  const inset = Math.min(
    span - 0.14,
    main ? 10.35 : 6.2 + ((seed >>> 4) % 3) * 0.58,
  );
  const half = (span - inset) * 0.5;
  const offset =
    store.anchor !== undefined || half < 0.83
      ? 0
      : half * (seed & 1 ? 0.76 : -0.76);
  const tubes =
    timber &&
    ["soba", "noodle", "pub"].includes(kind) &&
    span > 4.0 &&
    shade > 0.65 &&
    h > 2.99;
  const blinds = open && shade > 0.68 && h >= 3.0 && !parapet;
  // Never alternate tenants as the LOD or viewing angle changes.
  const sign = copy[kind];
  return {
    kind,
    seed,
    clear,
    top,
    main,
    timber,
    parapet,
    span,
    h,
    band,
    shade,
    beam,
    inset,
    offset,
    tubes,
    blinds,
    colour: sign[2 + ((seed >>> 8) & 1)] as number,
    signWidth: Math.min(
      span - 0.24,
      (band - 0.103) * (sign[0].length > 6 ? 5.57 : 4.82),
    ),
    paint: (seed >>> 12) % 3,
    glass: timber
      ? 2
      : modern || kind === "barber"
        ? seed % 4 === 2
          ? 3
          : 0
        : seed % 2
          ? 0
          : 2,
  };
}

// Local metres. These are samples of the glazed aperture, not extra
// spotlights. The shared lighting budget selects the same two nearest
// sources as usual. The volume worker also sees the unselected sources.
export function displayLamps(
  f: StoreForm,
  x: number,
  y: number,
  z: number,
  angle: number,
) {
  const slots: Porch[] = [];
  const nx = Math.sin(angle),
    nz = Math.cos(angle);
  const count = f.inset < 4.7 ? 1 : f.inset < 8.3 ? 2 : 3;
  const pitch = f.inset / count;
  const warmth = f.timber ? 0.95 : f.main ? 0.135 : 0.52;
  for (let i = 0; i < count; i++) {
    const along = f.offset + pitch * (i - (count - 1) * 0.5);
    // The two values are the sill depth and the distance from the fascia
    // underside, not distances from the centre of the building.
    const u = x + nz * along + 0.23 * nx;
    const v = z - nx * along + 0.23 * nz;
    if (Math.max(Math.abs(u), Math.abs(v)) > 87) continue;
    slots.push({
      x: u,
      y: y + f.h - f.band - 0.276,
      z: v,
      nx,
      nz,
      width: Math.min(4, pitch * 0.94),
      depth: f.main ? 4.16 : 3.39,
      power: f.main ? 0.52 : f.timber ? 0.39 : 0.34,
      warmth,
    });
  }
  return slots;
}

// A low single-storey shop may stand on a long side that crosses a slope.
// Re-sample around a recorded door. Narrow the opening before giving up,
// but never raise the roof or translate a known door to flatter ground.
export function fitFront(
  store: Store,
  seed: number,
  width: number,
  clear: number,
  top: number,
  ground: (along: number) => number,
  place: (plan: StoreForm) => boolean,
) {
  const spans =
    store.anchor === undefined
      ? [width]
      : [width, ...[5.2, 3.48].filter((w) => w < width)];
  for (const span of spans) {
    const slope = Math.abs(ground(-span / 2) - ground(span / 2));
    const plan = counterPlan(store, seed, span, clear, top, slope);
    if (plan && place(plan)) return plan;
  }
}
