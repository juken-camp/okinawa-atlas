// Public road pins up to 55 m outside each mouth, measured along
// neighbouring ways. © OpenStreetMap contributors, ODbL 1.0.
// Reference lengths are rounded from tunnel way coordinates.
export const passages = [
  [
    "takuji",
    "タクジトンネル",
    164171442,
    368,
    128.0230192,
    26.6032674,
    128.019326,
    26.6059341,
  ],
  [
    "omoto",
    "於茂登トンネル",
    169107912,
    1190,
    124.2106847,
    24.4485816,
    124.212178,
    24.4373735,
  ],
  [
    "ginama",
    "宜名真トンネル",
    124648794,
    1027,
    128.2458291,
    26.8566597,
    128.25362,
    26.8505157,
  ],
  [
    "uka",
    "宇嘉トンネル",
    374896541,
    587,
    128.2465445,
    26.8311275,
    128.244441,
    26.825343,
  ],
  [
    "gogayama",
    "呉我山トンネル",
    164326036,
    308,
    127.9676332,
    26.6580045,
    127.9697778,
    26.6612045,
  ],
  [
    "bangoe",
    "番越トンネル",
    164177143,
    191,
    128.0271566,
    26.5745355,
    128.0294251,
    26.5731531,
  ],
  [
    "nishihara-s",
    "西原トンネル",
    272000438,
    130,
    127.7501982,
    26.2508513,
    127.7481103,
    26.2498262,
  ],
  [
    "nishihara-n",
    "西原トンネル",
    126919634,
    126,
    127.7480704,
    26.2499261,
    127.7501335,
    26.250934,
  ],
  [
    "iso-e",
    "伊祖トンネル",
    126921267,
    101,
    127.7240592,
    26.2544927,
    127.7256614,
    26.2550951,
  ],
  [
    "iso-w",
    "伊祖トンネル",
    126920583,
    101,
    127.7260601,
    26.2550984,
    127.7240979,
    26.2544001,
  ],
  [
    "shikina-e",
    "識名トンネル",
    393156678,
    557,
    127.7073851,
    26.2031902,
    127.7140452,
    26.2027481,
  ],
  [
    "shikina-w",
    "識名トンネル",
    393156676,
    556,
    127.7140362,
    26.2026384,
    127.7073919,
    26.2030853,
  ],
  [
    "umisora-s",
    "那覇うみそらトンネル",
    154096039,
    1142,
    127.6638927,
    26.2187055,
    127.6540748,
    26.2120426,
  ],
  [
    "umisora-n",
    "那覇うみそらトンネル",
    438077252,
    1142,
    127.6540132,
    26.2121369,
    127.6638049,
    26.2187663,
  ],
  [
    "okita",
    "名護大北トンネル",
    274795870,
    1985,
    127.9998231,
    26.6011747,
    127.9977365,
    26.5831638,
  ],
];
export function tunnelRoutes() {
  const result = [];
  for (const [key, name, way, span, x, z, u, v] of passages) {
    const a = { name: name + "・A", lon: x, lat: z },
      b = { name: name + "・B", lon: u, lat: v };
    const single = key.includes("-"),
      fast = key.startsWith("umisora") || key === "okita";
    for (const mode of single || fast ? ["car"] : ["car", "walk"])
      for (const reverse of single ? [false] : [false, true])
        result.push({
          id: "pass-" + key + "-" + mode + (reverse ? "-rev" : ""),
          area: x < 126 ? 3 : 0,
          mode,
          metres: Math.round(span * 0.48 + 40),
          from: reverse ? b : a,
          to: reverse ? a : b,
          reverse,
          way,
          structure: span,
        });
  }
  return result;
}

export function throughRoutes() {
  const all = tunnelRoutes(),
    out = [];
  const joins = [
    ["nago-east", "okita", 127.9775536, 26.5591887, "数久田トンネル南側"],
    ["coast", "ginama", 128.1966402, 26.7648716, "新与那トンネル南側"],
    ["hills", "gogayama", 127.9723103, 26.6719136, "乙羽トンネル北側"],
  ];
  for (const [id, k, lon, lat, name] of joins)
    for (const mode of k === "okita" ? ["car"] : ["car", "walk"])
      for (const reverse of [false, true]) {
        const [a, b] = [
          all.find((q) => q.id === "pass-" + k + "-" + mode).from,
          { lon, lat, name },
        ];
        out.push({
          id: id + "-" + mode + (reverse ? "-rev" : ""),
          area: 0,
          metres: 15,
          mode,
          from: reverse ? b : a,
          to: reverse ? a : b,
          reverse,
        });
      }
  return out;
}
