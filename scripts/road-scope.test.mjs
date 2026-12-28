import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  symlinkSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkScope, isRoadPath } from "./check-road-scope.mjs";

test("道路専用の範囲を共有ファイルから分離する", () => {
  for (const file of [
    "drive/road.ts",
    "drive/roads/ribbon.ts",
    "scripts/roads/bake.py",
    "public/roads/v1/map.bin",
    "tests/roads/wet.mjs",
    "docs/roads/PROGRESS.md",
  ])
    assert.ok(isRoadPath(file));
  for (const file of [
    "drive/scene.ts",
    "drive/roads-old/x.ts",
    "public/lanes/3455-1761.bin",
    "public/car-0.bin",
    "drive/roads/../tour.ts",
    "PROGRESS.md",
    "package.json",
    "scripts/check-road-scope.mjs",
  ])
    assert.equal(isRoadPath(file), false);
});

test("道路ブランチのコミット、作業中のファイル、移動元とリンクも検出する", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-scope-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Local Test",
        "-c",
        "user.email=test@example.invalid",
        ...args,
      ],
      { cwd: dir, encoding: "utf8" },
    ).trim();
  const save = (name) => writeFileSync(join(dir, name), name);
  const commit = () => {
    git("add", ".");
    git("commit", "-qm", "Local scope test");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  mkdirSync(join(dir, "drive/roads"), { recursive: true });
  save("index.html");
  const start = commit();
  save("drive/road.ts");
  const candidate = commit();
  const checkMain = (sha) => checkScope(start, sha, dir, "main").problems;
  assert.deepEqual(checkMain(start), []);
  assert.deepEqual(checkMain(candidate), ["drive/road.ts"]);
  assert.deepEqual(checkScope(start, candidate, dir), {
    start,
    end: candidate,
    count: 1,
    problems: [],
  });
  save("drive/scene.ts");
  assert.deepEqual(checkMain(), ["drive/road.ts"]);
  git("mv", "index.html", "drive/roads/old.html");
  assert.deepEqual(checkMain(), ["drive/road.ts", "drive/roads/old.html"]);
  symlinkSync("../road.ts", join(dir, "drive/roads/link"));
  assert.deepEqual(checkMain(), [
    "drive/road.ts",
    "drive/roads/link",
    "drive/roads/old.html",
  ]);
  assert.deepEqual(checkScope(start, undefined, dir).problems, [
    "drive/roads/link",
    "drive/scene.ts",
    "index.html",
  ]);
  assert.deepEqual(checkScope(start, candidate, dir).problems, []);
  assert.deepEqual(checkScope(start, commit(), dir).problems, [
    "drive/roads/link",
    "drive/scene.ts",
    "index.html",
  ]);
});
