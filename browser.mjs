import { chromium } from "playwright";
import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs"
import {catalog} from "./catalog.ts"
import {milestones} from "./calendar.ts"
import {navigation} from "./regions.ts"

const dir=process.env.SHOTS||"shots"
const base=(process.env.BASE||"http://127.0.0.1:4173").replace(/\/?$/,"/")
const only=new Set((process.env.ONLY||"").split(",").filter(Boolean))
const widths=(process.env.WIDTHS||"393 1366").split(/\s+/).map(Number)
const b=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--enable-unsafe-swiftshader","--disable-dev-shm-usage"]})
mkdirSync(dir,{recursive:true})
const origin=new URL(base).origin
const path=slug=>base+"school/"+slug+"/"
const id=name=>catalog.find(s=>s.short===name).index
const frames=async p=>p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))))
const at=(name,scope="")=>scope+' [data-act="'+name+'"]:visible'
const act=(p,name,scope="")=>p.locator(at(name,scope)).first().click()
const read=async(p,sel)=>p.locator(sel).first().innerText()
const waitMap=async p=>{
 await p.waitForSelector(".map-ready #world canvas[data-moving=false]")
 await frames(p)
}
const ready=async p=>{
 await p.waitForFunction(()=>!document.querySelector(".busy")&&!!document.querySelector("#travelResult"))
 await frames(p)
}
async function snap(p,name){
 await frames(p)
 const w=p.viewportSize().width
 const dimensions=await p.evaluate(()=>{
   const app=document.getElementById("app")
   const targets=["html","body","#app","#workspace","#side","#appbar","#navigation","#school-list",".planner",".scroll",".dialog-body","#directoryBody",".course-directory","#mapCard","#filters",".school-body"]
   return {width:innerWidth,height:innerHeight,top:app.getBoundingClientRect().top,
     overflow:targets.flatMap(sel=>Array.from(document.querySelectorAll(sel)).filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[sel,n.scrollWidth,n.clientWidth]))}
 })
 assert.equal(dimensions.width,w)
 assert.equal(dimensions.top,0)
 assert.deepEqual(dimensions.overflow,[],name+" overflows "+JSON.stringify(dimensions.overflow))
 await p.screenshot({path:`${dir}/${w}-${name}.png`})
}
async function run(key,width,fn,opts={}){
 if(only.size&&!only.has(key))return
 const errors=[],urls=[],external=[]
 const height=width<=320?568:width>=840?896:852
 const p=await b.newPage({viewport:{width,height},isMobile:width<=840,hasTouch:width<=840,locale:"ja-JP",timezoneId:"Asia/Tokyo",reducedMotion:"reduce",...opts})
 p.setDefaultTimeout(42000)
 p.on("pageerror",e=>errors.push(String(e)))
 p.on("response",r=>{if(r.status()>=400&&new URL(r.url()).origin===origin)errors.push(`${r.status()} ${r.url()}`)})
 p.on("request",r=>urls.push(r.url()))
 // Block analytics and any remote tiles. All school-centre checks below
 // must work with local static files, including in the production smoke test.
 await p.route("**/*",async route=>{
   const u=new URL(route.request().url())
   if(u.origin!==origin&&/^https?:/.test(u.protocol)){
      external.push(u.href)
      return route.abort()
   }
   return route.continue()
 })
 try{
   await fn(p,width<=840,urls)
   assert.deepEqual(errors,[])
   assert.ok(external.every(u=>u.startsWith("https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/")||u.startsWith("https://www.googletagmanager.com/gtag/js")))
   assert.ok(!urls.some(u=>/\/(trip|drive|bus-window|kokusai|blocks|forests)(\/|\.|-)/.test(u)), "retired asset requested")
   console.log("PASS",key,width,urls.length,"requests",external.length,"external blocked")
 }catch(e){
   console.error("FAIL",key,width,p.url(),errors,await p.locator("body").innerText().then(t=>t.slice(0,160)).catch(()=>""))
   await p.screenshot({path:`${dir}/fail-${key}-${width}.png`,timeout:5000}).catch(()=>{})
   throw e
 }finally{await p.close()}
}
async function nearby(p,q){
 await act(p,"origin",".endpoints")
 await p.fill("#placeQuery",q)
 await p.locator("#places button").first().click()
 await ready(p)
}
async function commute(p,mobile){
 await p.goto(path("shuri"))
 await act(p,"routeSchool")
 await nearby(p,"県庁前駅")
 assert.match(await read(p,".walk-top"),/48分/)
 assert.match(await read(p,".walk-top"),/3\.79 km/)
 assert.match(await read(p,".walk-top"),/登り（一部）/)
 await snap(p,"walk")
 await p.locator("#gradeSlider").press("End")
 assert.match(await read(p,"#gradeText"),/3\.79 km/)
 await act(p,"journey")
 await waitMap(p)
 await p.waitForSelector("#route-focus")
 assert.ok(await p.locator("#footpath path").count()>6)
 if(mobile){
   await p.locator("#mapGrade").press("Home")
   assert.equal(await p.inputValue("#gradeSlider"),"0")
   await p.locator("#mapGrade").press("End")
   assert.equal(await p.inputValue("#gradeSlider"),await p.inputValue("#mapGrade"))
 }
 await snap(p,"route-map")
 if(mobile)await act(p,"commute","#mapCard")
 await act(p,"steep")
 await waitMap(p)
 await snap(p,"hill")
 if(mobile)await act(p,"commute","#mapCard")
 await act(p,"entry")
 await waitMap(p)
 const box=await p.locator("#world canvas").boundingBox()
 const [x,y]=[box.x+box.width*.5,box.y+box.height*.5]
 await p.mouse.move(x,y)
 await p.mouse.down()
 await p.mouse.move(x-81,y+49,{steps:6})
 await p.mouse.up()
 await waitMap(p)
 assert.ok(await p.locator("#school-anchor").count())
 await snap(p,"entry")
 await p.click("#pickDone")
 await ready(p)
 assert.match(await read(p,".endpoints"),/指定点/)
 assert.ok(await p.locator(".walk-top").count())
 const after=await read(p,".walk-top")
 assert.ok(!after.includes("3.79 km"),after)
 await act(p,"reverse")
 await ready(p)
 assert.match(await read(p,".endpoints button:first-child"),/首里高校/)
 assert.match(await read(p,".endpoints"),/指定点/)
 await act(p,"reverse")
 await ready(p)
 await act(p,"compare","nav")
 await act(p,"choose","#modal")
 await p.fill("#compareFind","首里高校")
 await act(p,"toggleCourse","#chooseList")
 await act(p,"compare",".sticky-actions")
 await p.waitForFunction(()=>document.querySelector(".compare-table")?.textContent.includes("指定点"))
 await snap(p,"custom-compare")
 await act(p,"close","#modal")
 await act(p,"resetEntry")
 await ready(p)
 assert.match(await read(p,".walk-top"),/3\.79 km/)
 await p.selectOption("#pace","60")
 await ready(p)
 assert.match(await read(p,".walk-top"),/64分/)
 await p.check("#noSteps")
 await ready(p)
 await p.uncheck("#noSteps")
 await ready(p)
 await p.selectOption("#pace","80")
 await ready(p)
 await p.click('[data-act=mode][data-key=rail]')
 await ready(p)
 assert.match(await read(p,".transit-info"),/27分/)
 assert.match(await read(p,".transit-info"),/儀保駅/)
 assert.match(await read(p,".transit-info"),/通学定期/)
 await snap(p,"rail")
 await p.click('[data-act=mode][data-key=bus]')
 await ready(p)
 assert.match(await read(p,".transit-info"),/乗車・待ち時間は別途確認/)
 assert.ok(await p.locator("#lineChoice option").count()>1)
 await p.selectOption("#lineChoice","1")
 await snap(p,"bus")
 assert.ok(!p.url().includes("県庁前"))
 assert.ok(!JSON.stringify(await p.evaluate(()=>localStorage)).includes("指定点"))
}

