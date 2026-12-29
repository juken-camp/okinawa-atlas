// Construct the source graph independently from the tiles seen by runModel.
import { readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { sideSegments } from "../../drive/roads/sidewalks.ts";
import { readDetails, readSides } from "../../drive/roads/supplement.ts";
import { network } from "../../drive/roads/network.ts";

const unpack = (name) => gunzipSync(readFileSync("public/" + name));
export async function roads(requests, focus) {
  const lines = [],
    sides = [];
  for (const file of new Set(requests)) {
    const name = file.split("/").at(-1),
      id = name.slice(0, -4);
    const [u, v] = id.split("-").map(Number);
    if (file.startsWith("roads/s1/")) {
      const rows = readSides(id, JSON.parse(unpack(file)));
      sides.push(...sideSegments(rows, (u - 14016) * 32, (v - 6944) * 32));
    }
    if (!file.startsWith("lanes/")) continue;
    const raw = unpack(file),
      rows = JSON.parse(raw),
      packet = "roads/v2/" + name;
    const extras = existsSync("public/" + packet)
      ? await readDetails(raw, rows, JSON.parse(unpack(packet)))
      : null;
    for (const [i, [kind, a, b, c, d, bits = 0]] of rows.entries()) {
      if (kind < 0) continue;
      const x = (u - 3504) * 128 + a / 128,
        z = (v - 1736) * 128 + b / 128;
      const X = (u - 3504) * 128 + c / 128,
        Z = (v - 1736) * 128 + d / 128;
      if (
        Math.min(x, X) > focus.x + 14 ||
        Math.max(x, X) < focus.x - 14 ||
        Math.min(z, Z) > focus.z + 14 ||
        Math.max(z, Z) < focus.z - 14
      )
        continue;
      lines.push([kind, x, z, X, Z, bits, extras?.details.get(i)]);
    }
  }
  return { graph: network(lines), sides };
}
