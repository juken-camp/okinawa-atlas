import {readFileSync,statSync,readdirSync} from "node:fs"
import assert from "node:assert/strict"
import tripTiles from "../map-index.json" with {type:"json"}
import roadSurfaces from "../drive/tran.json" with {type:"json"}
import streetIndex from "../detail-index.json" with {type:"json"}
import {catalog,safe} from "../catalog.ts"
import {admissionUrl} from "../admission.ts"
import {pageInfo,schoolPath,brand} from "../seo.ts"

const host=(process.env.SITE_URL||"https://okinawa-map.jp/").replace(/\/?$/,"/")
const read=p=>readFileSync("dist/"+p,"utf8")
const urls=[...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1])
assert.deepEqual(urls,[host,...catalog.map(s=>host+schoolPath(s))])
assert.equal(readdirSync("dist/school").length,catalog.length)
assert.ok(read("robots.txt").includes("Sitemap: "+host+"sitemap.xml"))
const seen=new Set(),assets=new Set()
const local=path=>{
 const url=new URL(path,host)
 assert.ok(url.href.startsWith(host),path)
 const file=url.href.substring(host.length).split(/[?#]/)[0]
 if(!assets.has(file)){
  assert.ok(statSync("dist/"+file).size>0,file)
  assets.add(file)
 }
}
const manifest=JSON.parse(read("manifest.webmanifest"))
assert.equal(manifest.name,brand)
manifest.icons.forEach(i=>local(i.src))
for(const part of ["walk","walk-info","elevation"])for(let i=0;i<4;i++)local(`${part}-${i}.bin`)
const detailFiles=streetIndex.map(k=>k+".bin").sort()
assert.deepEqual(readdirSync("dist/streets").sort(),detailFiles)
for(const file of detailFiles)local("streets/"+file)
// The experimental player can only be launched explicitly by the host.
const player=read("drive.html")
assert.match(player,/<meta name="robots" content="noindex">/)
assert.match(player,/name="referrer" content="no-referrer"/)
for(const [,name] of player.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g))local(name)
for(const file of ["address-labels.bin","street-shelters.bin","drive.html","drive-preview.jpg","guide-towns.bin","guide-roads.bin","guide-structures.bin","guide-shores.bin","kokusai/credits.txt","martini-LICENSE.txt","kokusai/city.bin","kokusai/walkers.bin","kokusai/walker-shadows.bin","kokusai/walker-occlusion.bin","sky-pmrem.bin","overcast-pmrem.bin","overcast.webp","dash.webp","street/cabins.bin","street/parking.bin","street/parked.bin","street/refreshments.webp","trip-sky.webp","power.json","shores.bin","shore-materials.bin","tree.glb","lamp.glb"])local(file)
for(const dir of ["blocks","lanes","frontage","plots","wayside","land","tran"]){
 const keys=dir==="tran"?roadSurfaces:tripTiles
 const files=keys.map(k=>k+".bin").sort()
 assert.deepEqual(readdirSync("dist/"+dir).sort(),files,dir)
 for(const file of files)local(dir+"/"+file)
}
const survey=JSON.parse(readFileSync("drive/settlements.json","utf8"))
const outlines=Object.keys(survey).map(k=>k+".bin").sort()
assert.deepEqual(readdirSync("dist/settlements").sort(),outlines)
for(const name of outlines)local("settlements/"+name)
const colour=Object.keys(JSON.parse(readFileSync("drive/ground-colour.json","utf8"))).map(k=>k+".webp").sort()
assert.deepEqual(readdirSync("dist/ground-colour").sort(),colour)
for(const name of colour)local("ground-colour/"+name)
const finishes=Object.keys(JSON.parse(readFileSync("drive/roof-finish.json","utf8"))).map(k=>k+".bin").sort()
assert.deepEqual(readdirSync("dist/roof-finish").sort(),finishes)
for(const name of finishes)local("roof-finish/"+name)
const crowns=Object.keys(JSON.parse(readFileSync("drive/garden-crowns.json","utf8"))).map(k=>k+".bin").sort()
assert.deepEqual(readdirSync("dist/garden-canopy").sort(),[...crowns,"sources.json"].sort())
local("garden-canopy/sources.json")
for(const name of crowns){
  local("garden-canopy/"+name)
  local("plots/"+name)
}
for(const dir of ["kokusai","street"])for(const file of readdirSync("public/"+dir))local(dir+"/"+file)
for(let i=0;i<4;i++)local(`car-${i}.bin`)
let count=0,guides=0
for(const s of [undefined,...catalog]){
 const slug=s?schoolPath(s):""
 const html=read(slug+"index.html"),url=host+slug
 assert.equal((html.match(/<h1>/g)||[]).length,1,url)
 assert.equal((html.match(/rel="canonical"/g)||[]).length,1,url)
 assert.equal((html.match(/<title>/g)||[]).length,1,url)
 const {title,desc}=pageInfo(host,s)
 assert.ok(!seen.has(title),url)
 seen.add(title)
 for(const part of [
   `<title>${safe(title)}</title>`,`rel="canonical" href="${url}"`,
   `name="description" content="${safe(desc)}"`,`property="og:url" content="${url}"`,
   `property="og:title" content="${safe(title)}"`,`name="twitter:title" content="${safe(title)}"`,
   'name="twitter:card" content="summary_large_image"', 'Designed by JUKEN CAMP'
 ])assert.ok(html.includes(part),url+" missing "+part)
 assert.doesNotMatch(html,/noindex|id="street"|#trip|沖縄トリップ|title>undefined/)
 assert.doesNotMatch(html,/assets\/(?:drive|kokusai|launcher)-|drive\.html/)
 const data=JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1])
 assert.equal(data.url,url)
 const base=new URL(html.match(/<base href="([^"]+)"/)?.[1]??"./",url).href
 assert.equal(base,host)
 const code=[...html.matchAll(/<script [^>]*src="(\.\/assets\/[^"]+)"/g)]
 assert.equal(code.length,1,url)
 local(code[0][1])
 for(const tag of html.matchAll(/<link [^>]*href="(\.\/[^"]+)"/g))local(tag[1])
 local(html.match(/property="og:image" content="([^"]+)"/)[1])
 if(!s){
  assert.equal(data.mainEntity.numberOfItems,catalog.length)
  for(const school of catalog)assert.ok(html.includes(`href="./${schoolPath(school)}"`))
  continue
 }
 assert.equal(data.mainEntity["@type"],"HighSchool")
 assert.equal(data.mainEntity.geo.latitude,s.lat)
 assert.equal(data.mainEntity.geo.longitude,s.lon)
 assert.equal(data.mainEntity.telephone,s.contact.phone)
 assert.ok(html.includes("<h1>"+safe(s.name)+"</h1>")&&html.includes(safe(s.address)))
 assert.equal((html.match(/<h3>/g)||[]).length,s.courses.length)
 for(const c of s.courses){
   count++
   assert.ok(html.includes(`<h3>${safe(c.dept)}</h3>`))
   assert.ok(html.includes(`href="${safe(admissionUrl(s,c))}"`),c.id)
   if(!c.other){assert.ok(html.includes(`data-guide="${c.id}"`),c.id);guides++}
 }
 if(s.photo){local("schools/"+s.photo.file);local("thumb/"+s.photo.file.replace(".jpg",".webp"))}
}
assert.equal(guides,164)
assert.equal(count,179)
console.log(`Verified ${seen.size} static pages and metadata, ${count} programs, ${guides} application guides, ${assets.size} linked assets.`)
