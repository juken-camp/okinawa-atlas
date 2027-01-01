// Recheck the fixed public records against the atlas, entirely offline.
// The output is review evidence. It never supplies replacement coordinates.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { addressBook, parseAddress } from "../address-search.ts";
import { separation } from "../commute.ts";
import { towns } from "../drive/street-guide.ts";
import review from "./toilet-review.json" with { type: "json" };

const bytes = (name) => gunzipSync(readFileSync("public/" + name + ".bin"));
const file = (name) => JSON.parse(bytes(name));
const locate = towns(file("guide-towns"));
const lookup = addressBook(
  async () => file("addresses/index"),
  async (id) => bytes("addresses/" + id),
  async () => file("address-labels"),
);
const places = [...file("places"), ...file("destinations")]
  .filter(([, , , kind]) => kind === "公園" || kind === "公共施設")
  .map(([name, lon, lat, kind]) => ({ name, lon, lat, kind }));

const comparisons = [];
for (const [city, name, address, lon, lat] of review) {
  const from = { lon, lat };
  const gap = (p) => Math.round(separation(from, p));
  const describe = (p) => p ? p.name + "（約" + gap(p) + "m）" : "";
  const parsed = parseAddress(address.replace(/公園内$/, ""));
  const result = parsed && await lookup(parsed);
  const nearby = places
    .filter((p) => Math.abs(p.lat - lat) <= 0.15 && Math.abs(p.lon - lon) <= 0.15)
    .sort((a, b) => gap(a) - gap(b));
  const town = locate(from);
  comparisons.push({
    city, name, address, lon, lat,
    town: town ? town.city + town.name : "",
    // Show the full number, including any subparcel the lookup proposes.
    addresses: result?.points.filter((p) => p.kind !== "住所").map(describe) ?? [],
    nearest: describe(nearby[0]),
    sameName: describe(nearby.find((p) => p.kind === "公園" && p.name === name)),
  });
}
console.log(JSON.stringify(comparisons, null, 2));
