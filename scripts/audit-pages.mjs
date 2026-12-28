import {readFileSync,statSync,readdirSync} from "node:fs"
import assert from "node:assert/strict"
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
