// Additional public road vertices within a short walk of the coast.
// Picked from connected lanes near directed wayside shore segments.
// Neither the endpoints nor names are personal or used for scoring.
const pairs = [
  ["kume-e", 1, "久米島東岸", 126.8038452, 26.3239651, 126.805712, 26.3163199],
  [
    "kume-ne",
    1,
    "久米島北東岸",
    126.8169129,
    26.3532093,
    126.8125838,
    26.3581843,
  ],
  ["miyako-s", 2, "宮古島南岸", 125.3545082, 24.723274, 125.3457481, 24.720594],
  [
    "miyako-e",
    2,
    "宮古島南東岸",
    125.4584062,
    24.7275278,
    125.4546028,
    24.7316207,
  ],
  [
    "ishigaki-w",
    3,
    "石垣島西岸",
    124.1280305,
    24.4256947,
    124.1381639,
    24.415027,
  ],
  [
    "ishigaki-nw",
    3,
    "石垣島北西岸",
    124.1167653,
    24.4550606,
    124.1212928,
    24.4478137,
  ],
  ["itoman", 0, "本島南西岸", 127.661798, 26.1338306, 127.6637346, 26.1287496],
  [
    "tomigusuku",
    0,
    "本島西岸",
    127.6535904,
    26.1601182,
    127.6605266,
    26.1521974,
  ],
  [
    "central",
    0,
    "本島中部西岸",
    127.7475321,
    26.3638273,
    127.7433318,
    26.3539736,
  ],
  [
    "uruma",
    0,
    "本島中部東岸",
    127.9400879,
    26.3362156,
    127.9552209,
    26.3368069,
  ],
  ["north", 0, "本島北部", 128.1267911, 26.6602117, 128.1028497, 26.6763666],
  ["motobu", 0, "本部半島", 127.9822469, 26.649832, 128.0017734, 26.6352893],
  // Preserve the original capture key. These coordinates are on Geruma
  // Island in Zamami, starting at the south end of Aka Bridge.
  ["tokashiki", 0, "慶留間島", 127.2869325, 26.1868764, 127.293005, 26.1792559],
];
export function shoreRoutes() {
  const out = [];
  for (const [key, area, region, x, z, u, v] of pairs) {
    for (const mode of ["car", "walk"])
      out.push({
        id: "shore-" + key + "-" + mode,
        area,
        mode,
        region,
        metres: 25,
        from: { lon: x, lat: z, name: region + "・A" },
        to: { lon: u, lat: v, name: region + "・B" },
      });
  }
  return out;
}

// End a journey on the dry side of the expansion joint, in both
// directions, without including a second point on the bridge.
export function landingRoutes() {
  return shoreRoutes()
    .filter((c) => /^shore-(uruma|tokashiki)-/.test(c.id))
    .map((c) => ({
      ...c,
      id: c.id + "-rev",
      from: c.to,
      to: c.from,
    }));
}

// Sidewalk pins west and east of the marked driveway crossing.
// Exercise the same walking graph from both directions.
export function accessRoutes() {
  const a = {
    name: "海中道路・駐車場側歩道西",
    lon: 127.946276,
    lat: 26.339962,
  };
  const b = {
    name: "海中道路・駐車場側歩道東",
    lon: 127.948015,
    lat: 26.340292,
  };
  return [false, true].map((reverse) => ({
    id: "bank-entrance-walk" + (reverse ? "-rev" : ""),
    area: 0,
    region: "うるま",
    mode: "walk",
    from: reverse ? b : a,
    to: reverse ? a : b,
    metres: reverse ? 80 : 85,
  }));
}

// Both legs of the second driveway, using only public walking nodes.
export function exitRoutes() {
  const a = {
    name: "海中道路・駐車場東側 西の歩道",
    lon: 127.947683,
    lat: 26.340248,
  };
  const b = {
    name: "海中道路・駐車場東側 東の歩道",
    lon: 127.949235,
    lat: 26.340349,
  };
  return [false, true].map((reverse) => ({
    id: "bank-east-walk" + (reverse ? "-rev" : ""),
    area: 0,
    region: "うるま",
    mode: "walk",
    from: reverse ? b : a,
    to: reverse ? a : b,
    metres: reverse ? 77 : 66,
  }));
}
