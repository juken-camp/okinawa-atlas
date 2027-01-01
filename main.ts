import {routeSteps,nameSteps,stepSlice,type StepChoice} from "./route-steps.ts"
import {stepList,stepMap,labelStepRows} from "./step-view.ts"
import {inspectRoad,roadSlice,type RoadChoice,type RoadReview} from "./road-review.ts"
import {reviewMap,reviewList,validReviewTab} from "./road-view.ts"
import type {Route} from "./foot.ts"
import {district} from "./locality.ts"
import {walkBands,type ReachDisplay} from "./reach.ts"
import {reachPanel,reachSettings} from "./reach-view.ts"
import {busGuide} from "./bus-guide.ts"
import {accessRows,accessCredit} from "./access-view.ts"
import type {AccessPoint} from "./school-access.ts"
import {siteOf,entries,siteTitle} from "./sites.ts"
import {blankGrades,type GradeDraft} from "./grades.ts"
import {bindCalculator} from "./grade-view.ts"
import {createClock,resetBusTimes} from "./arrival.ts"
import {updateClock,resetClock} from "./arrival-view.ts"
import {syncMetadata} from "./seo.ts"
import {renderSVG} from "uqr"
import {catalog,activeFilters,bySlug,blankFilter,filterSchools,safe,normal,type Filter,type School,type Match} from "./catalog.ts"
import {directoryTable,directoryFilters} from "./directory.ts"
import {sources} from "./sources.ts"
import {routeProblem,discovery} from "./outing.ts"
import {searchAt} from "./place-search.ts"
import {placeTimes} from "./nearby-view.ts"
import {mapPlaceDetails} from "./selected-place.ts"
import {stopRecords,schoolPoint,routeLocation as toCoord,type Point} from "./explore.ts"
import {areaOf,type MapState,type Action,type DisplayRoute} from "./map-state.ts"
import {calendarFile,milestones,todayJST} from "./calendar.ts"
import {shell,all,el,val,icon,heart,thumb,external,pathFor,url,badge,dateCard} from "./ui.ts"
import {searchHead,resultRow,filterTags,filterContent,zoneSub,mobileSearch,legend} from "./search-view.ts"
import {detailPage,comparePage,chooser,coursesById,maxCompare} from "./school-view.ts"
import {gradeReadout,plannerPage,placeDialog,placeNames,miniRoute,pickerRows,travelHelp,travelResult,type Planner,type Travel} from "./route-view.ts"
import {dates,metricHelp,help,streetKey} from "./support.ts"
import "./place-library.css"
import {bookmarked,canBookmark,findSaved,placeKey,placeLimit,putPlace,type SavedPlace} from "./place-book.ts"
import {attachPlaces,bookmarkEditor,placeLibrary,removeBookmark} from "./place-library.ts"
import {keys,store,savedPlaces,readCompare,readNotes,myHome,savedSchools,filterCompare,shareUrl,request,disposeWorker} from "./session.ts"
import {bindPhoto} from "./photos.ts"
import {profile,separation,walkingTime,type Summary} from "./commute.ts"
import type {Trip} from "./transit.ts"
import {canCompareTransit,travelLabel,type Transit,type CompareMode,type TravelTable} from "./compare-travel.ts"
import {SchoolBuses,schoolBusIndex} from "./school-bus.ts"
import type {Coord} from "./foot.ts"
import type {Launch} from "./drive/launcher.ts"
import {routeCheck,type RouteCheck} from "./route-check.ts"
import "./route-check.css"
import "./parking-view.css"
import "./stopover-map.css"
import {wholeRoute,wholeStrip,type WholeRoute} from "./stopover-map.ts"
import {linkedRoute,transferStrip,type ParkMap} from "./parking-map.ts"
import {compareSection,legPins,setTripPoint,swapTrip,tripPoint,type LegPins,type TripEnd,type TripPin} from "./trip-pins.ts"
import {canStop,outingLeg,selectStopLeg,stopRoutes} from "./stopover.ts"
import {showParking} from "./parking-view.ts"
import {routePair,sameAccess,type RoutePart,type RouteEnd} from "./route-access.ts"

