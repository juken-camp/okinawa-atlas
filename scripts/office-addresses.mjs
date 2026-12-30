// Run from the repository root with the extracted Japan Post JIGYOSYO.CSV.
// Keep no organisation names, private boxes, addresses with missing numbers,
// or coordinates. This list only validates a postal prefix against a street.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { addressBook, parseAddress } from "../address-search.ts";
import { labelAreas } from "../address-labels.ts";

const bytes = key => gunzipSync(readFileSync("public/" + key + ".bin"));
const index = JSON.parse(bytes("addresses/index"));
const labels = JSON.parse(bytes("address-labels"));
const lookup = addressBook(
  async () => index,
  async id => bytes("addresses/" + id),
  async () => labels,
);
const csv = new TextDecoder("shift_jis", { fatal: true }).decode(readFileSync(process.argv[2]));
const seen = new Set();
const entries = [];
const numbers = q => (q.chome ? [q.chome, ...q.tail] : q.tail).join("-");
for (const line of csv.split(/\r?\n/)) {
  if (!line.includes('"沖縄県"')) continue;
  const row = line.split(",").map(v => v.replace(/^"|"$/g, ""));
  assert.equal(row.length, 13, "Review the updated Japan Post CSV");
  const [, , , prefecture, locality, area, street, zip, , , type, multiple, change] = row;
  assert.equal(prefecture, "沖縄県");
  assert.match(zip, /^90[0-7]\d{4}$/);
  // A pasted 8xxx suffix already defers to the typed street.
  if (type !== "0" || multiple !== "0" || change === "5" || zip[3] === "8") continue;
  assert.ok(!seen.has(zip), zip);
  seen.add(zip);
  assert.deepEqual(labelAreas(labels, { key: "", tail: [], zip }), [], zip);
  const q = parseAddress(locality + area + street);
  if (!q?.tail.length) continue;
  const city = locality.split("郡").at(-1);
  const county = locality.slice(0, locality.length - city.length);
  if (!q.key.startsWith(city)) continue;
  const town = q.key.slice(city.length);
  if (!labels.find(([c]) => c === city)?.[2].some(([name]) => name === town)) continue;
  const { points } = await lookup(q);
  if (points.length !== 1) continue;
  const found = parseAddress(points[0].name);
  if (!found || q.key !== found.key || numbers(q) !== numbers(found)) continue;
  if (q.chome && q.chome !== found.chome) continue;
  const chome = found.chome ? found.chome + "丁目" : "";
  entries.push([zip, county + found.key + chome + found.tail.join("-")]);
}
assert.ok(entries.length > 0);
const data = Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(process.argv[3] ?? "office-addresses.json", JSON.stringify(data, null, 2) + "\n");
console.log(entries.length, "numbered addresses verified from", seen.size, "additional postal codes");
