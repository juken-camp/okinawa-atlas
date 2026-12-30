// Preview the proposed shared-height call, including the exact pilot and
// lifetime checks. No application file or permanent Vite setting is edited.
import { build } from "vite";
import { resolve } from "node:path";
import { existsSync } from "node:fs";

const outDir = process.argv[2];
if (!outDir || existsSync(outDir))
  throw new Error("Choose a new output folder");
const scene = resolve("drive/scene.ts");
const sampler = "function height(x: number, z: number)";
const requested = {
  portalPairs: process.env.PORTAL_PAIRS === "1",
  hillside: process.env.HILLSIDE === "1",
};
const options =
  process.env.SHARED_HEIGHT === "1" &&
  (requested.portalPairs || requested.hillside)
    ? ",650,undefined," + JSON.stringify(requested)
    : "";
const directly = "const terrain = await makeIsland(ride.area, scene, samples);";
const prefetch = "const island = makeIsland(ride.area, scene, samples);";
const awaited = "const terrain = await island;";
let installed = 0;
await build({
  base: "./",
  build: {
    outDir,
    copyPublicDir: !process.env.QA_LINKED_PUBLIC,
    emptyOutDir: false,
  },
  plugins: [
    {
      name: "road-lab-height",
      enforce: "pre",
      transform(code, id) {
        if (id !== scene) return;
        // Newer hosts start preparing the departure map during the same
        // island request. Wait for that promise. Do not start a second one.
        const parallel = code.includes(prefetch);
        const before = parallel ? awaited : directly;
        const expected = parallel
          ? [sampler, prefetch, awaited]
          : [sampler, directly];
        if (
          code.includes(parallel ? directly : awaited) ||
          expected.some(
            (token, i) =>
              code.split(token).length !== 2 ||
              (i > 0 && code.indexOf(token) < code.indexOf(expected[i - 1])),
          ) ||
          !code
            .slice(code.indexOf(before) + before.length)
            .trimStart()
            .startsWith("if (ended) return;")
        )
          this.error("Changed street-scene entry");
        installed++;
        return {
          map: null,
          code:
            (process.env.SHARED_HEIGHT === "1"
              ? 'import { streetHeight as streetEarthwork } from "./roads/shared-height.ts";\n'
              : 'import { streetEarthwork } from "./roads/earthwork.ts";\n') +
            code
              .replace(sampler, "function rawHeight(x: number, z: number)")
              .replace(
                before,
                before +
                  `
            if (ended) return;
            const height = ride.pilot ? rawHeight : await streetEarthwork(
              rawHeight, ride.area, ride.route.path.map(({lon,lat})=>project(lon,lat))${options}
            );
            console.info("road-lab height",height===rawHeight?"fallback":"active");
            `,
              ),
        };
      },
      buildEnd(error) {
        if (!error && installed !== 1)
          this.error("street-scene entry not matched");
      },
    },
  ],
});