async function geo(p,mobile,urls){
  await p.goto(base)
  await waitMap(p)
  const canvas=p.locator("#world canvas")
  const seen=new Set()
  const check=async i=>{
    await p.waitForFunction(island=>{
      const c=document.querySelector("#world canvas")
      return c?.dataset.moving==="false"&&c.dataset.visible.split(",").includes(String(island))
    },catalog.find(s=>s.island===i).index)
    await frames(p)
    const indices=(await canvas.getAttribute("data-visible")).split(",").map(Number)
    for(const k of indices) seen.add(k)
    const tags=await p.evaluate(()=>[...document.querySelectorAll('.tag:not([hidden]) span')].filter(t=>t.scrollWidth>t.clientWidth+1).map(t=>t.textContent))
    assert.deepEqual(tags,[],"school names cut off "+tags)
    assert.ok((await p.locator(".tag:visible").count())>0)
    await snap(p,"island-"+i)
  }
  await check(0)
  const initial=await p.evaluate(()=>performance.getEntriesByType("resource").reduce((a,v)=>a+v.decodedBodySize,0))
  assert.ok(!urls.some(u=>/\/(walk-|elevation-|bus\.bin|ortho\/|naha\/)/.test(u)),"unnecessary initial request")
  console.log("load",p.viewportSize().width,initial)
  await p.locator("#display button").nth(1).click()
  await p.waitForFunction(()=>document.querySelector("#world canvas").dataset.chart==="true")
  for(const k of ["1","2","3","4","0"]){
    await p.selectOption("#metric",k)
    await p.waitForFunction(key=>document.querySelector("#world canvas").dataset.metrics===key,k)
  }
  await snap(p,"graph")
  await p.locator("#display button").first().click()
  await p.click("#tilt")
  await p.waitForFunction(()=>document.querySelector("#world canvas").dataset.tilt==="0")
  await p.click("#tilt");await waitMap(p)
  assert.ok(Number(await canvas.getAttribute("data-tilt"))>15)
  for(const i of [1,2,3]){
    await p.click(`#regions button[data-id="${i}"]`)
    await check(i)
  }
  assert.equal(seen.size,catalog.length,"all 71 must be projected in the four regional views")
  await p.click('#regions button[data-id="6"]')
  await waitMap(p);await snap(p,"north")
  await p.click('#regions button[data-id="4"]')
  await waitMap(p)
  await p.locator(".tag:visible").first().click()
  await p.waitForSelector(".school-info")
  assert.match(p.url(),/\/school\/[a-z0-9-]+\/$/)
  await snap(p,"from-map")
}
async function photoMap(p,mobile){
  for(const [n,name] of [["沖縄中央","irabu"],["那覇商業","naha"]]){
    const s=catalog[id(n)]
    await p.goto(path(s.slug))
    await p.waitForSelector(".school-info")
    if(mobile)await act(p,"schoolMap")
    await waitMap(p)
    assert.ok((await p.locator("#world canvas").getAttribute("data-visible")).split(",").includes(String(s.index)))
    await p.click("#imagery")
    await waitMap(p)
    await p.waitForFunction(()=>Number(document.querySelector("#imagerySource").dataset.tiles)>0)
    if(n==="那覇商業"){
      await p.waitForFunction(()=>Number(document.querySelector("#imagerySource").dataset.roofs)>0)
      await p.waitForFunction(()=>document.querySelector("#world canvas").dataset.nahaDem==="true")
    }
    await snap(p,name+"-aerial")
    console.log("photo",name,await p.locator("#imagerySource").evaluate(n=>[n.textContent,n.dataset.tiles,n.dataset.roofs]))
    await p.click("#imagery")
    await p.waitForSelector("#imagerySource",{state:"hidden"})
  }
}
try{
 for(const w of widths){
   await run("geo",w,geo)
   await run("aerial",w,photoMap)
   await run("commute",w,commute)
 }
}finally{await b.close()}