const base=new URL("./",document.baseURI)
if(!document.querySelector("base")){
 const tag=document.createElement("base");tag.href=base.href;document.head.prepend(tag)
}else document.querySelector("base")!.href=base.href
el("app").innerHTML=shell()
const app=el("app"),side=el("side"),modal=el("modal") as HTMLDialogElement
const small=matchMedia("(max-width: 840px)")
type Page="map"|"list"|"saved"|"school"|"commute"
let page:Page="map",fromPage:Page="map",priorPage:Page="map",prevScroll=0
let smallTable=false,sortAscending=true
let f=blankFilter(),saved=savedSchools(),compared=readCompare(),notes=readNotes(),shared:string[]|null=null
const ids=()=>shared??compared
let selected=-1,region=0,metric=0,target:Point|undefined,journey:DisplayRoute|undefined,folded=false
let parkMap:ParkMap|undefined
let stopMap:WholeRoute|undefined
let picked:Point|undefined,picking=false,mapOnly=false,mapFailed=false,pointCard:Point|undefined,schoolCard:School|undefined
let results:Match[]=[],times=new Map<number,number>(),walks=new Map<number,Summary>()
let schoolBuses=new SchoolBuses()
const routes:TravelTable["routes"]={rail:new Map<number,Trip|null>(),bus:schoolBuses.routes}
const pending=new Set<Transit>()
type Scroll={x:number;y:number;outer:number}
let comparisonReturn:{guest:string[]|null;scroll:Scroll}|undefined
let panel:CompareMode="study"
const plan:Planner={clock:createClock(),mode:"walk",noSteps:false,reverse:false,pace:80,trips:[],tripIndex:0,error:"",busy:false,home:myHome()}
// Preserve the school, its departure point and school comparisons when the
// visitor instead explores two everyday places. Neither endpoint is persisted.
const outing:Planner={daily:true,clock:createClock(),mode:"walk",noSteps:false,reverse:true,pace:80,kph:30,trips:[],tripIndex:0,error:"",busy:false}
let everyday=false
const isOuting=()=>page==="commute"&&everyday
const itinerary=()=>isOuting()?outing:plan
let batch=0,routing=0,locating=0,batchStatus="",noticeTimer=0
let placeResults:Point[]=[],near:Point[]=[]
let world:ReturnType<typeof import("./map.ts")["createMap"]>|undefined
let starting=false,gradeIndex=0
let reach:ReachDisplay|undefined
type SectionChoice=RoadChoice|StepChoice
let inspection:SectionChoice|undefined
const reviews=new WeakMap<Route,RoadReview>()
// Adjusted school-side points live only in this tab. Never write them to
// history, storage, the network or a shared comparison link.
const entryPins=new Map<number,Point>()
const schoolEndpoint=(i:number)=>entryPins.get(i)??schoolPoint(i)
let placingEntry=false, campus=false, entrySchool:School|undefined
const tableView=()=>page==="list"&&(!small.matches||smallTable)&&!picking
const listTarget=()=>el("directoryBody")??el("school-list")
const isSearchPage=()=>page==="saved"||page==="list"||page==="map"
const toList=()=>small.matches?"list":"map"
function toast(message:string){
 const node=el("notice")
 ;(modal.open?modal:app).append(node)
 node.textContent=message;node.hidden=false
 clearTimeout(noticeTimer);noticeTimer=window.setTimeout(()=>node.hidden=true,4100)
}
function persist(k:string,data:unknown){
 if(!store(k,data)){toast("保存できませんでした。ブラウザの保存設定をご確認ください。");return false}
 return true
}
function controls(){
 const show=modal.open&&modal.dataset.kind==="compare"?"compare":page==="school"?fromPage:page
 all("[data-tab]").forEach(b=>{
   if(b.dataset.tab===show)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current")
 })
 for(const [id,n] of [["savedCount",saved.size],["compareCount",ids().length]] as const){
   el(id).hidden=!n;el(id).textContent=String(n)
 }
}
function writePath(s?:School,push=false){
 const next=url(s?pathFor(s):isOuting()?"./#route":"./")
 // Only save navigation context. Filters, locations and notes stay out of history.
 const state={school:s?.slug||"",view:page==="list"||page==="saved"?page:"map"}
 if(location.href!==next||history.state?.view!==state.view)history[push&&location.href!==next?"pushState":"replaceState"](state,"",next)
 syncMetadata(s)
}
function show(title:string,html:string,kind="normal"){
 if(modal.contains(el("notice"))){el("notice").hidden=true;app.append(el("notice"))}
 locating++
 modal.className=kind
 modal.dataset.kind=kind
 modal.innerHTML=`<div class="dialog-top"><h2 id="dialogTitle">${safe(title)}</h2><button data-act="close" class="icon-button" aria-label="閉じる">${icon("close")}</button></div><div class="dialog-body">${html}</div>`
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
 const heading=el("dialogTitle")
 heading.tabIndex=-1
 heading.focus({preventScroll:true})
 controls()
}
function close(){if(modal.open){locating++;modal.close()}controls()}
modal.addEventListener("close",()=>{
 if(modal.open)return
 if(modal.contains(el("notice"))){el("notice").hidden=true;app.append(el("notice"))}
 if(modal.dataset.kind==="places-dialog")locating++
 editingPlace=undefined
 if(shared&&!picking){
    shared=null
    if(isSearchPage()){
      const top=listTarget()?.scrollTop??0;listBody();if(listTarget())listTarget().scrollTop=top
    }else if(page==="school")renderDetails(true)
    if(location.hash.startsWith("#compare/"))writePath(page==="school"?catalog[selected]:undefined)
 }
 if(modal.dataset.kind==="filter-dialog"){editing=undefined;modal.replaceChildren()}
 if(modal.dataset.kind==="meeting-dialog")modal.replaceChildren()
 updateCount=undefined
 modal.dataset.kind="";controls()
})
modal.addEventListener("click",e=>{
 if(e.target!==modal)return
 const b=modal.getBoundingClientRect()
 if(e.clientX<b.x||e.clientY<b.y||e.clientX>b.right||e.clientY>b.bottom)dismissDialog()
})
async function share(title:string,link:string){
 if(navigator.share)try{await navigator.share({title,url:link});return}catch(e){if(e instanceof DOMException&&e.name==="AbortError")return}
 await copy(link,"共有リンクをコピーしました")
}
async function copy(text:string,done:string){
 try{await navigator.clipboard.writeText(text);toast(done)}
 catch{show("コピーして使う",`<label>内容を選択してコピーしてください<input id="copyText" readonly value="${safe(text)}"></label>`);(el("copyText") as HTMLInputElement).select()}
}
function refresh(){
 results=filterSchools(f,times,page==="saved"?saved:undefined)
}
function view():MapState{
 const review=mapPick?.review
 return {region,metric,selected,results,saved,target,picking:picking&&(!review||review.editing),
   journey:review?.display??stopMap??parkMap??journey,campus,reach}
}
function adjustPage(){
 app.dataset.page=page
 app.classList.toggle("table-view",tableView())
 el("directory").hidden=!tableView()
 if(!tableView()&&el("directory").childElementCount)el("directory").replaceChildren()
 app.classList.toggle("full-map",mapOnly||picking)
 app.classList.toggle("folded",folded)
 app.classList.toggle("finding",picking)
 app.classList.toggle("reach-view",!!reach)
 app.classList.toggle("placing-entry",picking&&placingEntry)
 app.classList.toggle("map-error",mapFailed)
 app.classList.toggle("map-detail",!!pointCard||!!schoolCard||page==="school"||page==="commute")
 const previewing=!!mapPick?.review&&!mapPick.review.editing
 app.classList.toggle("checking-route",!!mapPick?.review)
 app.classList.toggle("checking-ride",previewing)
 el("pickBox").hidden=!picking||previewing
 if(!picking||previewing)el("pickBox").querySelector(".match-road")?.remove()
 controls()
}
function failMap(){
 parkMap=stopMap=undefined
 mapFailed=true
 app.classList.add("map-error")
 if(mapPick)finishMapPick()
 el("loading").textContent="3D地図を表示できません。高校一覧・比較・ルート検索は利用できます。"
 el("loading").hidden=false
 if(reach||mapOnly){reach=undefined;clearSpan();mapOnly=false;cards();adjustPage()}
 if(page==="map"||picking){page="list";mapOnly=picking=false;paint("keep")}
 // A background WebGL failure must not cover the shared-place choices.
 if(modal.dataset.kind!=="meeting-dialog")toast("地図を表示できません。高校一覧とルート検索は利用できます。")
}
// A fresh #drive link fills the viewport with the trip selector. Do not
// compete for a second GL context or decode the whole island behind it.
// A previously opened school map stays mounted, including its camera.
function showMapAfterDrive(){
 if(!app.classList.contains("direct-drive"))return
 app.classList.remove("direct-drive")
 // Suspended documents resume on the first frame after pageshow.
 if(document.hidden)requestAnimationFrame(()=>draw())
 else draw()
}
function draw(action:Action="keep"){
 adjustPage()
 el("legendBox").innerHTML=legend(metric)
 el("mobileSearch").innerHTML=mobileSearch(f,results.length)
 const filtered=results.length!==catalog.length
 all("#regions button").forEach(b=>{
   const id=Number(b.dataset.id)
   b.setAttribute("aria-pressed",String(id===region))
   const count=results.filter(({school:s})=>id===0?s.island===0:s.region===id).length
   if(filtered){
     b.dataset.count=String(count)
     b.title="該当する学校 "+count+"校"
   }
   else{delete b.dataset.count;b.title=""}
 })
 if(mapFailed||app.classList.contains("direct-drive"))return
 const mapVisible=el("world").clientWidth>0
 if(world){world.update(view(),action);return}
 if(starting||!mapVisible)return
 starting=true
 import("./map.ts").then(mod=>{
   world=mod.createMap(view(),{
     school:i=>{if(!picking)detail(i)},
     point:p=>placeCard(p),
     road:p=>{
       if(!reach?.area)return
       reach.spot={...p,name:district(p)||"選択した道"}
       cards();draw()
     },
     reachError:()=>{
       if(!reach)return
       reach.status="error";reach.area=undefined;cards();draw()
     },
     center:p=>{
       picked=p
       el("pickName").textContent=p.name+"　"+p.lat.toFixed(5)+" , "+p.lon.toFixed(5)
     },ready:()=>app.classList.add("map-ready"),fail:failMap
   })
   if(action==="results"||action==="focus")world.move(action)
 }).catch(e=>{console.warn(e);failMap()})
}
function resultRegion(){
 if(!results.length)return
 const first=results[0].school
 if(results.every(m=>m.school.region===first.region))region=first.region
 else if(results.some(m=>m.school.island===0))region=0
 else region=first.island
}
function listBody(){
 if(!el("school-list"))return
 const list=el("school-list")
 const n=activeFilters(f)
 all(".filter-count").forEach(b=>b.textContent=n?String(n):"")
 all(".quick button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.act==="zone"?!!f.town:b.dataset.act==="minutes"?!!f.minutes:f.group===b.dataset.key)))
 const applied=side.querySelector<HTMLElement>(".applied")!
 applied.innerHTML=filterTags(f);applied.hidden=!applied.innerHTML
 el("resultCount").innerHTML=`<b>${results.length}</b>校 <small>${results.reduce((n,m)=>n+m.courses.length,0)}学科・課程</small>`
 let prefix=""
 if(plan.origin)prefix=`<button data-act="origin" class="origin-row">${icon("flag",16)}<span>${safe(plan.origin.name)}から　${batchStatus||"徒歩 分速"+plan.pace+"m"}</span>${icon("edit",15)}</button>`
 if(page==="saved"&&savedPlaces().length)prefix=`<button class="origin-row" data-act="book">${icon("bookmark",16)}<span>保存した場所</span>${icon("right",16)}</button>`+prefix
 el("dirMode")?.remove()
 if(page==="list"&&small.matches)el("resultCount").insertAdjacentHTML("afterend",`<button id="dirMode" data-act="tableMode" class="text-link">${icon("list",14)}${smallTable?"学校別へ":"学科別へ"}</button>`)
 if(tableView()){
   list.innerHTML=prefix+directoryFilters(f)+`<div class="bottom-note">${dateCard()}<button data-act="help" class="text-link">使い方・データの出典</button></div>`
   const sort=el("sort") as HTMLSelectElement
   sort.value=f.sort
   const isDefault=sortAscending===["kana","area","near"].includes(f.sort)
   for(const o of sort.options){
     const base=o.dataset.base??=o.text
     o.text=!isDefault&&o.value===f.sort?base.replace("高い","低い").replace("短い","長い").replace("多い","少ない").replace("五十音順","五十音の逆順"):base
   }
   el("directory").innerHTML=directoryTable(results,f,ids(),sortAscending,!!plan.origin)
   return
 }
 const hasSaved=saved.size||page!=="saved"
 list.innerHTML=prefix+(results.length?results.map((m,i)=>resultRow(m,f,metric,saved.has(m.school.short),ids(),i)).join(""):`<div class="blank">${icon(hasSaved?"search":"heart",35)}<h3>${hasSaved?"条件に合う高校がありません":"気になる高校を保存"}</h3><p>${hasSaved?"検索語を短くするか、条件を減らしてみてください。":"学校名の横にあるハートを押すと、この端末でいつでも見返せます。"}</p><button class="light" data-act="${hasSaved?"clearAll":"list"}">${hasSaved?"検索条件をすべて解除":"高校一覧を見る"}</button></div>`)
 +`<div class="bottom-note">${dateCard()}<p>県立の募集は2027年度、偏差値・内申点・倍率は2026年度の参考値です。${plan.origin?"徒歩時間は道路上で12km以内を集計します。":""}</p><button data-act="help" class="text-link">使い方・データの出典</button>　${external(sources.camp,"JUKEN CAMP")}</div>`
 list.scrollTop=0
}
function renderDetails(preserve=false){
 const s=catalog[selected]
 if(!s||page!=="school")return
 const top=preserve?side.querySelector(".scroll")?.scrollTop??0:0
 // Replacing the side panel for a heart or course change should not close
 // the admission conditions the student is reading.
 const panels=()=>Array.from(side.querySelectorAll<HTMLDetailsElement>("details")).filter(d=>!d.closest("#nearby"))
 const disclosure=preserve?panels().map(d=>d.open):[]
 const wasNear=preserve&&!!side.querySelector("#nearby details[open]")
 const match=results.find(m=>m.school===s)?.courses.map(c=>c.id)??[]
 side.innerHTML=detailPage(s,f,saved.has(s.short),ids(),match,notes[s.slug]||"",plan.origin?.name||"",times.get(selected))
 if(preserve)panels().forEach((d,i)=>d.open=disclosure[i]??d.open)
 if(s.photo)bindPhoto(side.querySelector(".school-cover")!,s.short,modelFor(s))
 side.querySelector(".scroll")!.scrollTop=top
 const nearBox=el("nearby")
 near=[]
 nearBox.innerHTML=`<details${wasNear?" open":""}><summary>${icon("bus",17)}近くの駅・バス停から歩く</summary><div class="access-list" aria-live="polite"></div></details>`
 const disclosureEl=nearBox.querySelector("details")!
 const body=nearBox.querySelector(".access-list")!
 let started=false
 async function populate(){
    if(started||!disclosureEl.open)return
    started=true
    body.innerHTML='<p class="hint">歩ける道路を確認中…</p>'
    const adjusted=entryPins.has(s.index)
    try{
       let rows:AccessPoint[]|undefined
       if(adjusted||plan.noSteps){
         const r=await request({mode:"access",area:s.island,from:toCoord(schoolEndpoint(s.index)),noSteps:plan.noSteps,pace:plan.pace})
         rows=r.access
       }else{
         const data=(await import("./school-access.json")).default as unknown as Record<string,AccessPoint[]>
         rows=data[s.short]
       }
       if(!rows)throw Error("missing access")
       if(!body.isConnected)return
       near=rows
       body.innerHTML=accessRows(rows,plan.pace,adjusted,plan.noSteps,s)
       if(wasNear)side.querySelector(".scroll")!.scrollTop=top
    }catch{
       body.innerHTML='<p class="hint">経路データを取得できませんでした。閉じて開くと再試行できます。</p>'
       started=false
    }
 }
 disclosureEl.ontoggle=populate
 if(wasNear)void populate()
}
function modelFor(s:School){return '<span class="symbol" style="background-position:'+s.index%9*12.5+'% '+Math.floor(s.index/9)*12.5+'%"></span>'}
function siteInfo(){
 const box=el("siteInfo")
 const school=picking?(placingEntry?entrySchool:undefined):campus?schoolCard:undefined
 box.hidden=!school
 app.classList.toggle("site-view",!!school)
 if(!school){box.innerHTML="";return}
 const site=siteOf(school),list=entries(site)
 const summary=site?`<a href="https://www.openstreetmap.org/way/${site.way}" target="_blank" rel="noopener noreferrer">${siteTitle(site)}の目安 ${icon("external",12)}</a>`:"学校の代表点"
 box.innerHTML=`<div class="site-legend">${site?'<i></i>':""}${summary}${!picking?`<button data-act="campus" aria-label="学校周辺に戻す">${icon("reset",16)}</button>`:""}</div>`
 + (list.length?`<div class="gate-list">${list.map((g,i)=>`<button data-act="gate" data-id="${i}"><b>${g.code}</b>${g.label}</button>`).join("")}</div><small>通行できる門は学校にご確認ください。</small>`:!picking?site?.kind==="建物"?'<small>地図にある建物の輪郭です。撮影時期や建て替えで写真と異なる場合があります。</small>':'<small>入口は学校の案内で確認してください。</small>':"")
}
// The placement card can grow with the address, text zoom or rotation.
new ResizeObserver(([entry])=>{
 if(entry.target.querySelector(".poi-card,.park-strip,.whole-route")&&entry.contentRect.height)
   el("world").style.setProperty("--point-height",entry.target.clientHeight+"px")
}).observe(el("mapCard"))
function cards(){
 siteInfo()
 const box=el("mapCard")
 box.innerHTML=""
 const c=schoolCard,p=pointCard
 if(stopMap)box.innerHTML=wholeStrip(stopMap,outing)
 else if(parkMap)box.innerHTML=transferStrip(parkMap,outing)
 else if(inspection&&journey?.section)box.innerHTML=inspection.tab==="steps"?stepMap(inspection):reviewMap(inspection)
 else if(reach)box.innerHTML=reachPanel(reach,catalog[selected])
 else if(c)box.innerHTML=`<button data-act="school" data-id="${c.index}" class="mini-main"><span class="thumb">${thumb(c,true)}</span><span><b>${safe(c.name)}</b><small>${c.city} ・ 学科と入試を見る</small></span></button><button class="light" data-act="cardRoute">${icon("route",18)}通学</button><button class="icon-button" data-act="closeMap" aria-label="閉じる">${icon("close")}</button>`
 if(c&&campus)box.innerHTML+=`<button data-act="campusEntry" class="site-select">${icon("pin",16)}通学ルートの学校側を指定する ${icon("right",15)}</button>`
 else if(p)box.innerHTML=`<div class="poi-card">
   <div><div class="mini-main">${icon("pin")}<span><b>${safe(p.name)}</b>${mapPlaceDetails(p)}</span></div>
    ${canBookmark(p)?`<button class="icon-button bookmark-pin" data-act="newBookmark" data-key="card" aria-label="この場所を保存・編集">${icon("bookmark",19)}</button>`:""}
    <button class="icon-button" data-act="closeMap" aria-label="閉じる">${icon("close")}</button></div>
   <div><button data-act="fromPlace" class="light">${icon("flag",16)}ここから</button>
    <button data-act="toPlace" class="primary">${icon("route",16)}行き方</button>
    <button data-act="cardStart" class="quiet">${icon("school",16)}通学</button></div>
 </div>`
 else if(journey&&mapOnly&&!journey.section&&!parkMap&&!stopMap)box.innerHTML=miniRoute(itinerary())
 box.hidden=!box.innerHTML
 app.classList.toggle("has-card",!box.hidden)
 if(el("mapGrade"))syncProfile(gradeIndex)
}
function paint(action:Action="keep"){
 if(page!=="commute"&&!picking)comparisonReturn=undefined
 refresh();adjustPage()
 if(isSearchPage()){side.innerHTML=searchHead(f,page==="saved");listBody()}
 if(page==="school")renderDetails()
 if(page==="commute")renderPlanner()
 cards()
 draw(action)
}
function clearMap(){
 parkMap=stopMap=undefined
 // A map pick temporarily suspends its dialog. Leaving the map by a
 // different navigation action must not strand that hidden dialog.
 if(picking&&mapPick){
   mapPick.review?.panel.remove()
   mapPick.leave()
   mapPick=undefined
   beforePick=undefined
 }
 locating++
 inspection=undefined;reach=undefined;campus=false;selected=-1;schoolCard=pointCard=target=journey=undefined;mapOnly=picking=folded=false
}
function browse(next:Page,action:Action="region"){
 close();clearMap();page=mapFailed&&next==="map"?"list":next
 writePath()
 paint(action)
}
function detail(index:number,push=true){
 const s=catalog[index]
 if(!s)return
 if(isSearchPage()&&!schoolCard){fromPage=page;prevScroll=listTarget()?.scrollTop??0}
 if(page==="commute")fromPage=toList()
 close()
 clearMap()
 selected=s.index;page="school";region=s.region
 writePath(s,push)
 paint("school")
}
function back(){
 if(stopMap){endStopMap();return}
 if(parkMap){endParkMap();return}
 if(isOuting()&&mapOnly&&!journey){mapOnly=false;pointCard=undefined;cards();draw();return}
 if(journey?.section){closeSpan();return}
 if(reach){endReach();return}
 if(page==="commute"&&comparisonReturn){returnToComparison();return}
 if(page==="commute"&&priorPage==="school"&&plan.school){const savedPage=fromPage;detail(plan.school.index,false);fromPage=savedPage;controls();return}
 browse(page==="school"?fromPage:priorPage,"region")
 if(listTarget())listTarget().scrollTop=prevScroll
}
function goSchoolMap(s:School,closeUp=false){
 if(mapFailed){toast("この環境では3D地図を表示できません。");return}
 close();clearMap();page="map";selected=s.index;region=s.region
 schoolCard=s;campus=closeUp
 paint(closeUp?"campus":"school")
}
function placeCard(point:Point){
 if(picking||stopMap)return
 if(reach){
   reach.spot={...point}
   cards();draw();return
 }
 campus=false;target=point;schoolCard=undefined;pointCard=point
 cards();draw("target")
}
function endReach(){
 reach=undefined;mapOnly=false
 cards();draw("school")
 side.querySelector<HTMLElement>("[data-act=reach]")?.focus({preventScroll:true})
}
function displayReach(reframe=true){
 const focus=document.activeElement as HTMLElement
 const previous=focus?.dataset?.act==="reachLimit"?focus.dataset.id:undefined
 cards();draw(reframe?"reach":"keep")
 if(previous)el("mapCard").querySelector<HTMLButtonElement>(`[data-id="${previous}"]`)?.focus({preventScroll:true})
}
async function openReach(){
 const s=catalog[selected]
 if(!s||page!=="school")return
 if(mapFailed){toast("この環境では地図を表示できません。駅・バス停からの徒歩時間を利用できます。");return}
 close()
 const endpoint=toCoord(schoolEndpoint(selected))
 const r:ReachDisplay={status:"loading",endpoint,minutes:reach?.minutes??10,pace:plan.pace,noSteps:plan.noSteps,adjusted:entryPins.has(selected)}
 reach=r;mapOnly=true
 target=pointCard=undefined
 displayReach()
 const result=await request({mode:"reach",area:s.island,from:endpoint,noSteps:r.noSteps,pace:r.pace})
 r.area=result.reach??undefined
 r.status=r.area?"ready":result.error?"error":"missing"
 if(reach===r)displayReach()
}
function applyReach(){
 if(!reach)return
 const pace=Number(val("reachPace"))
 const avoid=(el("reachNoSteps") as HTMLInputElement).checked
 close()
 const again=avoid!==plan.noSteps
 if(plan.pace===pace&&!again)return
 plan.noSteps=avoid;plan.pace=pace
 if(again)void openReach()
 else{
   reach.pace=pace
   reach.spot=undefined
   displayReach()
 }
 if(plan.origin)void batchWalk()
 renderDetails(true)
}
function changeFilter(action:Action="results"){
 refresh()
 if(action==="results")resultRegion()
 listBody();draw(action)
}
// The location search temporarily replaces the filter dialog. Keep the
// unfinished form separate from the applied filters, even on pin selection.
type FilterEdit={draft:Filter,zone:boolean,compareBack:boolean,grades:GradeDraft}
let editing:FilterEdit|undefined
let updateCount:(()=>void)|undefined
function filters(zone=false,previous?:FilterEdit,walk=false){
 editing=previous??{draft:{...f},zone,grades:blankGrades(),compareBack:modal.open&&modal.dataset.kind==="compare"}
 const {draft,compareBack}=editing
 if(!plan.origin)draft.minutes=""
 show(zone?"通学区域を確認":"条件で絞り込む",filterContent(draft,editing.grades,plan.origin?.name,plan.pace),"filter-dialog")
 const form=el("filters") as HTMLFormElement
 const grade=form.elements.namedItem("grade") as HTMLInputElement
 const update=(changed="")=>{
   if(changed==="town"){
     draft.town=(form.elements.namedItem("town") as HTMLSelectElement).value
     draft.section="";el("zoneSub").innerHTML=zoneSub(draft)
     const within=form.elements.namedItem("zoneOnly") as HTMLInputElement
     within.disabled=!draft.town
     within.checked=!!draft.town&&!zone
   }
   const data=new FormData(form)
   for(const k of Object.keys(draft) as (keyof Filter)[]){
     if(["sort","query"].includes(k))continue
     if(k==="available"||k==="zoneOnly")draft[k]=data.has(k)
     else draft[k]=String(data.get(k)??"")
   }
   const z=form.elements.namedItem("zoneOnly") as HTMLInputElement
   z.disabled=!draft.town
   if(!draft.town)z.checked=draft.zoneOnly=false
   const button=el("applyFilters") as HTMLButtonElement
   const n=filterSchools(draft,times,page==="saved"?saved:undefined).length
   const badRange=!!(draft.low&&draft.high&&Number(draft.low)>Number(draft.high))
   const waiting=!!(draft.minutes&&batchStatus)
   button.disabled=badRange||waiting||!grade.validity.valid
   button.textContent=badRange?"偏差値の範囲を確認":!grade.validity.valid?"内申は33〜165点・0.5刻み":waiting?batchStatus:zone?"学区を反映":n+"校を表示"
 }
 bindCalculator(form,editing.grades,value=>{
   grade.value=String(value)
   update()
   grade.scrollIntoView({block:"center"})
   toast("内申点の目安を"+value+"点以下に設定しました")
 })
 grade.oninput=()=>update()
 updateCount=()=>{if(form.isConnected&&modal.open)update()}
 form.onchange=e=>update((e.target as HTMLInputElement).name)
 form.onsubmit=e=>{
   e.preventDefault();update()
   if((el("applyFilters") as HTMLButtonElement).disabled)return
   editing=undefined
   f=draft
   if(f.minutes)metric=5
   if(compareBack){compare();return}
   close()
   if(zone&&page==="school"){refresh();renderDetails(true);draw();return}
   if(!isSearchPage()){clearMap();page=toList();writePath()}
   refresh();resultRegion();paint("results")
 }
 update()
 if(walk||zone)el(walk?"walkingFilter":"zones").scrollIntoView({block:"start"})
}
function returnFilter(){
 if(editing)editing.draft.sort=f.sort
 filters(!!editing?.zone,editing,true)
}
function dismissDialog(){
 if(modal.dataset.kind==="places-dialog"){
   if(onOrigin==="filter"&&editing){returnFilter();return}
   if(onOrigin==="compare"){compare();return}
 }
 if(modal.dataset.kind==="filter-dialog"&&editing?.compareBack){editing=undefined;compare();return}
 close()
}
modal.addEventListener("cancel",e=>{e.preventDefault();dismissDialog()})
function resetSearch(){
 f=blankFilter();sortAscending=true
 region=0;metric=0
 close()
 if(!isSearchPage()){clearMap();page=toList();writePath()}
 paint("region")
}


function renderPlanner(){
 side.innerHTML=plannerPage(itinerary(),!!comparisonReturn,plan.home)
 if(isOuting())return
 const box=el("stopReference")
 const o=plan.origin,school=plan.school
 if(box&&o?.ref){
    const panel=box.closest("details")!
    panel.ontoggle=async()=>{
       if(!panel.open||box.childElementCount)return
       box.textContent="2022年度の資料を確認中…"
       try{
         const row=(await stopRecords()).find(r=>r[0]===o.ref&&r[2]===o.lon&&r[3]===o.lat)
         if(!row)throw Error("missing stop")
         if(!box.isConnected)return
         box.innerHTML=`<p><b>${safe(row[1])}　${safe(row[4])}</b></p><p>${row[5].map(x=>safe(x)).join("、")||"路線名の記録なし"}</p>${school?.island===areaOf(o)?busGuide(school):""}<small>${accessCredit()}</small>`
       }catch{box.textContent="当時の停留所資料を取得できませんでした。"}
    }
 }
 updateChoices()
}
function updateChoices(){
 const box=el("commuteChoices")
 if(!box)return
 const nearby=filterSchools({...blankFilter(),sort:"near"},times).filter(m=>m.time!=null).slice(0,6)
 box.innerHTML=`<div class="between section-title"><h3>徒歩で近い高校</h3><button class="text-link" data-act="destinations">全校から選ぶ</button></div>
 ${batchStatus?`<p class="hint">${batchStatus}</p>`:nearby.length?pickerRows(nearby):'<p class="hint">徒歩12km以内で道路がつながる学校が見つかりません。全校から選んで個別に検索できます。</p>'}
 <button data-act="minutes" class="light full">${icon("filter",17)}徒歩時間から絞る</button>`
}
function resetTransport(active:Planner=plan){
 parkMap=stopMap=undefined
 active.car=undefined
 active.stopRoutes=undefined
 active.busCheck=undefined
 inspection=undefined
 routing++
 gradeIndex=0;active.busy=false;active.walk=undefined;active.trips=[];active.tripIndex=0;active.error=""
 journey=undefined
}
function renderSummary(){
 refresh()
 updateCount?.()
 if(isSearchPage()&&el("school-list")){
    const scroll=listTarget().scrollTop
    listBody()
    listTarget().scrollTop=scroll
 }
 if(page==="commute")updateChoices()
 if(page==="school"&&plan.origin&&times.has(selected)){
   const b=side.querySelector("[data-act=routeSchool]")
   if(b)b.innerHTML=icon("route")+"徒歩 約"+times.get(selected)+"分・通学路を見る"+icon("right",17)
 }
 if(modal.open&&modal.dataset.kind==="compare")compare()
 draw("keep")
}
async function batchWalk(){
 const current=++batch
 times.clear();walks.clear();routes.rail.clear();schoolBusCache(true);pending.clear();batchStatus=""
 const o=plan.origin
 if(!o){renderSummary();return}
 const area=areaOf(o)
 const schools=catalog.filter(s=>s.island===area)
 batchStatus="徒歩時間を計算中…"
 renderSummary()
 const res=await request({mode:"batch",area,from:toCoord(o),targets:schools.map(s=>toCoord(schoolEndpoint(s.index))),noSteps:plan.noSteps,pace:plan.pace})
 if(batch!==current)return
 batchStatus=res.error?"道路データを取得できませんでした":""
 res.summaries?.forEach((s,i)=>{
   // A shared access point is not a zero-minute walk in the school list.
   if(!s||s.length<1)return
   walks.set(schools[i].index,{...s,adjusted:entryPins.has(schools[i].index)})
   times.set(schools[i].index,walkingTime(s.length,plan.pace))
 })
 renderSummary()
}
let onOrigin:"plan"|"list"|"compare"|"filter"|TripPin="plan"
const tripEnd=(v:string):v is TripEnd=>v==="from"||v==="to"||v==="stop"
const outingPoint=(v:TripPin)=>tripPoint(outing,v)
const pinAction=(key:TripPin)=>key==="stop"?"ここに立ち寄る":key==="via"?"駐車場の位置をここにする":key==="to"?"ここを目的地にする":"ここを出発地にする"
let editingPlace:{item:SavedPlace;existing:boolean}|undefined
function openBook(message=""){
 editingPlace=undefined
 const notice=message?`<p class="book-message" role="status">${safe(message)}</p>`:""
 show("保存した場所",notice+placeLibrary(savedPlaces(),isOuting()?outing.origin:undefined,isOuting()?outing.destination:undefined),"place-library-dialog")
}
function editPlace(point?:Point){
 if(!canBookmark(point)){openBook();return}
 const stored=findSaved(savedPlaces(),placeKey(point))
 const item=stored??{point,alias:""}
 editingPlace={item,existing:!!stored}
 show(stored?"保存した場所を編集":"場所を保存",bookmarkEditor(item,!!stored),"place-editor")
 el("bookAlias").addEventListener("keydown",event=>{
   if(event.key==="Enter"&&!event.isComposing){
     event.preventDefault()
     modal.querySelector<HTMLButtonElement>("[data-act=saveBookmark]")?.click()
   }
 })
}
function updateBook(remove=false){
 if(!editingPlace)return
 const {item,existing}=editingPlace,key=placeKey(item.point)
 const book=savedPlaces(),current=findSaved(book,key)
 if(existing!==!!current||current&&current.alias!==item.alias){
   openBook("保存内容が変わりました。もう一度お選びください。");return
 }
 const next=remove?book.filter(p=>placeKey(p.point)!==key):putPlace(book,item.point,val("bookAlias"))
 const fail=(message:string)=>{
   const box=el("bookError")
   box.textContent=message
   box.scrollIntoView({block:"nearest"})
 }
 if(!next){fail(`保存できるのは${placeLimit}件までです。不要な場所を削除してください。`);return}
 if(!store(keys.places,next.length?next:null)){
   fail((remove?"削除":"保存")+"できませんでした。ブラウザの保存設定をご確認ください。");return
 }
 if(page==="saved")listBody()
 openBook(remove?"この場所を削除しました":"このブラウザに保存しました")
}
function choosePoint(end:TripEnd,category=""){
 if(end==="stop"&&(!isOuting()||!canStop(outing)))return
 onOrigin=end
 const current=outingPoint(end),other=outingPoint(end==="from"?"to":"from")
 show(end==="from"?"出発地を選ぶ":end==="stop"?"立ち寄り先を選ぶ":"目的地を選ぶ",placeDialog(current,plan.home,discovery()),"places-dialog")
 const input=el("placeQuery") as HTMLInputElement
 attachPlaces(input,savedPlaces())
 input.value=category
 input.addEventListener("input",()=>{const body=input.closest(".dialog-body");if(body)body.scrollTop=0})
 // Search "near my departure/destination" against the full itinerary.
 // Compare only the adjacent section and never label it as the total trip.
 const section=compareSection(outing,end)
 const compareRoads=section&&placeTimes(input,el("places"),el("nearTools"),
   section.anchor,section.reverse,{...outing,motor:section.motor},section.section)
 searchAt(input,other??current,true,(ps,note,hints)=>{
   if(!modal.open||!input.isConnected)return
   placeResults=ps
   const q=input.value.trim()
   el("categories").hidden=!!q
   el("placeCount").textContent=note||(q?"候補 "+(ps.length>=24?"上位":"")+ps.length+"件":end==="stop"?"出発地の近く":other?"もう一方の地点の近く":current?"指定地点の近く":"地図の中心付近")
   el("places").innerHTML=placeNames(ps,hints)||'<div class="blank"><p>町名や短い施設名でお試しください。</p><button class="light" data-act="pick">地図で指定する</button></div>'
   compareRoads?.(ps)
 },{ends:[outing.origin,outing.destination],changing:end==="from"?0:1,status:el("placeCount")})
 if(category)input.blur()
}
function originDialog(context:typeof onOrigin="plan"){
 if(tripEnd(context)){choosePoint(context);return}
 onOrigin=context
 if(context!=="filter"||!modal.open||modal.dataset.kind!=="filter-dialog")editing=undefined
 show(plan.reverse&&context==="plan"?"学校からの目的地を選ぶ":"通学の出発地を選ぶ",placeDialog(plan.origin,plan.home),"places-dialog")
 const input=el("placeQuery") as HTMLInputElement
 attachPlaces(input,savedPlaces())
 const destination=plan.school&&context==="plan"?plan.school:catalog[selected]
 searchAt(input,plan.origin??(destination?schoolPoint(destination.index):undefined),false,(ps,note,hints)=>{
   placeResults=ps
   el("placeCount").textContent=note||(input.value?"検索結果"+(ps.length>=24?"（上位24件）":" "+ps.length+"件"):(plan.origin?"設定地点の周辺":destination?destination.name+"の周辺":"地図の中心付近"))
   el("places").innerHTML=placeNames(ps,hints)||'<div class="blank"><p>町名や短い施設名でお試しください。</p><button class="light" data-act="pick">地図で指定する</button></div>'
 })
}
let beforePick:{page:Page;selected:number;target?:Point;journey?:DisplayRoute;schoolCard?:School;pointCard?:Point;mapOnly:boolean;region:number;campus:boolean;reach?:ReachDisplay;inspection?:SectionChoice}|undefined
let mapPick:{end:RouteEnd;pins?:LegPins;at?:Point;done:(p?:Point,n?:RouteEnd)=>void;leave:()=>void;review?:RouteCheck}|undefined
let driveLoading=false
async function drive(fromResult=false,leg?:"car"|"walk"){
 const parking=leg?parkMap:undefined,revision=routing
 if(driveLoading||document.getElementById("driveDialog")||picking)return
 const direct=app.classList.contains("direct-drive")
 const bar=document.querySelector<HTMLButtonElement>(".ride-open")!
 driveLoading=true
 bar.setAttribute("aria-busy","true")
 try{
   const {launch}=await import("./drive/launcher.ts")
   if(direct&&!app.classList.contains("direct-drive"))return
   if(fromResult&&(revision!==routing||page!=="commute"||modal.open||picking))return
   if(leg&&(!parking||parking!==parkMap||!isOuting()))return
   const current=page==="commute"?routePoints():undefined
   const school=selected>=0?schoolEndpoint(selected):undefined
   const to=current?.to??pointCard??(isOuting()?outing.destination:school)
   const from=current?.from??(isOuting()?outing.origin:to?plan.origin:undefined)
   const trip=itinerary()
   const mode=leg??(fromResult&&!trip.motor&&trip.mode==="walk"?"walk":"car")
   const pin:Launch["pin"]=(end,at,done,review)=>{
     if(mapFailed){done();toast("地図が使えません。検索や現在地からお選びください。");return}
     app.classList.remove("direct-drive")
     mapPick={end,at,done,leave,review}
     pick()
   }
   const leave=launch({from,to,home:plan.home,mode,onDismiss:showMapAfterDrive,walk:current?trip.walk:undefined,car:current?trip.car:undefined,
     parking,carKph:trip.kph,noSteps:trip.noSteps,pace:trip.pace,pin:mapFailed?undefined:pin})
 }catch(e){
   console.warn(e)
   showMapAfterDrive()
   toast("ドライブの準備ができません。通信状態を確認してください。")
 }finally{driveLoading=false;bar.removeAttribute("aria-busy")}
}
function checkTripEnds(button:HTMLElement){
 const {motor,car,walk}=outing
 const {from:origin,to:destination}=outingLeg(outing)??{}
 const route=motor?car:walk
 if(mapFailed){toast("地図を表示できないため、施設や住所から選んでください");return}
 if(!isOuting()||!origin||!destination||!route||picking)return
 // Unlike the 3D trial, explicitly confirming a pin here changes the
 // place-to-place route. Never write a school endpoint or a saved place.
 const review=routeCheck(origin,destination,route,motor?"car":"walk",true)
 const pins=legPins(outing)
 mapPick={end:0,review,pins,leave:()=>{},done:(p,end)=>{
    if(p&&end!==undefined){
      setTripPoint(outing,pins[end],p)
      startOuting(outing.via,outing.stop)
    }else button.focus({preventScroll:true})
 }}
 pick()
}
function finishMapPick(p?:Point){
 const choice=mapPick
 choice?.review?.panel.remove()
 mapPick=undefined
 endPick()
 draw(journey?.section?"section":journey?"journey":reach?"reach":campus?"campus":selected>=0?"school":target?"target":"region")
 choice?.done(p,choice.end)
}
function reviewAt(part:RoutePart){
 const review=mapPick?.review
 if(!review || !picking)return
 review.editing=false
 picked=target=undefined
 if(!review.panel.isConnected)el("world").append(review.panel)
 review.show(part)
 cards()
 draw("journey")
 review.panel.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus({preventScroll:true})
}
function adjustReviewPin(){
 const review=mapPick?.review
 const part=review?.display.preview
 if(!picking||!mapPick||!review||review.editing||(part!==0&&part!==1))return
 review.editing=true
 review.panel.hidden=true
 mapPick.end=part
 target=mapPick.at=part?review.display.to:review.display.from
 region=Math.max(0,areaOf(target))
 picked=undefined
 const help=el("pickBox").querySelector("p")!
 help.textContent="入口近くの道路にピンを合わせてください"
 if(sameAccess(review.display.legs[0]))help.textContent="別の入口に近い道路にピンを合わせてください"
 else if(routePair(review.display,part).gap>=5){
   help.innerHTML=`<button class="match-road" data-act="matchRoad">${icon("focus",16)}道路上の計算地点にピンを移す</button>`
 }
 el("pickDone").textContent=pinAction(mapPick.pins?.[part]??(part?"to":"from"))
 el("pickName").textContent="位置を確認中…"
 ;(el("pickDone") as HTMLButtonElement).disabled=true
 cards()
 draw("pick")
 el("pickBox").querySelector("button")!.focus({preventScroll:true})
}
function pick(entry?:School,end?:TripPin,sectionPoint?:Point){
 if(mapFailed){toast("地図を表示できないため、施設や住所から選んでください");return}
 if(end)onOrigin=end
 else if(!modal.open&&!mapPick)onOrigin=page==="commute"?"plan":"list"
 const userPoint=!mapPick&&!entry&&(tripEnd(onOrigin)||onOrigin==="via")?onOrigin:undefined
 const anchor=sectionPoint??(userPoint&&(outingPoint(userPoint)??outingPoint(userPoint==="from"?"to":"from")))
 close()
 beforePick={page,selected,target,journey,schoolCard,pointCard,mapOnly,region,campus,reach,inspection}
 clearMap()
 picking=true;placingEntry=!!entry;entrySchool=entry
 if(mapPick?.review){
   region=Math.max(0,areaOf(mapPick.review.display.from))
   reviewAt("all")
   return
 }
 el("pickBox").querySelector("p")!.textContent=entry?entry.name+"の入口近くの道路に合わせてください":"地図を動かしてピンを合わせてください"
 el("pickDone").textContent=mapPick?pinAction(mapPick.end?"to":"from"):placingEntry?"学校側をここにする":pinAction(userPoint??(plan.reverse&&page==="commute"?"to":"from"))
 el("pickName").textContent="位置を確認中…"
 ;(el("pickDone") as HTMLButtonElement).disabled=true
 if(mapPick?.at){target=mapPick.at;region=Math.max(0,areaOf(target))}
 else if(anchor){target=anchor;region=Math.max(0,areaOf(anchor))}
 else if(entry){target=schoolEndpoint(entry.index);region=entry.region}
 else if(userPoint){target=beforePick.target}
 else if(plan.origin){target=plan.origin;region=areaOf(plan.origin)}
 else if(beforePick.target){target=beforePick.target;region=areaOf(beforePick.target)}
 else if(plan.school||beforePick.selected>=0){
    const s=plan.school??catalog[beforePick.selected]
    target=schoolEndpoint(s.index)
    region=s.region
 }
 picked=undefined;cards();draw("pick")
}
function endPick(){
 if(!picking)return
 picking=false
 if(beforePick){({page,selected,target,journey,schoolCard,pointCard,mapOnly,region,campus,reach,inspection}=beforePick)}
 beforePick=undefined
 if(tableView())listBody()
 cards()
}
function cancelPick(){
 if(mapPick?.review?.editing){reviewAt(mapPick.end);return}
 if(mapPick){finishMapPick();return}
 const origin=!placingEntry&&onOrigin
 endPick()
 draw(journey?"journey":reach?"reach":campus?"campus":selected>=0?"school":"region")
 if(origin==="filter")returnFilter()
 else if(origin==="compare")compare()
}
function setEntry(p?:Point){
 const s=picking?entrySchool:reach?catalog[selected]:plan.school
 if(!s)return
 if(page!=="commute")plan.reverse=false
 if(p&&separation(p,s)>800){
    toast("学校の代表点から800m以内の入口や道路を選んでください。")
    return
 }
 endPick()
 if(p)entryPins.set(s.index,{...p,school:s.index,kind:"学校側の指定点",name:s.name+"（指定点）"})
 else entryPins.delete(s.index)
 if(reach){
   void openReach();renderDetails(true)
   if(plan.origin)void batchWalk()
   return
 }
 startPlan(s)
 if(plan.origin)void batchWalk()
 toast(p?"学校側の地点を変更しました。このタブの通学比較にも反映します。":"学校の代表点に戻しました。")
}
function setOrigin(p:Point,stop=false){
 if(areaOf(p)<0){toast("対象地域の地点を選んでください。沖縄本島・久米島・宮古・八重山周辺に対応しています。");return}
 if(picking&&mapPick){finishMapPick(p);return}
 close()
 endPick()
 locating++
 if(tripEnd(onOrigin)||onOrigin==="via"){
   if(!isOuting())outing.via=outing.stop=undefined
   setTripPoint(outing,onOrigin,p)
   startOuting(outing.via,outing.stop)
   return
 }
 resetTransport()
 plan.previousOrigin=stop&&plan.origin&&(plan.origin.name!==p.name||plan.origin.lat!==p.lat||plan.origin.lon!==p.lon)?plan.previousOrigin??plan.origin:undefined
 plan.origin=p
 if(onOrigin==="plan"){
   startPlan(plan.school)
 }else{
   target=p
   if(onOrigin==="list"||onOrigin==="filter"&&!editing?.zone){
     clearMap();target=p;region=areaOf(p)
     f.sort="near";sortAscending=true;metric=5
     if(page!=="saved")page=toList()
     writePath()
     paint("target")
   }
   if(page==="commute"){renderPlanner();void compute()}
   if(onOrigin==="compare"){panel="travel";compare()}
   if(onOrigin==="filter")returnFilter()
 }
 void batchWalk()
}
function clearOrigin(){
 const fromDialog=modal.open&&modal.dataset.kind==="places-dialog"
 locating++
 plan.origin=undefined;plan.previousOrigin=undefined
 plan.busDay=undefined
 plan.clock=createClock()
 resetTransport()
 f.minutes="";if(f.sort==="near")f.sort="kana"
 if(metric===5)metric=0
 target=pointCard=undefined;mapOnly=false;close()
 disposeWorker()
 void batchWalk()
 paint(selected>=0?"school":"region")
 if(fromDialog&&onOrigin==="filter")returnFilter()
 if(fromDialog&&onOrigin==="compare")compare()
}
function geolocate(map=false){
 if(!navigator.geolocation){toast("位置情報を取得できません。地図で指定してください。");return}
 const id=++locating
 toast("現在地を確認しています…")
 navigator.geolocation.getCurrentPosition(({coords})=>{
    if(locating!==id)return
    const p={lat:coords.latitude,lon:coords.longitude,name:"現在地",kind:"現在地"}
    if(areaOf(p)<0){toast("現在地が地図の範囲外です。沖縄県内の施設や住所を選んでください。");return}
    el("notice").hidden=true
    if(map){
      if(picking){target=p;draw("pick");return}
      placeCard(p)
    }else setOrigin(p)
 },err=>{if(locating===id)toast(err.code===1?"位置情報が許可されていません。施設や地図から場所を選べます。":"現在地を取得できませんでした。地図で指定してください。")},{timeout:12000,maximumAge:30000,enableHighAccuracy:true})
}
function destinations(){
 show("通学先の高校を選ぶ",`<label class="search chooser">${icon("search")}<input id="chooseSchool" type="search" placeholder="高校名・学科・市町村" aria-label="通学先を検索"></label><div id="destinationRows"></div>`,"destination")
 const input=el("chooseSchool") as HTMLInputElement
 function update(){
   const rows=filterSchools({...blankFilter(),query:input.value,sort:plan.origin&&!input.value?"near":"kana"},times)
   el("destinationRows").innerHTML=pickerRows(rows)||'<p class="hint">高校が見つかりませんでした。</p>'
 }
 input.oninput=update;update();input.focus()
}
function showStopMap(){
 if(!isOuting()||picking)return
 if(mapFailed){toast("地図を表示できません。区間ごとの道順をご確認ください。");return}
 const full=wholeRoute(outing)
 if(!full){toast("２区間の経路をご確認ください。");return}
 clearSpan()
 pointCard=target=undefined
 stopMap=full
 mapOnly=small.matches
 cards();draw("journey")
 el("mapCard").querySelector<HTMLElement>("[data-act=stopBack]")?.focus({preventScroll:true})
}
function endStopMap(){
 if(!stopMap)return
 stopMap=undefined
 mapOnly=false
 cards();draw("journey")
 side.querySelector<HTMLElement>("[data-act=stopMap]")?.focus({preventScroll:true})
}
async function showParkMap(button:HTMLButtonElement){
 if(mapFailed){toast("地図を表示できません。区間ごとの道順をご確認ください。");return}
 if(!isOuting()||!outing.via||picking||button.disabled)return
 if(!journey){toast(outing.busy?"経路を計算中です。":"この区間の位置を調整してから、もう一度お試しください。");return}
 const active=journey
 button.disabled=true
 button.setAttribute("aria-busy","true")
 const overlay=await linkedRoute(outing)
 button.disabled=false
 button.removeAttribute("aria-busy")
 if(!button.isConnected||journey!==active||picking||mapFailed||!isOuting()||modal.open)return
 if(!overlay){toast("両方の経路を確認できませんでした。区間ごとに確認してください。");return}
 clearSpan()
 parkMap=overlay
 mapOnly=small.matches
 cards();draw("journey")
 el("mapCard").querySelector<HTMLElement>("[data-act=parkFrame]")?.focus({preventScroll:true})
}
function endParkMap(){
 parkMap=undefined
 mapOnly=false
 cards();draw("journey")
 document.querySelector<HTMLElement>(".park-combine")?.focus({preventScroll:true})
}
function parkingChoice(){
 if(!isOuting()||!outing.origin||!outing.destination)return
 const {origin:from,destination:to,kph,pace,noSteps,parkingBack}=outing
 show(parkingBack?"駐車場までの徒歩も比較":"駐車場からの徒歩も比較",'<div id="parkingResults"></div>',"parking-dialog")
 void showParking(el("parkingResults"),{from,to,speed:kph??30,pace,noSteps,back:parkingBack},(via)=>{
    if(!isOuting()||outing.origin!==from||outing.destination!==to)return
    outing.motor=!parkingBack
    outing.mode="walk"
    startOuting(via)
 })
}
async function meetingDialog(fragment?:string){
 if(!isOuting())return
 const present=(title:string,body:string)=>{
   show(title,body,"meeting-dialog")
   return modal.querySelector<HTMLElement>(".dialog-body")!
 }
 const loading=present("待ち合わせ",'<p role="status">待ち合わせ場所を確認中…</p>')
 const ui=await import("./meeting-view.ts").catch(()=>undefined)
 if(!loading.isConnected||!modal.open||!isOuting())return
 if(!ui){
   const body=present("待ち合わせ",'<p>読み込めませんでした。通信環境をご確認ください。</p><button type="button" class="light full">再試行</button>')
   body.querySelector("button")!.onclick=()=>void meetingDialog(fragment)
   return
 }
 if(fragment){
   ui.receiveMeeting(present,fragment,({to,route},ownOrigin)=>{
     // Never fill a shared search with the recipient's last position.
     outing.origin=ownOrigin?undefined:route?.from
     outing.destination=to
     outing.clock=createClock()
     outing.busDay=undefined
     if(route){
       outing.motor=route.mode==="car"
       outing.mode=route.mode==="car"?"walk":route.mode
     }
     startOuting()
     if(ownOrigin)choosePoint("from")
     else side.querySelector<HTMLElement>(route?".places-modes [aria-pressed=true]":".every-end.to button")?.focus({preventScroll:true})
   })
 }else ui.offerMeeting(present,ui.meetingOffer(outing),outing.stop?"stop":!!outing.via,to=>{
   onOrigin="to";setOrigin(to)
 })
}
function schoolBusCache(reset=false){
 if(reset||!schoolBuses.matches(plan.busDay)){
   schoolBuses=new SchoolBuses(plan.busDay)
   routes.bus=schoolBuses.routes
   pending.delete("bus")
 }
 return schoolBuses
}
function changeBusDay(day=todayJST(),comparison=false){
 const field=el(comparison?"compareBusDay":"busDay") as HTMLInputElement|null
 const active=comparison?plan:itinerary()
 const current=page==="commute"&&itinerary()===active&&active.mode==="bus"&&!active.motor
 if(!field||(!comparison&&!current))return
 const today=todayJST()
 field.min=today
 if(!day||day<today){
   field.value=active.busDay??today
   toast("今日以降の乗車日を選んでください。")
   return
 }
 field.value=day
 const selected=day===today?undefined:day
 const changed=active.busDay!==selected
 if(changed)resetBusTimes(active.clock)
 active.busDay=selected
 if(active===plan)schoolBusCache()
 if(current&&changed){
   const visible=el("busDay") as HTMLInputElement|null
   if(visible)visible.value=day
   void compute()
 }
 if(comparison)void checkTransit("bus")
}
// A suspended or restored tab may skip the midnight timer.
let busRollover=0,lastBusDate=todayJST()
function refreshBusDay(){
 window.clearTimeout(busRollover)
 const today=todayJST()
 if(lastBusDate!==today){
   lastBusDate=today
   const active=itinerary()
   const update=!active.busDay||active.busDay<=today
   const compared=schoolBuses.routes.size>0||pending.has("bus")
   for(const p of [plan,outing]){
     if(!p.busDay||p.busDay<today)resetBusTimes(p.clock)
     if(p.busDay&&p.busDay<=today)p.busDay=undefined
   }
   schoolBusCache()
   const field=el("busDay") as HTMLInputElement|null
   if(field){
     field.min=today
     field.value=active.busDay??today
     if(update)void compute()
   }
   if(modal.open&&modal.dataset.kind==="compare"&&panel==="travel"){
     if(compared)void checkTransit("bus")
     else compare()
   }
 }
 busRollover=window.setTimeout(refreshBusDay,Date.parse(today+"T00:00:00+09:00")+86400200-Date.now())
}
window.addEventListener("pageshow",refreshBusDay)
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshBusDay()})
function startOuting(via?:Point,stop?:Point){
 outing.via=via
 outing.stop=canStop(outing)?stop:undefined
 if(!outing.stop)outing.stopIndex=undefined
 if(!via)outing.parkingBack=undefined
 close()
 if(page!=="commute"){
   priorPage=page
   if(page==="school"&&selected>=0)plan.school=catalog[selected]
   if(isSearchPage())prevScroll=listTarget()?.scrollTop??0
 }
 everyday=true
 if(outing.busDay&&outing.busDay<=todayJST())outing.busDay=undefined
 comparisonReturn=undefined
 clearMap();resetTransport(outing)
 page="commute"
 writePath()
 target=outing.destination??outing.origin
 if(target)region=Math.max(0,areaOf(target))
 paint(target&&!routePoints()?"target":"keep")
 refreshBusDay()
 void compute()
}
function startPlan(s?:School){
 close()
 everyday=false
 if(plan.busDay&&plan.busDay<=todayJST())plan.busDay=undefined
 if(page!=="commute"){
   priorPage=page
   if(page==="school")plan.reverse=false
   if(isSearchPage())prevScroll=listTarget()?.scrollTop??0
 }
 clearMap();resetTransport()
 plan.school=s;plan.adjusted=!!s&&entryPins.has(s.index);page="commute";writePath()
 if(s){selected=s.index;region=s.region}
 else if(plan.origin){target=plan.origin;region=areaOf(plan.origin)}
 paint(s?"school":target?"target":"region")
 refreshBusDay()
 void compute()
}
function routePoints(){
 if(isOuting())return outingLeg(outing)
 if(!plan.origin||!plan.school)return
 const s=schoolEndpoint(plan.school.index)
 const [from,to]=plan.reverse?[s,plan.origin]:[plan.origin,s]
 return {from,to}
}
function applyRoute(){
 const plan=itinerary()
 inspection=undefined
 journey=undefined;target=undefined;pointCard=undefined
 const pts=routePoints()
 if(!pts)return
 if(plan.motor&&plan.car&&!sameAccess(plan.car))journey={...pts,legs:[plan.car]}
 else if(!plan.motor&&plan.mode==="walk"&&plan.walk&&!sameAccess(plan.walk)){
   const {colorsForMap,pathForMap}=profile(plan.walk)
   journey={...pts,legs:[{...plan.walk,path:pathForMap}],colors:colorsForMap}
 }else if(plan.trips[plan.tripIndex])journey={...pts,legs:plan.trips[plan.tripIndex].legs}
 if(!journey&&plan.daily)target=pts.to
 if(picking&&beforePick){
   beforePick.journey=journey
   beforePick.target=target
   journey=undefined
   target=undefined
   return
 }
 cards();draw(journey?"journey":target?"target":"school")
}
async function compute(){
 const plan=itinerary()
 const pts=routePoints()
 if(!pts||page!=="commute")return
 const {from,to}=pts,area=areaOf(from)
 const previousBus=plan.mode==="bus"&&plan.busCheck&&journey&&!picking
 resetTransport(plan)
 // A new service date can have no matching route. Never keep yesterday's
 // full-screen path or boarding card while the next request is pending.
 if(previousBus){mapOnly=false;cards();draw()}
 const current=routing
 const out=el("travelResult")
 const issue=plan.daily?routeProblem(from,to):""
 if(plan.daily&&plan.stop){
   plan.busy=true;out.innerHTML=travelResult(plan)
   const both=await stopRoutes(plan)
   if(current!==routing||page!=="commute"||plan!==itinerary())return
   plan.busy=false
   plan.stopRoutes=both
   selectStopLeg(plan,plan.stopIndex??0)
 }else if(issue)plan.error=issue
 else if(area!==areaOf(to)){
   plan.error="異なる地域を結ぶ経路は対象外です。学校と同じ島の出発地を選んでください。"
 }else{
   plan.busy=true;out.innerHTML=travelResult(plan)
   const busDay=plan.mode==="bus"&&!plan.motor?
     (plan.daily?(plan.busDay??todayJST()):schoolBusCache().day):undefined
   const result=await request({from:toCoord(from),to:toCoord(to),mode:plan.motor?"car":plan.mode,area,pace:plan.pace,noSteps:plan.noSteps,busDay})
   if(current!==routing||page!=="commute"||plan!==itinerary())return
   plan.busy=false;plan.error=result.error?"経路データを取得できませんでした。通信環境をご確認ください。":""
   if(plan.motor)plan.car=result.route??undefined
   else plan.walk=result.route??undefined
   plan.trips=result.trips??[]
   plan.busCheck=result.busCheck
   // Do not silently substitute a map record for an unset/expired day.
   if(plan.daily&&plan.busCheck&&plan.trips.length&&!plan.trips[0].service&&
      (plan.busDay||plan.busCheck.yearEnd||!["current","unavailable"].includes(plan.busCheck.state)))plan.tripIndex=-1
   if(!result.error&&!plan.daily&&plan.mode==="bus"){
     plan.tripIndex=schoolBusIndex(plan.busDay,plan.trips,plan.busCheck)
     if(!plan.reverse)schoolBusCache().save(selected,plan.trips,plan.busCheck)
   }
   if(!result.error&&!plan.daily&&plan.mode==="rail"&&!plan.reverse)routes.rail.set(selected,plan.trips[0]??null)
 }
 if(el("travelResult"))el("travelResult").innerHTML=travelResult(plan)
 applyRoute()
 // When the two fields and the transport options fill the small screen,
 // reveal the estimate inside the planner. Do not scroll the body, disturb
 // a person already scrolling or move focus away from an active control.
 if(plan.daily&&!picking&&!mapOnly&&!modal.open){
   const result=el("travelResult"), pane=result?.closest<HTMLElement>(".outings")
   if(!pane||pane.scrollTop>1||!pane.clientHeight||document.querySelector("dialog[open]"))return
   const shown=pane.getBoundingClientRect()
   const first=result.querySelector(".stop-summary,.walk-top")??result.firstElementChild
   if(!first)return
   const bounds=first.getBoundingClientRect()
   const compare=result.querySelector(".park-trigger")?.getBoundingClientRect()
   if((compare??bounds).bottom<=shown.bottom-4)return
   const notice=result.querySelector(plan.stop?".walk-top":".ride-gaps")?.getBoundingClientRect()
   const edge=Math.min((notice??compare??bounds).bottom+10, bounds.top+pane.clientHeight-8)
   pane.scrollTop=Math.max(0,edge-shown.bottom)
 }
}
function clearSpan(){
 if(journey)journey.section=undefined
 inspection=undefined
}
function closeSpan(){
 const steps=inspection?.tab==="steps"
 const plan=itinerary()
 const i=inspection&&plan.mode!=="walk"&&inspection.review.leg===plan.trips[plan.tripIndex]?.legs[2]?2:0
 clearSpan()
 mapOnly=false
 cards();draw("journey")
 side.querySelector<HTMLElement>(steps?"[data-act=routeSteps]":`[data-act=review][data-id="${i}"]`)?.focus({preventScroll:true})
}
function streetLegend(){
 const canvas=el("world").querySelector("canvas")
 if(!canvas)return
 const {streetState,lots,tagHeight,tagLevels,gsi}=canvas.dataset
 const live=streetState==="ready"
 show("道路と建物の凡例",streetKey(live?{total:Number(lots),height:Number(tagHeight),levels:Number(tagLevels),gsi:Number(gsi)||0}:undefined,!live))
}
function showSteps(){
 const plan=itinerary()
 const leg=plan.motor?plan.car:plan.mode==="walk"?plan.walk:undefined
 if(!journey||!leg)return
 const steps=routeSteps(leg)
 if(!steps.length){toast("道順を分けられる区間がありません");return}
 if(journey.section)closeSpan()
 const choice:StepChoice={tab:"steps",at:0,motor:!!plan.motor,
   review:{leg,steps},from:journey.from.name,to:journey.to.name}
 inspection=choice
 showReview()
 // Keep the geometry available even with an interrupted dictionary fetch.
 void nameSteps(choice).then(()=>{
   if(inspection?.tab!=="steps"||inspection.review!==choice.review)return
   if(modal.open && modal.dataset.kind==="step-review")labelStepRows(modal,choice)
   if(journey?.section){
     const text=el("mapCard").querySelector<HTMLElement>(".step-card small")
     const step=choice.review.steps[inspection.at]
     if(text&&(step.road||step.area))text.textContent=step.road||step.area
   }
 })
}
function showReview(back=false){
 if(!inspection)return
 const {tab,at}=inspection
 if(inspection.tab==="steps")show("道順の下見",stepList(inspection,mapFailed),"step-review")
 else show(isOuting()?"歩く道の下見":"通学路の下見",reviewList(inspection,mapFailed,isOuting()),"road-review")
 if(back){
   const row=modal.querySelector<HTMLElement>(`[data-act=reviewSpan][data-id="${at}"]`)
   row?.scrollIntoView({block:"nearest"})
   row?.focus({preventScroll:true})
 }else if(tab!=="steps"){
   const button=modal.querySelector<HTMLElement>(`[data-act=reviewTab][data-key="${tab}"]`)
   button?.focus({preventScroll:true})
 }
}
async function examineRoad(i:number){
 const plan=itinerary()
 if(!journey||(!plan.school&&!plan.daily))return
 const target=journey
 const r=plan.mode==="walk"?plan.walk:plan.trips[plan.tripIndex]?.legs[i]
 if(!r?.refs?.length||r.length<1)return
 const title=plan.mode==="walk"?(plan.daily?"目的地まで歩く道":"学校から歩く道"):i===2?"降りてから歩く道":"乗るまでに歩く道"
 const context=plan.mode==="walk"&&!plan.daily&&!plan.reverse?"学校まで歩く道":title
 let review=reviews.get(r)
 if(!review){
   show(isOuting()?"歩く道の下見":"通学路の下見",'<div class="busy" role="status">道路の記録を確認しています…</div>',"road-loading")
   const box=modal.querySelector(".busy")!
   const result=await request({mode:"guide",refs:r.refs,area:areaOf(journey.from),pace:plan.pace,noSteps:plan.noSteps,from:r.path[0]})
   if(!modal.open||!box.isConnected||journey!==target)return
   if(!result.guide){
     show(isOuting()?"歩く道の下見":"通学路の下見",`<p>道路の記録を読み込めませんでした。徒歩経路や高低差はそのまま確認できます。</p><button class="primary full" data-act="review" data-id="${i}">再試行</button>`)
     return
   }
   review=inspectRoad(r,result.guide)
   reviews.set(r,review)
 }
 if(journey.section)closeSpan()
 inspection={review,title:context,tab:review.groups.checks.length?"checks":review.groups.names.length?"names":"paths",at:0}
 showReview()
}
function highlightSpan(i:number){
 if(!inspection||!journey||mapFailed)return
 const focused=document.activeElement as HTMLElement|null
 const prev=focused?.dataset.act==="stepSpan"?Number(focused.dataset.id):0
 const choice={...inspection,at:i}
 const section=choice.tab==="steps"?stepSlice(choice):roadSlice(choice)
 if(!section)return
 inspection=choice
 close()
 journey.focus=undefined
 journey.section=section
 mapOnly=small.matches
 cards();draw("section")
 const card=el("mapCard")
 const control=prev&&card.querySelector<HTMLElement>(`[data-act=stepSpan][data-id="${prev}"]:enabled`)
 ;(control||card.querySelector<HTMLElement>("[data-act=reviewBack]"))?.focus({preventScroll:true})
}
function routeMap(){
 if(!journey)return
 clearSpan()
 if(mapFailed){toast("地図が表示できません。経路の詳細をご利用ください。");return}
 mapOnly=small.matches
 cards();draw("journey")
}
function syncProfile(i:number){
 const plan=itinerary()
 if(!plan.walk)return
 const {samples}=profile(plan.walk)
 if(!samples[i])return
 gradeIndex=i
 const desc=gradeReadout(plan.walk,i)
 for(const id of ["gradeSlider","mapGrade"]){
   const input=el(id) as HTMLInputElement|null
   if(!input)continue
   input.value=String(i)
   input.setAttribute("aria-valuetext",desc)
   input.parentElement?.querySelector(".slider-line")?.setAttribute("transform","translate("+(312*i/(samples.length-1))+" 0)")
   el(id==="mapGrade"?"mapGradeText":"gradeText").textContent=desc
 }
}
function slider(i:number){
 const plan=itinerary()
 if(!journey||!plan.walk)return
 const p=profile(plan.walk).samples[i]
 if(!p)return
 if(journey.section){clearSpan();cards();draw("journey")}
 syncProfile(i)
 journey.focus=p
 world?.highlight()
}
function spot(type:string,index:number){
 const plan=itinerary()
 if(!journey||!plan.walk)return
 clearSpan()
 if(mapFailed){toast("地図を表示できません。経路の詳細をご利用ください。");return}
 const {features,samples,steep}=profile(plan.walk)
 const feature=type==="feature"?features[index]:undefined
 if(feature){
    syncProfile(Math.round(feature.distance/(plan.walk.length||1)*(samples.length-1)))
    journey.focus=plan.walk.path[feature.index]
 }else{
    syncProfile(type==="steep"&&steep?steep.at:gradeIndex)
    journey.focus=samples[gradeIndex]
 }
 mapOnly=small.matches
 cards();draw("focus")
 if(feature)toast(({stairs:"階段",signal:"信号",cross:"横断箇所",bridge:"橋・トンネル"})[feature.type]+"の記録　出発から約"+Math.round(feature.distance)+"m")
}
function updateComparisons(){
 if(!shared)persist(keys.compare,compared)
 controls()
 if(isSearchPage()){
   const top=listTarget()?.scrollTop??0;listBody();if(listTarget())listTarget().scrollTop=top
 }else if(page==="school")renderDetails(true)
}
function compareCode(){
 return renderSVG(shareUrl(ids()),{ecc:"M",border:4})
}
function comparisonTravel(paper=false):TravelTable{
 const {origin,pace,noSteps,clock}=plan
 return {walks,routes,buses:schoolBusCache(),pending,pace,noSteps,status:batchStatus,area:origin?areaOf(origin):undefined,
         origin:paper?undefined:origin?.name,goal:paper?undefined:clock.there}
}
function tableScroll(){
 const t=modal.querySelector(".table-wrap")
 return {x:t?.scrollLeft??0,y:t?.scrollTop??0,outer:modal.querySelector(".dialog-body")?.scrollTop??0}
}
function returnToComparison(){
 if(!comparisonReturn)return
 const {guest,scroll}=comparisonReturn
 shared=guest
 if(guest?.length)history.replaceState(history.state,"",shareUrl(guest))
 comparisonReturn=undefined
 if(page==="commute")renderPlanner()
 panel="travel"
 compare(scroll)
}
function compare(pos?:Scroll){
 const same=modal.open&&modal.dataset.kind==="compare"
 const scroll=pos??(same?tableScroll():undefined)
 const active=same?(document.activeElement as HTMLElement)?.dataset?.act:undefined
 const focusedDay=same&&document.activeElement?.id==="compareBusDay"
 if(!plan.origin)panel="study"
 show(shared?"共有された学科比較":"高校・学科を比較",(shared?'<p class="shared">共有された比較表です。<button class="text-link" data-act="takeShared">自分の比較に取り込む</button></p>':"")+comparePage(ids(),f,comparisonTravel(),panel),"compare")
 const table=modal.querySelector(".table-wrap")
 if(scroll&&table){
   table.scrollLeft=scroll.x
   table.scrollTop=scroll.y
   modal.querySelector(".dialog-body")!.scrollTop=scroll.outer
   if(focusedDay)el("compareBusDay")?.focus({preventScroll:true})
   if(active&&["studyTab","travelTab","compareRail","compareBus","compareToday"].includes(active)){
      const button=modal.querySelector<HTMLButtonElement>(`button[data-act="${active}"]:not(:disabled)`)
      ;(button??(table as HTMLElement)).focus({preventScroll:true})
   }
 }
 const box=modal.querySelector<HTMLDetailsElement>(".code-share")
 if(box)box.ontoggle=()=>{
    if(box.open){
      el("notice").hidden=true
      box.querySelector(".code-box")!.innerHTML=compareCode()
      box.scrollIntoView({block:"nearest"})
    }
 }
}
function choose(s?:School){
 const order=filterSchools(blankFilter()).map(m=>m.school).sort((a,b)=>Number(saved.has(b.short))-Number(saved.has(a.short)))
 show(s?s.name+"の学科を選択":"比較する学科を選択",chooser(ids(),s?[s]:order),"choose-dialog")
 const input=el("compareFind") as HTMLInputElement
 if(s)input.parentElement!.hidden=true
 input.oninput=()=>{
  const matches=filterSchools({...blankFilter(),query:input.value})
  all(".choice",modal).forEach(row=>{
    const m=matches.find(m=>m.school.index===Number(row.dataset.index))
    row.hidden=!m
    all("button",row).forEach(b=>b.hidden=!m?.courses.some(c=>c.id===b.dataset.key))
  })
 }
}
function useShared(){
 if(!shared)return
 compared=shared.slice();shared=null;updateComparisons()
 writePath(selected>=0?catalog[selected]:undefined)
}
function toggleCourse(id:string){
 if(!coursesById.has(id))return
 const list=ids()
 const yes=!list.includes(id)
 if(yes&&list.length>=maxCompare){toast("4件まで比較できます。選択を1件外してください。");return}
 const next=yes?[...list,id]:list.filter(k=>k!==id)
 if(shared)shared=next
 else compared=next
 updateComparisons()
 if(modal.open&&modal.dataset.kind==="compare"){compare();return}
 if(modal.open&&modal.dataset.kind==="choose-dialog"){
    for(const b of all(".choice button",modal))if(b.dataset.key===id){
       b.setAttribute("aria-pressed",String(yes))
       b.querySelector("svg")!.outerHTML=icon(yes?"checkBox":"box",20)
    }
    el("chosenCount").textContent=String(ids().length)
    return
 }
 toast(yes?"比較に追加しました（"+compared.length+"/4）":"比較から外しました")
}
async function checkTransit(mode:Transit){
 const buses=mode==="bus"?schoolBusCache():undefined
 if(!plan.origin||pending.has(mode))return
 const from=toCoord(plan.origin),area=areaOf(from)
 if(!canCompareTransit(mode,area))return
 const current=batch
 const list=Array.from(new Set(ids().map(id=>coursesById.get(id)!.s))).filter(s=>s.island===area)
 if(!list.length)return
 const cache=routes[mode]
 pending.add(mode)
 compare()
 let failed=false
 for(const s of list){
   if(cache.has(s.index)&&!buses?.retry(s.index))continue
   const r=await request({mode,area,from,to:toCoord(schoolEndpoint(s.index)),pace:plan.pace,noSteps:plan.noSteps,busDay:buses?.day})
   if(batch!==current||(buses&&buses!==schoolBusCache()))return
   if(r.error)failed=true
   else if(buses){
     if(!buses.save(s.index,r.trips,r.busCheck)||buses.retry(s.index))failed=true
   }
   else cache.set(s.index,r.trips?.[0]??null)
 }
 pending.delete(mode)
 if(!modal.open||modal.dataset.kind!=="compare"||panel!=="travel")return
 const pos=tableScroll()
 compare(pos)
 const first=modal.querySelector<HTMLElement>(`.compare-route[data-key="${mode}"]`)
 const wrap=modal.querySelector(".table-wrap")
 if(wrap&&first){
   const head=wrap.querySelector("thead")!.getBoundingClientRect()
   // Reveal the added rows without jumping back to the first school.
   wrap.scrollTop+=first.getBoundingClientRect().top-head.bottom-55
   wrap.scrollIntoView({block:"nearest"})
 }
 if(failed){toast("一部の経路データを取得できませんでした。もう一度お試しください。");return}
 const found=list.filter(s=>cache.get(s.index)).length
 if(!found&&buses&&list.some(s=>buses.details.get(s.index)?.manual))toast("日付未確認の地図資料は、学校ごとに開けます。")
 else if(!found)toast(travelLabel[mode]+"の候補は見つかりませんでした。対象路線や検索範囲には限りがあります。")
}

