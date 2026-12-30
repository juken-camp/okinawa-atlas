// Extra public endpoints at the ends of the structures, separate from
// both the development panel and the six routes reserved for acceptance.
// Source: OSM © OpenStreetMap contributors, points of the bridge ways.
export const crossings = [
  [
    "kouri",
    "古宇利大橋",
    64181932,
    1960,
    128.0217094,
    26.6945578,
    128.012892,
    26.6787324,
  ],
  [
    "noho",
    "野甫大橋",
    114362242,
    320,
    127.9327474,
    26.9979103,
    127.9296017,
    26.9986309,
  ],
  // The route runs over both short approach pieces in the tagged way.
  // Keep the 240 m structural length distinct from its full chainage.
  [
    "geruma",
    "慶留間橋",
    123891237,
    240,
    127.2935736,
    26.1769016,
    127.2928976,
    26.1746366,
    22,
  ],
  [
    "aka",
    "阿嘉大橋",
    123891404,
    530,
    127.2869311,
    26.1868779,
    127.2839938,
    26.1907107,
  ],
  [
    "yagaji",
    "屋我地大橋",
    164176885,
    300,
    128.0322798,
    26.642639,
    128.032936,
    26.6452733,
  ],
  [
    "warumi",
    "ワルミ大橋",
    164326074,
    315,
    127.9935445,
    26.6680291,
    127.9963749,
    26.6667533,
  ],
  [
    "ikema",
    "池間大橋",
    165810265,
    1425,
    125.255025,
    24.9244528,
    125.2656814,
    24.9157631,
  ],
  [
    "kurima",
    "来間大橋",
    168599927,
    1690,
    125.2708305,
    24.7301643,
    125.2573667,
    24.7211206,
  ],
  [
    "ikei",
    "伊計大橋",
    170543818,
    198.35,
    127.9889353,
    26.3861922,
    127.9879243,
    26.3847057,
  ],
  [
    "irabu",
    "伊良部大橋",
    325806590,
    3540,
    125.2565521,
    24.7950471,
    125.2243401,
    24.8049336,
  ],
  [
    "sesoko",
    "瀬底大橋",
    416330687,
    762,
    127.8805417,
    26.6504028,
    127.8730716,
    26.6487844,
  ],
  [
    "hamahiga",
    "浜比嘉大橋",
    481271028,
    900,
    127.9569791,
    26.3288835,
    127.9552225,
    26.3368056,
  ],
];

export function bridgeRoutes() {
  const out = [];
  for (const mode of ["car", "walk"])
    for (const [
      key,
      name,
      way,
      length,
      x,
      y,
      u,
      v,
      approaches = 0,
    ] of crossings) {
      const a = { name: name + "・起点側", lon: x, lat: y };
      const b = { name: name + "・終点側", lon: u, lat: v };
      for (const reverse of [false, true]) {
        const id = "bridge-" + key + "-" + mode + (reverse ? "-rev" : "");
        out.push({
          id,
          area: x < 126 ? 2 : 0,
          mode,
          metres: Math.round(length * 0.46),
          from: reverse ? b : a,
          to: reverse ? a : b,
          reverse,
          way,
          structure: length + approaches,
        });
      }
    }
  return out;
}

// The Kaichu road uses two one-way alignments across each structure.
// Route in both directions so the graph can choose the appropriate one.
export function causewayRoutes() {
  const trips = [];
  for (const reverse of [false, true])
    for (const mode of ["car", "walk"]) {
      const a = {
        name: "海中道路・本島側",
        lon: 127.911,
        lat: reverse ? 26.3316 : 26.33169,
      };
      const b = {
        name: "海中道路・平安座側",
        lon: reverse ? 127.94149 : 127.94145,
        lat: reverse ? 26.337129 : 26.33722,
      };
      trips.push({
        id: "causeway-" + mode + (reverse ? "-rev" : ""),
        area: 0,
        mode,
        metres: reverse ? 2720 : 511,
        reverse,
        from: reverse ? b : a,
        to: reverse ? a : b,
      });
    }
  return trips;
}

// Both the two public junctions and short independent pavement ways
// matter here. The longer ride refines the nearby strip into more faces.
export function archRoutes() {
  const routes = [];
  for (const [key, mode, x, z, u, v] of [
    ["transit", "car", 127.7472049, 26.3681242, 127.7485728, 26.3620921],
    ["stroll", "walk", 127.7472049, 26.3681242, 127.7485728, 26.3620921],
    ["road", "car", 127.7482328, 26.3644934, 127.7483032, 26.3636831],
    ["side", "walk", 127.7482328, 26.3644934, 127.7483032, 26.3636831],
    ["west", "walk", 127.7481842, 26.3644966, 127.7482573, 26.3636774],
    ["east", "walk", 127.7482745, 26.3644903, 127.7483476, 26.3636711],
  ]) {
    const a = { lon: x, lat: z, name: "比謝川北" },
      b = { lon: u, lat: v, name: "比謝川南" };
    for (const rev of [false, true])
      routes.push({
        id: "hija-" + key + (rev ? "-rev" : ""),
        mode,
        area: 0,
        region: "比謝川",
        metres: key === "transit" || key === "stroll" ? (rev ? 201 : 407) : 12,
        from: rev ? b : a,
        to: rev ? a : b,
        holdout: false,
      });
  }
  return routes;
}
