// Long entrances from adjoining public ways, chosen by lane direction.
// © OpenStreetMap contributors, ODbL 1.0. Development and regression only.
export function approachRoutes() {
  const rows = [
    [
      "omoto",
      "於茂登北口",
      3,
      319,
      124.20664072036743,
      24.450504483855095,
      124.21046555042267,
      24.43332863305348,
    ],
    [
      "central",
      "本島中部",
      0,
      305,
      127.84452080726624,
      26.457909370626574,
      127.84726202487946,
      26.47124050271119,
    ],
    [
      "takuji",
      "タクジ東口",
      0,
      459,
      128.0261492729187,
      26.599219379272096,
      128.01802217960358,
      26.6091192361817,
    ],
  ];
  return rows.map(([key, region, area, metres, x, z, u, v]) => ({
    id: "approach-" + key,
    mode: "car",
    region,
    area,
    metres,
    from: { name: region + "・A", lon: x, lat: z },
    to: { name: region + "・B", lon: u, lat: v },
  }));
}
