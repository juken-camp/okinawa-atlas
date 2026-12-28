// Read-only check for a road candidate based on a fixed main commit.
// node scripts/check-road-scope.mjs <full-base-sha> [full-candidate-sha]
// Without a candidate, inspect HEAD plus staged, unstaged and new files.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const modules = new Set([
  "drive/road.ts",
  "drive/junctions.ts",
  "drive/street-profile.ts",
  "drive/profile.ts",
  "drive/verge.ts",
  "drive/crossings.ts",
  "drive/bridge.ts",
  "drive/road-areas.ts",
]);
const paths = [
  "drive/roads/",
  "public/roads/",
  "scripts/roads/",
  "tests/roads/",
  "docs/roads/",
];
export function isRoadPath(name) {
  return (
    !name
      .split("/")
      .some((piece) => !piece || piece === "." || piece === "..") &&
    (modules.has(name) || paths.some((root) => name.startsWith(root)))
  );
}

export function checkScope(base, candidate, cwd = process.cwd()) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
  const files = (...args) =>
    git(...args)
      .split("\0")
      .filter(Boolean);
  const commit = (id) => {
    if (
      !/^[a-f0-9]{40}$/.test(id ?? "") ||
      git("rev-parse", "--verify", id + "^{commit}").trim() !== id
    )
      throw Error("Specify a full commit ID.");
    return id;
  };
  const start = commit(base),
    end = commit(candidate ?? git("rev-parse", "HEAD").trim());
  git("merge-base", "--is-ancestor", start, end);
  const diff = (...args) =>
    files("diff", "--name-only", "--no-renames", "-z", ...args, "--");
  const changed = new Set(diff(start, end));
  if (!candidate) {
    for (const name of [
      ...diff("--cached", end),
      ...diff(),
      ...files("ls-files", "--others", "--exclude-standard", "-z"),
    ])
      changed.add(name);
  }
  const problems = new Set([...changed].filter((k) => !isRoadPath(k)));
  for (const line of files("ls-tree", "-r", "-z", end)) {
    const name = line.slice(line.indexOf("\t") + 1);
    if (changed.has(name) && /^(120000|160000) /.test(line)) problems.add(name);
  }
  if (!candidate)
    for (const name of changed) {
      const file = resolve(cwd, name);
      if (existsSync(file) && !lstatSync(file).isFile()) problems.add(name);
    }
  return { start, end, count: changed.size, problems: [...problems].sort() };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (process.argv.length < 3 || process.argv.length > 4)
      throw Error(
        "Use node scripts/check-road-scope.mjs <base-sha> [candidate-sha]",
      );
    const report = checkScope(process.argv[2], process.argv[3]);
    console.log(JSON.stringify(report, null, 2));
    if (report.problems.length) process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}
