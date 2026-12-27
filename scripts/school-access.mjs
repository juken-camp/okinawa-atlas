// node scripts/school-access.mjs [--check]
// Keep walking data off the critical path of an individual school's page.
import {readFileSync,writeFileSync} from "node:fs"
import {gunzipSync} from "node:zlib"
import {catalog} from "../catalog.ts"
import {Network} from "../foot.ts"
import {listedStops,accessFromStops} from "../school-access.ts"
const load=path=>gunzipSync(readFileSync("public/"+path+".bin"))
const candidates=listedStops(JSON.parse(load("places")),JSON.parse(load("p11-22")))

const rows={}
let total=0
for(let area=0;area<4;area++){
  const net=new Network(Uint8Array.from(load("walk-"+area)).buffer)
  for(const school of catalog.filter(s=>s.island===area)){
    const result=accessFromStops(net,school,candidates)
    rows[school.short]=result
    total+=result.length
    const item=result[0]
    console.log(school.short,result.length,item?item.name+" "+Math.round(item.length)+" m "+item.gaps.join("/"):"—")
  }
}
console.log("Schools",Object.values(rows).filter(s=>s.length).length,"connectors",total)
const json=JSON.stringify(rows)+"\n"
if(process.argv.includes("--check")){
  if(json!==readFileSync("school-access.json","utf8"))throw Error("Rebuild school-access.json")
}else writeFileSync("school-access.json",json)
