// Extra public road pins, never added to the scoring panel. Long
// barrier on a through street, short sections by a bend, and a narrow
// approach with two rails that are too close to the mapped centre.
export function barrierRoutes() {
  const pairs = [
    [
      "west",
      "琉球大学西側",
      127.7633826,
      26.2478198,
      127.7632964,
      26.2504817,
      68,
      211,
    ],
    [
      "bend",
      "琉球大学北東側",
      127.7678844,
      26.2522203,
      127.7678235,
      26.2531887,
      22,
      36,
    ],
    [
      "short",
      "国頭村北部",
      128.260943,
      26.8575494,
      128.2612414,
      26.8581123,
      20,
      33,
    ],
    [
      "narrow",
      "国頭村北部・屈曲部",
      128.2609241,
      26.8575274,
      128.2619619,
      26.8567715,
      59,
      201,
    ],
  ];
  const result = [];
  for (const [name, label, x, z, u, v, a, b] of pairs) {
    const first = { name: label + " A", lon: x, lat: z },
      last = { name: label + " B", lon: u, lat: v };
    const region = name === "short" || name === "narrow" ? "北部" : "中部";
    for (const mode of ["car", "walk"])
      for (const reverse of [false, true])
        result.push({
          id: "rail-" + name + "-" + mode + (reverse ? "-rev" : ""),
          region,
          area: 0,
          mode,
          metres: reverse ? b : a,
          from: reverse ? last : first,
          to: reverse ? first : last,
          reverse,
          holdout: false,
        });
  }
  return result;
}
