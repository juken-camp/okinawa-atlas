// Offline reference images and vector data, never part of the app.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const host = "https://cyberjapandata.gsi.go.jp/xyz/";
export function referenceTile(cache, id) {
  mkdirSync(cache, { recursive: true });
  const key = id.replaceAll("/", "_");
  const file = cache + "/" + key;
  if (!existsSync(file)) {
    if (!process.env.FETCH_GSI)
      throw Error("Missing tile " + id + ". Opt in with FETCH_GSI=1.");
    const local = "public/ortho/" + id.slice("seamlessphoto/".length);
    if (id.startsWith("seamlessphoto/") && existsSync(local)) {
      writeFileSync(file, readFileSync(local));
    } else {
      const bytes = execFileSync(
        "curl",
        [
          "--compressed",
          "-sS",
          "-L",
          "--max-time",
          "45",
          "-w",
          "%{http_code}",
          host + id,
        ],
        { maxBuffer: 8000000 },
      );
      const status = +bytes.subarray(-3).toString();
      if (![200, 404].includes(status)) throw Error(id + " HTTP " + status);
      writeFileSync(file, status === 200 ? bytes.subarray(0, -3) : "");
    }
  }
  return readFileSync(file);
}
