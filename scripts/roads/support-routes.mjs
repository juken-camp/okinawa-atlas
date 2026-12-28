// Additional public street pins to stress the distribution lines.
// Never used as part of either fixed scoring panel.
export function supportRoutes() {
  const tests = [
    ["gate", 127.761967, 26.24039, 127.76164, 26.243169, 78, 129],
    ["corner", 127.762154, 26.241887, 127.761943, 26.244037, 80, 231],
    ["south", 127.764478, 26.241096, 127.762803, 26.242567, 143],
    ["bank", 127.761943, 26.244037, 127.765325, 26.242901, 181],
    ["east", 127.768183, 26.24467, 127.768828, 26.244257, 35],
    ["shore", 124.135644, 24.361024, 124.13619, 24.363303, 128],
  ];
  const out = [];
  for (const [name, x, z, u, v, m, back = m] of tests) {
    const beach = name === "shore";
    const region = beach ? "石垣" : "中部";
    const base = beach ? "石垣市西海岸" : "琉球大学南側周辺";
    const first = { name: base + " A", lon: x, lat: z },
      last = { name: base + " B", lon: u, lat: v };
    for (const mode of ["car", "walk"])
      for (const reverse of [false, true]) {
        out.push({
          id: "post-" + name + "-" + mode + (reverse ? "-rev" : ""),
          region,
          area: beach ? 3 : 0,
          mode,
          metres: reverse ? back : m,
          from: reverse ? last : first,
          to: reverse ? first : last,
          reverse,
          holdout: false,
        });
      }
  }
  return out;
}
