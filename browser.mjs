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
    await p.waitForSelector("#imagerySource[data-ready=true]")
    const [wanted,shown,fail]=await p.locator("#imagerySource").evaluate(n=>[n.dataset.wanted,n.dataset.tiles,n.dataset.missing].map(Number))
    assert.ok(wanted<=64&&shown===wanted&&!fail,"school view lost photo cells "+[name,wanted,shown,fail])
    await snap(p,name+"-aerial")
    console.log("photo",name,await p.locator("#imagerySource").evaluate(n=>[n.textContent,n.dataset.tiles,n.dataset.roofs]))
    if(name==="naha"){
      await p.click("#tilt")
      await waitMap(p)
      await p.waitForSelector("#imagerySource[data-ready=true]")
      assert.equal(await p.getAttribute("#imagerySource","data-missing"),"0")
      await snap(p,"naha-top")
    }
    await p.click("#imagery")
    await p.waitForSelector("#imagerySource",{state:"hidden"})
  }
}
const tab=(p,n)=>p.locator('[data-tab="'+n+'"]:visible').first().click()
const local=(p,k)=>p.evaluate(name=>JSON.parse(localStorage.getItem("atlas."+name+".v1")),k)
const textDownload=async(p,sel)=>{
 const file=p.waitForEvent("download")
 await p.locator(sel).first().click()
 const d=await file
 assert.match(d.suggestedFilename(),/\.ics$/)
 const a=[]
 for await(const c of await d.createReadStream())a.push(c)
 return Buffer.concat(a).toString()
}
async function academics(p,mobile,urls){
 await p.goto(path("shuri"))
 await p.waitForSelector(".school-info")
 if(mobile){
   assert.equal(await p.locator("#world canvas").count(),0)
   assert.ok(!urls.some(u=>u.includes("/assets/three-")||u.includes("/assets/map-")))
 }
 await p.waitForFunction(()=>document.querySelector(".schoolPhoto")?.naturalWidth>10)
 await snap(p,"school")
 await p.click(".viewPhoto")
 await p.waitForSelector(".photoViewer[open]")
 await snap(p,"photo")
 await p.keyboard.press("Escape")
 await act(p,"heart",".school-info")
 const sentinel="面談MEMO <img src=x onerror=alert(1)> & 数学"
 await p.fill("#schoolMemo",sentinel)
 assert.match(await read(p,"#memoState"),/保存しました/)
 await p.reload()
 assert.equal(await p.inputValue("#schoolMemo"),sentinel)
 assert.equal(await p.locator('img[src=x]').count(),0)
 await tab(p,"saved")
 assert.equal(await p.locator(".school-row").count(),1)
 assert.match(await read(p,".school-row"),/首里高校/)
 await snap(p,"saved")
 await tab(p,"list")
 if(mobile){
   assert.equal(await p.locator(".school-row").count(),71)
   await snap(p,"school-list")
   await act(p,"tableMode")
 }
 assert.equal(await p.locator("[data-row]").count(),179)
 await snap(p,"directory")
 const look=async(q,s,n=1)=>{
    await p.fill("#search",q)
    await frames(p)
    assert.equal(await read(p,"#resultCount b"),String(n))
    assert.match(await read(p,"#directoryBody"),new RegExp(s))
 }
 await look("沖尚","沖縄尚学")
 await look("Ｎ高校","N高校")
 await look("沖縄県立那覇高等学校","那覇高校")
 await look("しゅり","首里東高校",2)
 await look("通信","沖縄中央高校",9)
 await look("","エナジックスポーツ高等学院",71)
 await p.click('.quick [data-key="private"]')
 assert.equal(await p.locator("[data-row]").count(),13)
 await snap(p,"private")
 await p.click('.quick [data-key=""]')
 await act(p,"filter","#finder")
 await p.selectOption("[name=town]","名護市")
 assert.ok(await p.isChecked("[name=zoneOnly]"))
 const predicted=await read(p,"#applyFilters")
 await p.dispatchEvent("[name=zoneOnly]","change")
 assert.equal(await read(p,"#applyFilters"),predicted)
 await p.selectOption("[name=track]","全日制")
 await p.selectOption("[name=high]","55")
 assert.ok(await p.isChecked("[name=zoneOnly]"))
 await snap(p,"filter")
 const expected=parseInt(await read(p,"#applyFilters"))
 assert.ok(expected>2&&expected<59)
 await p.click("#applyFilters")
 assert.equal(await read(p,"#resultCount b"),String(expected))
 await snap(p,"filtered")
 await act(p,"filter","#finder")
 await act(p,"clearFilters","#modal")
 await act(p,"dates","#appbar")
 await snap(p,"dates")
 const ics=await textDownload(p,'#modal .primary[data-act=download]')
 assert.equal((ics.match(/BEGIN:VEVENT/g)||[]).length,milestones.length)
 assert.ok(ics.includes("20270205")&&ics.includes("20270208"))
 const single=await textDownload(p,'#modal [data-act=download][data-id]:visible')
 assert.equal((single.match(/BEGIN:VEVENT/g)||[]).length,1)
 assert.ok(!decodeURI(urls.join(" ")).includes("面談MEMO"))
}
async function comparison(p,mobile,urls){
 await p.addInitScript(()=>{
   Object.defineProperty(navigator,"share",{value:async data=>{window.lastShare=data}})
   window.print=()=>{}
 })
 await p.goto(path("shuri"))
 await p.fill("#schoolMemo","PRIVATE-123123123")
 await act(p,"shareSchool")
 const publicUrl=await p.evaluate(()=>window.lastShare.url)
 assert.equal(publicUrl,path("shuri"))
 await tab(p,"compare")
 await act(p,"choose","#modal")
 const choices=["首里","那覇国際","那覇商業","沖縄尚学","八重山"]
 for(const [index,q] of choices.entries()){
    await p.fill("#compareFind",q)
    await act(p,"toggleCourse",".choice[data-index='"+id(q)+"']")
    assert.equal(await read(p,"#chosenCount"),String(Math.min(4,index+1)))
 }
 assert.match(await read(p,"#notice"),/4件/)
 await act(p,"compare",".sticky-actions")
 await snap(p,"compare-four")
 const before=await local(p,"compare")
 assert.equal(before.length,4)
 await act(p,"origin","#modal")
 await p.fill("#placeQuery","県庁前駅")
 await p.locator("#places button").first().click()
 await p.waitForFunction(()=>document.querySelector(".compare-table")?.innerText.includes("48分"))
 await act(p,"compareRail","#modal")
 await p.waitForFunction(()=>document.querySelector(".compare-table")?.innerText.includes("6,540"))
 await p.locator("#modal .table-wrap").evaluate(n=>{n.scrollTop=n.scrollHeight;n.scrollLeft=n.scrollWidth})
 await snap(p,"compare-travel")
 await p.click("#modal .code-share summary")
 await p.locator("#modal .code-box svg").screenshot({path:dir+"/"+p.viewportSize().width+"-code.png"})
 await act(p,"print","#modal")
 assert.match(await readHTML(p,"#printArea"),/通学定期/)
 assert.doesNotMatch(await readHTML(p,"#printArea"),/PRIVATE-|県庁前/)
 if(!mobile)await p.pdf({path:dir+"/compare.pdf",preferCSSPageSize:true})
 await act(p,"shareCompare","#modal")
 const shared=await p.evaluate(()=>window.lastShare)
 assert.equal(shared.url,base+"#compare/"+before.join(","))
 assert.doesNotMatch(JSON.stringify(shared),/PRIVATE-|県庁前/)
 await p.goto(shared.url)
 await p.waitForSelector(".shared")
 await snap(p,"shared")
 await act(p,"toggleCourse","#modal")
 assert.equal(await p.locator(".compare-table thead th[scope=col]").count(),3)
 assert.deepEqual(await local(p,"compare"),before)
 await act(p,"close","#modal")
 await p.waitForFunction(()=>!location.hash)
 assert.equal(await read(p,"#compareCount"),"4")
 assert.deepEqual(await local(p,"compare"),before)
 await p.goto(shared.url)
 await p.waitForSelector(".shared")
 await act(p,"toggleCourse","#modal")
 await act(p,"takeShared")
 await act(p,"confirmShared")
 assert.deepEqual(await local(p,"compare"),before.slice(1))
 assert.doesNotMatch(urls.join(" "),/PRIVATE-/)
 await p.keyboard.press("Escape")
 await p.goto(base+"#compare/%3Csvg%3E,undefined,constructor")
 assert.equal(await p.locator(".compare-table:visible").count(),0)
}
const readHTML=(p,sel)=>p.locator(sel).evaluate(e=>e.textContent)
const geoOpt={geolocation:{longitude:127.679301,latitude:26.214422},permissions:["geolocation"]}
async function privacy(p,mobile,urls){
 await p.addInitScript(()=>{
   const gps=navigator.geolocation.getCurrentPosition.bind(navigator.geolocation)
   window.gpsRequests=0
   navigator.geolocation.getCurrentPosition=(...args)=>{window.gpsRequests++;return gps(...args)}
 })
 await p.goto(base)
 await waitMap(p)
 assert.equal(await p.evaluate(()=>window.gpsRequests),0)
 await p.click("#locate")
 await p.waitForSelector("#mapCard [data-act=cardStart]")
 assert.equal(await p.evaluate(()=>window.gpsRequests),1)
 assert.equal(await local(p,"home"),null)
 await snap(p,"locate")
 await act(p,"cardStart")
 await act(p,"saveHome")
 assert.equal(await local(p,"home"),null)
 await act(p,"confirmHome")
 assert.deepEqual(await local(p,"home"),{lat:geoOpt.geolocation.latitude,lon:geoOpt.geolocation.longitude})
 await p.reload()
 await tab(p,"commute")
 await act(p,"home")
 await p.waitForSelector("#commuteChoices [data-act=destination]")
 await snap(p,"home")
 await act(p,"forgetHome")
 assert.equal(await local(p,"home"),null)
 assert.equal(await p.evaluate(()=>window.gpsRequests),0)
 assert.ok(!urls.some(u=>/127.67930|26.21442/.test(u)))
 await p.goto(path("shuri"))
 await act(p,"heart",".school-info")
 await p.fill("#schoolMemo","秘密の自宅")
 await act(p,"toggleCourse",".course")
 await act(p,"help","#appbar")
 await p.locator("#modal details").filter({has:p.locator("[data-act=deleteData]")}).locator("summary").click()
 await act(p,"deleteData")
 assert.ok(await local(p,"notes"))
 await act(p,"confirmDelete")
 for(const key of ["home","notes","saved","compare"])assert.equal(await local(p,key),null)
}
async function degrade(p,mobile){
 await p.addInitScript(()=>{
    Object.defineProperty(window,"localStorage",{get(){throw new DOMException("restricted","SecurityError")}})
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(c,...a){return c.startsWith("webgl")?null:get.call(this,c,...a)}
 })
 await p.goto(base)
 await p.waitForSelector(".map-error [data-act=school]:visible")
 await p.fill("#search","首里高校")
 await frames(p)
 await act(p,"school")
 await act(p,"heart",".school-info")
 assert.match(await read(p,"#notice"),/保存できません/)
 await act(p,"routeSchool")
 await nearby(p,"県庁前駅")
 assert.match(await read(p,".walk-top"),/48分/)
 await snap(p,"without-webgl")
}
async function guide(p,mobile){
 for(const [key,pat,name] of [["shuri-f",/第3号.*第4号.*第12号/,"shuri"],["chubuno-sk",/3\.6.*ランク/,"chubuno"],["miyasou-sh",/集団面接/,"miyasou"],["nago-f",/過年度卒業者のみ/,"nago"]]){
   const s=catalog.find(s=>s.courses.some(c=>c.id===key))
   await p.goto(path(s.slug))
   const section=p.locator('[data-guide="'+key+'"]')
   await section.locator('summary').click()
   await section.evaluate(n=>n.scrollIntoView({block:"center"}))
   await frames(p)
   assert.match(await section.innerText(),pat)
   assert.ok((await section.locator('.guide-source').getAttribute('href')).startsWith("https://"))
   await snap(p,name+"-guide")
 }
 await p.goto(path(catalog.find(s=>s.short==="沖縄中央").slug))
 assert.equal(await p.locator(".selection").count(),0)
 await snap(p,"irabu-private")
}
async function links(p,mobile){
 const start=catalog[id("首里")],next=catalog[id("沖縄尚学")]
 const current=async s=>{
   const title=await p.title()
   assert.equal(await p.locator('[property="og:title"]').getAttribute("content"),title)
   const link=await p.locator('link[rel=canonical]').getAttribute('href')
   assert.equal(link,await p.locator('[property="og:url"]').getAttribute("content"))
   const json=JSON.parse(await p.locator('[type="application/ld+json"]').textContent())
   assert.equal(json.url,link)
   assert.equal(json.description,await p.locator('meta[name="description"]').getAttribute('content'))
   assert.equal(p.url(),s?path(s.slug):base)
   if(!s){
     assert.equal(json.mainEntity.itemListElement.length,71)
     return
   }
   assert.ok(title.includes(s.name))
   assert.equal(json.mainEntity.name,s.name)
   const box=p.locator('.school-info [data-aid="'+(s.isPrivate?"private":"public")+'"]')
   await box.locator("summary").click()
   await box.evaluate(n=>n.scrollIntoView({block:"start"}))
   const addresses=await box.locator("a").evaluateAll(nodes=>nodes.map(n=>n.href))
   assert.equal(addresses.length,6)
   assert.ok(addresses.slice(0,4).every(addr=>addr.startsWith("https://www.pref.okinawa.jp/kyoiku/"+(s.isPrivate?"gakko/1023180/":"edu/1008819/1008843/"))))
   await snap(p,"aid-"+s.slug)
 }
 await p.goto(path(start.slug))
 await p.waitForSelector(".school-info")
 await current(start)
 await tab(p,"list")
 await current()
 await p.fill("#search",next.name)
 await frames(p)
 await p.locator(`[data-act="school"][data-id="${next.index}"]:visible`).first().click()
 await current(next)
 await p.goBack()
 await p.waitForSelector("#search:visible")
 await current()
 assert.equal(await p.inputValue("#search"),next.name)
 await p.goForward()
 await p.waitForSelector(".school-info")
 await current(next)
}
try{
 for(const w of widths){
   await run("geo",w,geo)
   await run("aerial",w,photoMap)
   await run("academics",w,academics)
   await run("comparison",w,comparison)
   await run("privacy",w,privacy,geoOpt)
   await run("degrade",w,degrade)
   await run("guide",w,guide)
   await run("links",w,links)
   await run("commute",w,commute)
 }
}finally{await b.close()}
