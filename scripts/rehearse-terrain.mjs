// Run from a disposable, integrated checkout only. No runtime import of
// roads from the main build. The adapter is applied to scene.ts in memory.
// node scripts/rehearse-terrain.mjs /tmp/okinawa-terrain-build
import { build } from "vite";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
// Build-time check, only with the separately reviewed, merged candidate.
const output = process.argv[2] && resolve(process.argv[2]);
if (!output || existsSync(output)) throw Error("New output directory required");
const scene = resolve("drive/scene.ts");
if (!existsSync("drive/roads/earthwork-index.json"))
  throw Error(
    "Use an integrated checkout with a reviewed earthwork catalogue.",
  );
const catalog = JSON.parse(
  readFileSync("drive/roads/earthwork-index.json", "utf8"),
);
let bytes = 0;
for (const [id, record] of Object.entries(catalog)) {
  if (
    !Number.isInteger(record.area) ||
    !Array.isArray(record.bounds) ||
    record.bounds.length !== 4 ||
    !record.bounds.every(Number.isSafeInteger) ||
    !/^[0-9a-f]{64}$/.test(record.sha256)
  )
    throw Error("Bad index row");
  if (!/^\d+-\d+$/.test(id)) throw Error("Bad id");
  const data = readFileSync("public/roads/f1/" + id + ".bin");
  if (createHash("sha256").update(data).digest("hex") !== record.sha256)
    throw Error("Profile mismatch " + id);
  bytes += data.length;
  record.backup = data.toString("base64");
}
if (bytes > 32768)
  throw Error("Reviewed reserve exceeded; use a host pack per island.");
const shim = `
import {streetEarthwork,decodeEarthwork} from "./roads/earthwork.ts";
import {withEarthwork} from "./roads/earthwork-field.ts";
import {matchingPage} from "./roads/supplement.ts";
// Only if the normal shared sampler did not supply a page. No mutable
// patch to a running street, and no change to how other road pages load.
async function unified(base,area,path) {
  const primary=await streetEarthwork(base,area,path);
  if(primary!==base||path.length<2)return primary;
  const items=Object.entries(${JSON.stringify(catalog)}).filter(([id,meta])=>{
    if(meta.area!==area)return false;
    const [l,t,r,b]=meta.bounds;
    return path.some(({x,z},k)=>{
      const p=path[k-1]??path[k];
      return Math.max(x,p.x)*16>=l-24 && Math.min(x,p.x)*16<=r+24 &&
        Math.max(z,p.z)*16>=t-24 && Math.min(z,p.z)*16<=b+24;
    });
  });
  if(!items.length)return base;
  try{
    const pages=await Promise.all(items.map(async([id,record])=>{
      const a=Uint8Array.from(atob(record.backup),x=>x.charCodeAt(0));
      if(!await matchingPage(a.buffer,record.sha256))return;
      const stream=new Blob([a]).stream().pipeThrough(new DecompressionStream("gzip"));
      return decodeEarthwork(id,await new Response(stream).json());
    }));
    if(pages.some(p=>!p?.profile))return base;
    console.info("road-lab height reserve",pages.length);
    return withEarthwork(base,pages);
  }catch{return base;}
}
`;
const sampler = "function height(x: number, z: number)";
const start = "const terrain = await makeIsland(ride.area, scene, samples);";
let count = 0;
await build({
  base: "./",
  build: { outDir: output, copyPublicDir: true, emptyOutDir: false },
  plugins: [
    {
      name: "test-host-height",
      enforce: "pre",
      transform(code, id) {
        if (id !== scene) return;
        if ([sampler, start].some((s) => code.split(s).length !== 2))
          throw Error("host changed");
        count++;
        return (
          shim +
          code
            .replace(sampler, "function rawHeight(x: number, z: number)")
            .replace(
              start,
              start +
                `
      if(ended)return;
      const height=ride.pilot?rawHeight:await unified(rawHeight,ride.area,ride.route.path.map(({lon,lat})=>project(lon,lat)));
      console.info("road-lab height",height===rawHeight?"fallback":"active");
      if(ended)return;
    `,
            )
        );
      },
      buildEnd(error) {
        if (!error && count !== 1) throw Error("Missing adapter");
      },
    },
  ],
});
console.log("Height reserve bytes", bytes);
