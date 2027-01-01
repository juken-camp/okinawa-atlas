// Short public trips on the approaches of mapped bridges. These are
// endpoints for a fresh route search, never precomputed paths.
const pins = [
  [
    "edge-out-path-kurima-0.55-rev",
    "来間大橋",
    2,
    1135091056,
    47,
    125.256890048993,
    24.720954860875686,
    125.25735455650414,
    24.721158061708156,
  ],
  [
    "edge-out-path-sesoko--2.35-rev",
    "瀬底大橋",
    0,
    1137988004,
    42,
    127.88094142641205,
    26.650189759871218,
    127.88057422979466,
    26.650370839540543,
  ],
  [
    "edge-in-path-coast1196396535-0",
    "平安座海中大橋",
    0,
    1196396535,
    45,
    127.91806136819588,
    26.331543572000967,
    127.9175484,
    26.3315465,
  ],
  [
    "edge-in-path-coast1196396535--17.6",
    "平安座海中大橋",
    0,
    1196396535,
    31,
    127.91806136819588,
    26.331543572000967,
    127.91771948938162,
    26.331528000000002,
  ],
  [
    "edge-in-bridge-warumi-car--1.5",
    "ワルミ大橋",
    0,
    164326074,
    43,
    127.99307745049782,
    26.668239751719053,
    127.99353090392515,
    26.668034915819778,
    "car",
  ],
];
export function shortApproaches() {
  return pins.map(
    ([id, region, area, way, metres, x, z, u, v, mode = "walk"]) => ({
      id,
      region,
      area,
      way,
      mode,
      metres,
      from: { name: region + "・A", lon: x, lat: z },
      to: { name: region + "・B", lon: u, lat: v },
    }),
  );
}
