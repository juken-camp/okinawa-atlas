// Coastal h1 controls (quantized mean of walk nodes in each cell,
// scripts/roads/ground.mjs). Take the farthest pair of each selected
// cluster, inverse project and round to 7 decimal places. plan() snaps
// them to the car graph. This does not establish access on the ground.
// © OpenStreetMap contributors, ODbL 1.0. Elevations from GSI.
// Every fourth route was set aside for scoring after calibration.
const pins = [
  [0, 128.0107641, 26.7017976, 128.0149698, 26.697657],
  [0, 127.7184248, 26.4399512, 127.7231455, 26.4393364],
  [0, 127.9771185, 26.6966601, 127.9734278, 26.6962767],
  [2, 125.3252935, 24.8282998, 125.3282118, 24.8255733],
  [2, 125.1657343, 24.864361, 125.1677942, 24.8638159],
  [2, 125.3082132, 24.8467601, 125.3084707, 24.8445792],
  [0, 127.8909445, 26.6649865, 127.8912878, 26.6631456],
  [0, 127.9675913, 26.7018743, 127.9697371, 26.7023344],
  [0, 128.0097342, 26.7054781, 128.0107641, 26.7024111],
  [3, 124.0910482, 24.451486, 124.0880442, 24.450861],
  [2, 125.2984285, 24.8742507, 125.2973986, 24.8766646],
  [0, 127.7159357, 26.4098209, 127.7163649, 26.4076685],
  [0, 127.8866529, 26.6764913, 127.8884554, 26.6754942],
  [0, 127.9972887, 26.3987507, 127.999692, 26.3993657],
  [2, 125.1792097, 24.8603114, 125.181098, 24.8590654],
  [0, 127.9947138, 26.396598, 127.9929113, 26.3942915],
  [0, 128.2449961, 26.8586481, 128.2457685, 26.8610218],
];

export function shelfRoutes() {
  return pins.map(([area, x, z, u, v], i) => {
    const region = `海岸台地 ${i + 1}`;
    return {
      id: "shelf-" + String(i + 1).padStart(2, "0"),
      region,
      group: (i + 1) % 4 ? "development" : "post",
      mode: "car",
      area,
      metres: 12,
      from: { name: region + "・A", lon: x, lat: z },
      to: { name: region + "・B", lon: u, lat: v },
    };
  });
}
