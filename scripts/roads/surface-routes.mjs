// Public street and bridge endpoints carrying the OSM concrete tag,
// selected before comparing surface rendering. Keep out of the panel
// used for accuracy scoring and of the withheld routes.
const pairs = [
  [
    "ishimine",
    "市道石嶺福祉センター線",
    0,
    127.734619,
    26.234223,
    127.733928,
    26.236385,
    114,
  ],
  ["miyako", "宮古の橋", 2, 125.285463, 24.881019, 125.28597, 24.880914, 16],
];
export function surfaceRoutes() {
  return pairs.flatMap(([place, region, area, x, y, X, Y, metres]) => {
    const a = { name: region + " 起点", lon: x, lat: y };
    const b = { name: region + " 終点", lon: X, lat: Y };
    return ["car", "walk"].flatMap((mode) =>
      [false, true].map((rev) => ({
        id: "pave-" + place + "-" + mode + (rev ? "-rev" : ""),
        region,
        area,
        mode,
        metres,
        from: rev ? b : a,
        to: rev ? a : b,
      })),
    );
  });
}