const action=(a:string,b:HTMLElement)=>{
 if(stopMap && !b.closest("dialog") &&
    !["stopMap","stopBack","back","streetKey","help","sources","schedule","close"].includes(a))endStopMap()
 if(parkMap && !b.closest("dialog") &&
    !["parkPreview","parkFrame","parkBack","back","parkMap","streetKey","help","sources","schedule","close"].includes(a))endParkMap()
 const key=b.dataset.key??"",i=Number(b.dataset.id),s=catalog[i]
 switch(a){
 case "top":f=blankFilter();sortAscending=true;metric=0;region=0;browse("map");break
 case "map":if(page==="commute"&&journey){routeMap();break}
  if(isOuting()&&(outing.destination||outing.origin)){action("previewPlace",b);break}
  if(page==="school"){goSchoolMap(catalog[selected]);break}
  browse("map","results");break
 case "list":smallTable=false;browse("list","results");break
 case "tableMode":smallTable=!smallTable;paint();break
 case "column":
   if(f.sort===key)sortAscending=!sortAscending
   else sortAscending=key==="kana"||key==="near"
   f.sort=key;changeFilter("keep");break
 case "saved":
   if(page!=="saved"){f=blankFilter();sortAscending=true}
   page="saved";refresh();resultRegion();browse("saved","results");break
 case "search":smallTable=false;browse("list","keep");el("search").focus();break
 case "group":f.group=key;changeFilter();break
 case "zone":filters(true);break
 case "filter":filters();break
 case "minutes":if(!plan.origin)originDialog("filter");else filters(false,undefined,true);break
 case "clearFilters":case "clearAll":resetSearch();break
 case "removeFilter":{
   const k=key as keyof Filter
   f={...f,[k]:blankFilter()[k]}
   if(k==="town"){f.section="";f.zoneOnly=false}
   changeFilter();break
 }
 case "fold":folded=!folded;adjustPage();break
 case "region":{
   const wasDetail=!isSearchPage()||mapOnly
   region=i
   if(wasDetail)browse("map","region")
   else{clearMap();cards();draw("region")}
   break
 }
 case "back":back();break
 case "school":detail(i);break
 case "schoolMap":goSchoolMap(catalog[selected]);break
 case "heart":{
   const yes=saved.has(s.short)
   if(!persist(keys.saved,yes?[...saved].filter(n=>n!==s.short):[...saved,s.short]))return
   if(yes)saved.delete(s.short);else saved.add(s.short)
   b.outerHTML=heart(s,!yes,b.classList.contains("act"))
   if(page==="saved"&&yes){refresh();listBody()}
   controls();draw()
   toast(s.name+(yes?"の保存を解除しました":"を保存しました"));break
 }
 case "copyAddress":void copy(catalog[selected].address,"学校の住所をコピーしました");break
 case "shareSchool":void share(catalog[selected].name+"｜沖縄の高校３Ｄマップ",url(pathFor(catalog[selected])));break
 case "drive":
   if(key==="help")close()
   void drive(key==="route")
   break
 case "dates":show("県立高校の入試日程",dates(),"dates");break
 case "download":{
   const file=new Blob([calendarFile(milestones[i]?[milestones[i]]:milestones)],{type:"text/calendar;charset=utf-8"})
   const link=document.createElement("a");link.href=URL.createObjectURL(file);link.download="okinawa-2027"+(milestones[i]?"-"+i:"")+".ics";document.body.append(link);link.click();link.remove()
   setTimeout(()=>URL.revokeObjectURL(link.href),15000);break
 }
 case "gradeHelp":{
   filters()
   const book=modal.querySelector<HTMLDetailsElement>(".mark-book")!
   book.open=true
   book.scrollIntoView({block:"start"})
   break
 }
 case "metrics":show("数値の見方",metricHelp());break
 case "streetKey":streetLegend();break
 case "help":show("使い方・データの出典",help(),"help");break
 case "close":dismissDialog();break
 case "compare":
   if(comparisonReturn&&!modal.open){returnToComparison();break}
   if(!modal.open)panel=plan.origin&&page==="commute"?"travel":"study"
   compare();break
 case "studyTab":case "travelTab":
   panel=a==="studyTab"?"study":"travel"
   compare({...tableScroll(),y:0});break
 case "compareRoute":
   if(!s||!plan.origin||!(key==="rail"||key==="bus"||key==="walk"))break
   comparisonReturn={guest:shared,scroll:tableScroll()}
   shared=null;plan.mode=key;plan.reverse=false
   startPlan(s)
   break
 case "add":{
   const cs=results.find(m=>m.school===s)?.courses??s.courses
   if(cs.length===1)toggleCourse(cs[0].id);else choose(s)
   break
 }
 case "toggleCourse":toggleCourse(key);break
 case "choose":choose();break
 case "takeShared":
   if(!shared?.length)break
   if(compared.length)show("比較する学科を入れ替えますか",`<p>この端末の比較表（${compared.length}件）を共有された${shared.length}件に入れ替えます。保存した高校やメモは変わりません。</p><div class="row-actions"><button class="light" data-act="compare">戻る</button><button class="primary" data-act="confirmShared">入れ替える</button></div>`)
   else{useShared();compare()}
   break
 case "confirmShared":useShared();compare();break
 case "shareCompare":void share("沖縄の高校３Ｄマップ｜学科比較",shareUrl(ids()));break
 case "print":{
   el("printArea").innerHTML=`<div class="print-head"><div><h1>2027年度　高校・学科の比較表</h1>
    <p>沖縄の高校３Ｄマップ　Designed by JUKEN CAMP</p>
    <p>作成日　${new Date().toLocaleDateString("ja-JP",{timeZone:"Asia/Tokyo"})}　　https://okinawa-map.jp/</p></div>
    <div>選んだ学科をスマホで開く<br>出発地・メモは含みません</div>${compareCode()}</div>
    ${comparePage(ids(),f,comparisonTravel(true),"paper")}
    <section class="print-notes"><b>面談で相談したいこと</b>　学びたい内容・出願条件・通学方法・見学の予定</section>
    <p>最新の募集要項は各校または県教育委員会でご確認ください。</p>`
   window.print();break
 }
 case "compareRail":void checkTransit("rail");break
 case "compareBus":void checkTransit("bus");break
 case "origin":originDialog(modal.open&&modal.dataset.kind==="compare"?"compare":modal.open&&modal.dataset.kind==="filter-dialog"?"filter":page==="commute"?"plan":"list");break
 case "learningCenter":{
   const center=s?.private?.correspondence?.center
   if(!center)break
   const {name,lon,lat}=center
   if(outing.origin?.lon===lon&&outing.origin.lat===lat) outing.origin=undefined
   onOrigin="to"
   setOrigin({name,lon,lat,kind:"学習センター"})
   break
 }
 case "routeSchool":case "cardRoute":startPlan(schoolCard??catalog[selected]);break
 case "near":if(near[i]){
    plan.school=catalog[selected];plan.mode="walk";plan.reverse=false;onOrigin="plan";setOrigin(near[i],true)
 }break
 case "restoreOrigin":if(plan.previousOrigin){
    onOrigin="plan";plan.reverse=false;setOrigin(plan.previousOrigin)
 }break
 case "usePlace":setOrigin(placeResults[i]);break
 case "destinations":destinations();break
 case "destination":startPlan(s);break
 case "outing":if(!isOuting())startOuting(outing.via,outing.stop);break
 case "meeting":void meetingDialog();break
 case "schoolTrip":if(isOuting())startPlan(plan.school);break
 case "fromPlace":if(pointCard){
    if(outing.destination===pointCard)outing.destination=undefined
    outing.origin=pointCard;startOuting()
   }break
 case "toPlace":if(pointCard){
    if(outing.origin===pointCard)outing.origin=undefined
    outing.destination=pointCard;startOuting()
   }break
 case "previewPlace":{
    const p=outing.destination??outing.origin
    if(!p)break
    if(mapFailed){toast("地図が表示できません。経路の詳細をご利用ください。");break}
    mapOnly=small.matches
    placeCard(p)
    break
 }
 case "choosePoint":choosePoint(tripEnd(key)?key:"to",b.dataset.query);break
 case "nearPlaces":{
   const q=document.querySelector<HTMLInputElement>("#modal[open] #placeQuery")
   if(q){q.value=key;q.dispatchEvent(new Event("input"));q.blur()}
   else choosePoint("to",key)
   break
 }
 case "adjustPoint":if(tripEnd(key)||key==="via"&&isOuting()&&outing.via){
    const leg=b.closest("#travelResult")?outingLeg(outing):undefined
    pick(undefined,key,leg&&(legPins(outing)[0]===key?leg.from:leg.to))
   };break
 case "book":openBook();break
 case "findToSave":choosePoint("to");break
 case "newBookmark":editPlace(key==="card"?pointCard:tripEnd(key)?outingPoint(key):undefined);break
 case "editBookmark":editPlace(findSaved(savedPlaces(),key)?.point);break
 case "saveBookmark":updateBook();break
 case "forgetBookmark":if(editingPlace?.existing)show("保存した場所を削除",removeBookmark(editingPlace.item),"book-confirm");break
 case "deleteBookmark":updateBook(true);break
 case "bookFrom":case "bookTo":case "useBookmark":{
   const record=findSaved(savedPlaces(),key)
   if(!record){toast("この場所は削除されています。");break}
   if(a!=="useBookmark")onOrigin=a==="bookFrom"?"from":"to"
   setOrigin(bookmarked(record))
   break
 }
 case "outingGPS":onOrigin="from";geolocate();break
 case "outingHome":if(plan.home){onOrigin="from";setOrigin(plan.home)}break
 case "swapPoints":swapTrip(outing);startOuting(outing.via,outing.stop);break
 case "resetPoints":outing.origin=outing.destination=undefined;outing.clock=createClock();outing.busDay=undefined;startOuting();break
 case "busToday":changeBusDay();break
 case "compareToday":changeBusDay(todayJST(),true);break
 case "stopMap":showStopMap();break
 case "stopBack":endStopMap();break
 case "stopPart":
 case "stopLeg":if(isOuting()&&(i===0||i===1)&&outing.stopIndex!==i&&selectStopLeg(outing,i)){
    // Only change the displayed leg. Do not recompute or join the paths.
    routing++;gradeIndex=0
    el("travelResult").innerHTML=travelResult(outing)
    applyRoute()
    side.querySelector<HTMLElement>(".stop-summary [aria-pressed=true]")?.focus({preventScroll:true})
   };break
 case "dropStop":if(isOuting()&&outing.stop)startOuting();break
 case "parking": if(!outing.stop)parkingChoice();break
 case "parkMap":if(b instanceof HTMLButtonElement)void showParkMap(b);break
 case "parkPreview":if(parkMap&&(key==="car"||key==="walk"))void drive(true,key);break
 case "parkFrame":
   if(parkMap){
     parkMap.parking.around=!parkMap.parking.around
     cards();draw("journey")
     el("mapCard").querySelector<HTMLElement>("[data-act=parkFrame]")?.focus({preventScroll:true})
   }
   break
 case "parkBack":endParkMap();break
 case "parkLeg": if(isOuting()&&outing.via&&(key==="car"||key==="walk")){
    if(!!outing.motor===(key==="car"))break
    outing.motor=key==="car"
    startOuting(outing.via)
    side.querySelector<HTMLElement>(".park-tabs [aria-pressed=true]")?.focus({preventScroll:true})
   };break
 case "parkDirect":if(isOuting()&&outing.via){outing.motor=true;startOuting()}break
 case "transport":
   if(key==="car"||key==="walk"||key==="bus"||key==="rail"){
     if(outing.stop&&key!=="car"&&key!=="walk")break
     outing.motor=key==="car"
     outing.mode=key==="car"?"walk":key
     startOuting(undefined,outing.stop)
   }
   break
 case "commute":if(journey?.section){closeSpan();break}
   if(mapOnly&&page==="commute"){mapOnly=false;pointCard=undefined;cards();draw();break}
   if(b.dataset.tab&&page!=="school"&&!schoolCard){
     if(page!=="commute")startOuting(outing.via,outing.stop)
     break
   }
   startPlan(schoolCard??catalog[selected]??plan.school);break
 case "pick":pick();break
 case "entry":pick(plan.school);break
 case "reach":void openReach();break
 case "endReach":endReach();break
 case "reachSettings":if(reach)show("徒歩圏の条件と見方",reachSettings(reach),"reach-dialog");break
 case "applyReach":applyReach();break
 case "reachEntry":if(reach)pick(catalog[selected]);break
 case "reachReset":if(reach){close();setEntry()}break
 case "reachLimit":
   if(reach?.area&&walkBands.some(m=>m===i)){reach.minutes=i;reach.spot=undefined;displayReach()}
   break
 case "clearSpot":if(reach){reach.spot=undefined;displayReach(false)}break
 case "reachRoute":if(reach?.spot){
    const {lon,lat,name}=reach.spot
    plan.school=catalog[selected];plan.mode="walk";plan.reverse=false;onOrigin="plan"
    setOrigin({lon,lat,name,kind:"徒歩圏の地点"},true)
 }break
 case "campus":if(catalog[selected])goSchoolMap(catalog[selected],true);break
 case "campusEntry":if(schoolCard)pick(schoolCard);break
 case "gate":{
    const school=picking?entrySchool:schoolCard
    const gate=entries(siteOf(school))[i]
    if(!gate||!school)break
    if(!picking)pick(school)
    if(!picking)break
    target={...schoolPoint(school.index),kind:"入口",lat:gate.lat,lon:gate.lon}
    picked=undefined
    ;(el("pickDone") as HTMLButtonElement).disabled=true
    draw("pick")
    break
 }
 case "resetEntry":setEntry();break
 case "pickDone":if(picking&&picked){if(placingEntry)setEntry(picked);else setOrigin(picked)}break
 case "checkEnds":checkTripEnds(b);break
 case "reviewAt":reviewAt(i===0||i===1?i:"all");break
 case "reviewPin":adjustReviewPin();break
 case "matchRoad":{
   if(!picking||!mapPick?.review?.editing)break
   const {reached}=routePair(mapPick.review.display,mapPick.end)
   target={lon:reached.lon,lat:reached.lat,name:"道路上の計算地点",kind:"ピン"}
   picked=undefined
   ;(el("pickDone") as HTMLButtonElement).disabled=true
   draw("pick")
   break
 }
 case "cancelPick":cancelPick();break
 case "gps":if(!modal.open)onOrigin="plan";geolocate();break
 case "locate":geolocate(true);break
 case "home":if(!modal.open)onOrigin="plan";if(plan.home)setOrigin(plan.home);break
 case "resetClock":resetClock(itinerary());break
 case "clearOrigin":
   if(modal.open&&modal.dataset.kind==="places-dialog"&&tripEnd(onOrigin)){
     if(onOrigin==="from")outing.origin=undefined
     else if(onOrigin==="to")outing.destination=undefined
     startOuting()
   }else clearOrigin()
   break
 case "cardStart":if(pointCard){
    if(selected>=0)plan.school=catalog[selected]
    else plan.school=undefined
    onOrigin="plan";setOrigin(pointCard)
  }break
 case "saveHome":if(plan.origin)show(plan.home?"登録した自宅を変更":"自宅を登録",`<p>「${safe(plan.origin.name)}」の位置をこの端末に保存します。共有端末では最寄りの施設の利用をおすすめします。</p><div class="row-actions"><button class="light" data-act="close">キャンセル</button><button class="primary" data-act="confirmHome">この位置を保存</button></div>`);break
 case "confirmHome":if(plan.origin&&persist(keys.home,{lat:plan.origin.lat,lon:plan.origin.lon})){
    plan.home=myHome();plan.origin=plan.home;plan.previousOrigin=undefined;close();renderPlanner();toast("自宅をこの端末に保存しました")
   }break
 case "forgetHome":if(persist(keys.home,null)){
    plan.home=undefined;close()
    if(outing.origin?.kind==="自宅")outing.origin=undefined
    if(outing.destination?.kind==="自宅")outing.destination=undefined
    if(outing.stop?.kind==="自宅"||!outing.origin||!outing.destination){
      outing.stop=outing.stopRoutes=outing.stopIndex=undefined
      if(!outing.origin||!outing.destination)outing.via=undefined
    }
    if(plan.previousOrigin?.kind==="自宅")plan.previousOrigin=undefined
    if(plan.origin?.kind==="自宅")clearOrigin()
    if(isOuting())startOuting(outing.via,outing.stop);else if(page==="commute")renderPlanner()
    toast("この端末から自宅を削除しました")
   }break
 case "deleteData":show("端末の保存データを削除",'<p>保存した高校と場所、学科の比較、自宅、メモをこのブラウザから削除します。操作は取り消せません。</p><div class="row-actions"><button class="light" data-act="close">キャンセル</button><button class="danger" data-act="confirmDelete">すべて削除</button></div>');break
 case "confirmDelete":{
    if(!Object.values(keys).every(k=>persist(k,null)))break
    outing.origin=outing.destination=outing.via=outing.stop=undefined;outing.stopIndex=outing.parkingBack=undefined;outing.busDay=undefined;outing.clock=createClock();resetTransport(outing)
    comparisonReturn=undefined;entryPins.clear();plan.adjusted=false;saved.clear();compared=[];shared=null;notes={};plan.home=undefined;clearOrigin();resetSearch();toast("この端末の保存データを削除しました");break
 }
 case "reverse":plan.reverse=!plan.reverse;startPlan(plan.school);break
 case "mode":plan.mode=key as Travel;startPlan(plan.school);break
 case "retry":void compute();break
 case "travelHelp":show(isOuting()?"ルートの見方":"通学ルートの見方",travelHelp());break
 case "routeSteps":showSteps();break
 case "review":void examineRoad(i);break
 case "reviewTab":
   if(inspection&&inspection.tab!=="steps"&&validReviewTab(key)){
     inspection.tab=key;inspection.at=0;showReview()
   }
   break
 case "reviewSpan":highlightSpan(i);break
 case "stepSpan":if(inspection)highlightSpan(inspection.at+i);break
 case "reviewBack":{
    const saved=inspection
    closeSpan()
    inspection=saved
    showReview(true)
    break
 }
 case "endSpan":closeSpan();break
 case "journey":routeMap();break
 case "steep":case "feature":case "spot":spot(a,i);break
 case "closeMap":
   if(pointCard){
     pointCard=undefined
     target=isOuting()&&!journey?outing.destination??outing.origin:undefined
     if(isOuting()&&!journey)mapOnly=false
     cards();draw(journey?"journey":"keep")
   }else if(isOuting()){mapOnly=false;cards();draw()}
   else browse("map","keep")
   break
 }
}
document.addEventListener("click",e=>{
 const b=(e.target as Element).closest<HTMLElement>("[data-act]")
 if(!b||b.matches(":disabled"))return
 el("notice").hidden=true
 if(b.tagName==="A"&&(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0))return
 e.preventDefault()
 action(b.dataset.act!,b)
})
document.addEventListener("toggle",event=>{
 const box=event.target
 if(box instanceof HTMLDetailsElement&&box.isConnected&&box.matches(".time-card"))itinerary().clock.open=box.open
},true)
let searchFrame=0
document.addEventListener("input",event=>{
 const input=event.target as HTMLInputElement
 if(input.dataset.time){updateClock(itinerary(),input.closest<HTMLDetailsElement>(".time-card")!);return}
 if(input.id==="search"){
    f.query=input.value
    cancelAnimationFrame(searchFrame)
    searchFrame=requestAnimationFrame(()=>{if(isSearchPage())changeFilter()})
 }else if(input.id==="gradeSlider"||input.id==="mapGrade")slider(Number(input.value))
 else if(input.id==="schoolMemo"){
    const slug=catalog[selected].slug
    if(input.value.trim())notes[slug]=input.value;else delete notes[slug]
    el("memoState").textContent=store(keys.notes,notes)?"この端末に保存しました。共有リンクや印刷には含みません。":"この端末に保存できませんでした。"
 }
})
document.addEventListener("change",event=>{
 const input=event.target as HTMLInputElement
 if(input.dataset.time){updateClock(itinerary(),input.closest<HTMLDetailsElement>(".time-card")!);return}
 if(input.dataset.field){
   const k=input.dataset.field as "region"|"field"|"track"
   f[k]=input.value
   const top=el("school-list").scrollTop
   changeFilter()
   el("school-list").scrollTop=top
   side.querySelector<HTMLElement>(`[data-field="${k}"]`)?.focus({preventScroll:true})
   return
 }
 switch(input.id){
   case "sort":
    if(input.value==="near"&&!plan.origin){input.value=f.sort;originDialog("list");break}
    f.sort=input.value;sortAscending=["near","area","kana"].includes(f.sort);changeFilter("keep");break
   case "metric":
    if(input.value==="5"&&!plan.origin){input.value=String(metric);originDialog("list");break}
    metric=Number(input.value)
    if(isSearchPage())listBody()
    draw();break
   case "carSpeed":
    outing.kph=Number(input.value)
    if(isOuting()&&(outing.car||outing.stopRoutes))el("travelResult").innerHTML=travelResult(outing)
    if(stopMap)cards()
    break
   case "busDay":changeBusDay(input.value);break
   case "compareBusDay":changeBusDay(input.value,true);break
   case "pace":case "noSteps":
    if(isOuting()){
      outing.pace=Number(val("pace"));outing.noSteps=(el("noSteps") as HTMLInputElement).checked
      startOuting(outing.via,outing.stop);break
    }
    plan.pace=Number(val("pace"));plan.noSteps=(el("noSteps") as HTMLInputElement).checked
    startPlan(plan.school);void batchWalk();break
   case "lineChoice":
    itinerary().tripIndex=Number(input.value)
    el("travelResult").innerHTML=travelResult(itinerary())
    el("lineChoice")?.focus({preventScroll:true})
    applyRoute();break
 }
})
window.addEventListener("keydown",e=>{
 if(e.key==="Escape"&&!modal.open&&!document.querySelector("dialog[open]")){
   // Returning to a modal within this same keydown would otherwise
   // immediately dismiss the newly re-opened dialog in WebKit and Chrome.
   if(picking){e.preventDefault();cancelPick()}
   else if(stopMap)endStopMap()
   else if(parkMap)endParkMap()
   else if(journey?.section)closeSpan()
   else if(reach)endReach()
   else if(mapOnly){mapOnly=false;cards();draw()}
   else if(page==="school"||page==="commute")back()
   else if(pointCard||schoolCard)browse("map","keep")
 }
})
small.addEventListener("change",()=>{folded=false;mapOnly=!!reach||(!!parkMap||!!stopMap||!!journey?.section)&&small.matches;adjustPage();if(isSearchPage())listBody();cards();draw()})
window.addEventListener("afterprint",()=>el("printArea").replaceChildren())
// Keep the native method before analytics can observe history calls.
const scrubMeeting=history.replaceState.bind(history)
function resolveLocation(traversal=false){
 // Strip the fragment before painting, even when the shared ID is invalid.
 // Only the ordinary #route navigation state survives a reload or back.
 const meeting=location.hash.startsWith("#route/")?location.hash:undefined
 if(meeting)scrubMeeting({school:"",view:"map"},"",url("./#route"))
 // Let clearMap dispose the temporary map, its panel and suspended picker.
 const match=location.pathname.match(/\/school\/([^/]+)\/?$/)
 const s=match?bySlug(match[1]):undefined
 const view=traversal?history.state?.view:"map"
 close();clearMap()
 page=view==="list"||view==="saved"?view:mapFailed?"list":"map"
 if(s){page="school";selected=s.index;region=s.region}
 syncMetadata(s)
 app.classList.toggle("direct-drive",!traversal&&!s&&!mapFailed&&!world&&!starting&&location.hash==="#drive")
 // On small displays startOuting hides the map. Paint that layout before
 // measuring its width, including shared location routes.
 if(location.hash==="#route"&&!s){
   startOuting(outing.via,outing.stop)
   if(meeting)void meetingDialog(meeting)
   return
 }
 paint(s?"school":"region")
 if(traversal&&!s&&listTarget())listTarget().scrollTop=prevScroll
 if(location.hash==="#drive"){
   // The launcher's popstate handler closes an active trip. A cached
   // import may resolve during the capture phase of this very event.
   // Let the current history change finish before adding a new handler.
   if(traversal)window.setTimeout(()=>{
     if(location.hash==="#drive")void drive()
   },0)
   else void drive()
   return
 }
 if(location.hash.startsWith("#compare/")){
    const ids=filterCompare(location.hash.slice(9).split(","))
    if(ids.length){shared=ids;compare()}
 }
}
window.addEventListener("popstate",event=>{
 if(location.hash.startsWith("#route/"))event.stopImmediatePropagation()
 resolveLocation(true)
},true)
window.addEventListener("hashchange",event=>{
 // The browser keeps the incoming fragment in newURL after replaceState.
 if(event.newURL.includes("#route/")||event.oldURL.includes("#route/"))event.stopImmediatePropagation()
},true)
resolveLocation()
document.documentElement.classList.remove("starting")
el("fallback").remove()
