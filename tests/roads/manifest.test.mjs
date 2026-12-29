import test from "node:test";
import { execFileSync } from "node:child_process";

test("道路の事前取得範囲も各版の橋、盛土、坑口の実ファイルに一致する", () => {
  execFileSync(process.execPath, ["scripts/roads/manifest.mjs", "--check"], {
    cwd: new URL("../../", import.meta.url),
    stdio: "pipe",
  });
});
