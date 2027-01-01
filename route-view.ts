import {stopSummary} from "./stopover-view.ts"
import {stopMapButton} from "./stopover-map.ts"
import {legPins,tripPoint} from "./trip-pins.ts"
import {endpointNote} from "./selected-place.ts"
import {sameAccess} from "./route-access.ts"
import {dailyCheck,sharedAccessView} from "./route-check.ts"
import {mapAndSteps,gapInfo} from "./step-view.ts"
import {carResult,carTime,entryAdvice,outingPage,switchRoutes,type OutingFields} from "./outing.ts"
import {searchGuide} from "./place-library.ts"
import {addressCaption} from "./address-search.ts"
import {reviewButton} from "./road-view.ts"
import {busGuide} from "./bus-guide.ts"
import {busJourney} from "./bus-journey.ts"
import {busChoice,busDayInput,busNotice,busSource} from "./bus-days-view.ts"
import {planClock} from "./arrival-view.ts"
import type {ClockState} from "./arrival.ts"
import {assistance} from "./aid.ts"
import {catalog,safe,type School,type Match} from "./catalog.ts"
import {officeCaption} from "./office-caption.ts"
import {placeHint} from "./place-hints.ts"
import {placeDistrict,type Point} from "./explore.ts"
import {parentPlace,passengerHint,stationAccess,walkLimit} from "./passenger-access.ts"
import {badge,icon,external,options,thumb} from "./ui.ts"
import {areaOf,slopePalette} from "./map-state.ts"
import {meters,profile,walkingTime,walkEstimate} from "./commute.ts"
import type {Trip} from "./transit.ts"
import type {Route} from "./foot.ts"
export type Travel="walk"|"bus"|"rail"
export type Planner=OutingFields&{clock:ClockState;adjusted?:boolean;previousOrigin?:Point;origin?:Point;home?:Point;school?:School;reverse:boolean;mode:Travel;pace:number;noSteps:boolean;walk?:Route;trips:Trip[];tripIndex:number;busy:boolean;error:string}
export function placeDialog(origin?:Point,home?:Point,browse=""){
 return `<div class="place-toolbar">
 <label class="search">${icon("search",19)}<input type="search" id="placeQuery" autocomplete="off" spellcheck="false" placeholder="住所・施設名・駅・バス停" aria-label="住所や施設名を検索"></label>
 <div class="inline"><button class="light" data-act="gps">${icon("gps",17)}現在地</button><button class="light" data-act="pick">${icon("pick",17)}地図で指定</button>${home?'<button class="light" data-act="home">'+icon("home",17)+'自宅</button>':""}</div>
 </div>${origin?`<div class="my-origin"><span>${icon("flag",17)}${safe(origin.name)}</span><button data-act="clearOrigin">設定を解除</button></div>`:""}
 ${searchGuide}
 ${browse?`<div id="categories">${browse}</div>`:""}
 <div role="status" id="placeCount"></div>${browse?'<div id="nearTools" hidden></div>':""}<div id="places"></div>
 <p class="hint">自宅は登録した場合だけこのブラウザに残ります。共有端末では最寄りの施設などをおすすめします。</p>${home?'<button class="text-link" data-act="forgetHome">自宅の登録を削除</button>':""}`
}
export function placeNames(ps:Point[],hints:readonly string[]=[]){
 return ps.map((p,i)=>{
   const hint=passengerHint(p)??p.amenity
   return `<button data-act="usePlace" data-id="${i}" class="place-row${parentPlace(p)?" passenger-row":""}"><span class="kind">${safe(p.kind)}</span><span>${safe(p.name)}${p.ref?' <span class="year-ref">2022年度資料</span>':""}<small>${addressCaption(p.kind)||safe(officeCaption(p)||placeDistrict(p)||"沖縄県")}</small>${placeHint(hints[i])}${hint?`<small class="amenity-info">${safe(hint)}</small>`:""}</span>${icon("right",16)}</button>`
 }).join("")
}
export const paceOptions=[["60","ゆっくり · 分速60m"],["70","分速70m"],["80","標準 · 分速80m"],["90","分速90m"],["100","速め · 分速100m"]] as const
const modes=[["walk","徒歩"],["rail","ゆいレール"],["bus","バス"]] as const
const time=(l:Route,speed:number)=>walkingTime(l.length,speed)+"分"
export function pickerRows(results:Match[]){
 return results.map(({school:s,time})=>`<button data-act="destination" data-id="${s.index}" class="go-row"><span class="thumb">${thumb(s)}</span><span>${safe(s.name)}<small>${s.city}　${time!=null?"徒歩 約"+time+"分":s.isPrivate?"私立":"県立"}</small></span>${icon("right",16)}</button>`).join("")
}
export function plannerPage(p:Planner,fromCompare=false,home?:Point){
 const {origin,school:s,mode,pace,noSteps,reverse}=p
 const settings=` <div class="route-settings"><label><select id="pace" aria-label="歩く速さ">${options([...paceOptions],String(pace))}</select></label><label class="check"><input type="checkbox" id="noSteps" ${noSteps?"checked":""}>階段を避ける</label></div>`
 if(p.daily)return outingPage(p,home,settings,p.origin&&p.destination?travelResult(p):"")
 const detail=endpointNote(origin,"commute")
 const point=`<button data-act="origin"${detail.describe}>${icon("flag",17)}<span>${safe(origin?.name??(reverse?"目的地を選ぶ":"出発地を選ぶ"))}${detail.html}</span>${icon("right",16)}</button>`
 const school=`<button data-act="destinations">${icon("school",18)}<span>${s?safe(s.name)+(p.adjusted?"（指定点）":""):"高校を選ぶ"}</span>${icon("right",16)}</button>`
 return `<div class="section-head"><button class="quiet" data-act="back">${icon("left",18)}${fromCompare?"比較に戻る":"戻る"}</button><h2>通学ルート</h2><button class="icon-button" data-act="travelHelp" aria-label="経路の計算方法">${icon("help")}</button></div>
 <div class="scroll planner">${switchRoutes(false)}
 <div class="endpoints"><div>${reverse?school+point:point+school}</div><button class="swap" aria-label="出発地と目的地を入れ替える" data-act="reverse" ${origin&&s?"":"disabled"}>${icon("swap")}</button></div>
 ${origin?`<div class="place-links"><button data-act="pick">${icon("pin",15)}位置を調整</button>${origin.kind==="自宅"?'<button data-act="forgetHome">自宅を削除</button>':'<button data-act="saveHome">'+icon("home",15)+'自宅に登録</button>'}<button data-act="clearOrigin">解除</button></div>`:`<div class="row-actions basic-places"><button data-act="gps" class="light">${icon("gps",17)}現在地</button><button class="light" data-act="pick">${icon("pin",17)}地図で指定</button>${p.home?'<button class="light" data-act="home">'+icon("home",16)+'自宅</button>':""}</div>`}
 ${s?`<div class="entry-row"><button data-act="entry">${icon("pin",15)}${p.adjusted?"学校側の指定点を変更":"校門近くに地点を変更"}</button>${p.adjusted?'<button data-act="resetEntry">代表点に戻す</button>':'<small>現在は学校の代表点</small>'}</div>`:""}
 ${p.previousOrigin?`<button class="restore-stop" data-act="restoreOrigin">${icon("reset",14)}前の出発地に戻す<span>${safe(p.previousOrigin.name)}</span></button>`:""}
 ${origin?.ref?'<p class="access-note">この停留所は2022年度の国土数値情報に基づく参考位置です。現在の乗り場と運行状況は事業者にご確認ください。</p><details class="reference-stop"><summary>当時の停留所名・路線と確認先</summary><div id="stopReference"></div></details>':""}
 <div class="mode-tabs">${modes.map(([k,t])=>`<button data-act="mode" data-key="${k}" aria-pressed="${k===mode}">${icon(k,18)}${t}</button>`).join("")}</div>
 ${settings}
 ${mode==="bus"?busDayInput(p.busDay):""}
 ${s?.courses.some(c=>c.track==="通信制")?'<p class="warn">本校までの経路です。通信制は実際の登校先をご確認ください。</p>':""}
 <div id="travelResult" aria-live="polite">${!origin?`<div class="start-guide">${icon("route",33)}<h3>朝の道のりを調べよう</h3><p>場所を選ぶと、歩く時間や坂道を地図とグラフで確認できます。</p><button class="primary full" data-act="origin">${icon("search",18)}住所・場所から探す</button></div>`:s?travelResult(p):'<div id="commuteChoices"></div>'}</div>
 <details class="explain"><summary>計算する範囲と注意点</summary>${travelHelp()}</details>
 </div>`
}
export function travelHelp(){
 return `<p>車はOpenStreetMapの車道で概算します。一方通行は収録道路の情報に基づき、右左折の禁止・通行止め・交通状況などは反映しきれません。下見用です。バスは収録された直通便の乗降情報に限ります。</p><p>徒歩はOpenStreetMapの歩行可能な道路をたどった概算です。駅は表示された出入口・通路か駅の代表点、学校は代表点を使います。実際に使う出入口や校門とずれる場合があります。両端と道路の間、構内の移動、乗り降り、待ち時間、信号や坂の影響は含みません。</p>
 <p>一覧では同じ地域で道路距離12km以内の候補を計算します。個別の経路は長距離にも対応。200m以内で道路につながらないときはピンを道路へ移してください。</p>
 <p>高低差は地理院の標高データから約20mごとに推定。約50mの範囲で5％以上の登り・下りを色分けします。橋・トンネル・標高欠測や短すぎる区間は勾配を判定できません。</p>
 <p>「通学路の下見」では、徒歩区間ごとに通り名・歩道・照明などの記録を確認できます。記録がない区間は不明です。歩道の記録は片側だけの場合もあり、通行できることや夜道の安全性を示すものではありません。</p>
 <p>階段・横断・信号は地図に登録された箇所の目安です。階段を避けても段差解消・バリアフリーは保証できません。工事や通行規制、私有地の情報に漏れがあります。初めて通る道は明るい時間に保護者と下見してください。</p>
 <p>直通バスとモノレールは候補の一部です。バスの乗る日は事業者の資料で便の設定を確認します。地図資料は日付・乗降制限が未確認です。乗換、運行時刻、割引制度は反映していません。運休や最新情報は各事業者にご確認ください。</p>`
}
export function gradeReadout(r:Route,index:number){
 const p=profile(r).samples[index]
 return "出発から "+meters(p.distance)+"　"+(p.metres==null?"標高不明":"標高 約"+Math.round(p.metres)+" m")+(p.grade!=null?"　勾配 "+(p.grade>0?"+":"")+p.grade.toFixed(1)+"%":"")
}
export const slopeKey='<div class="slope-key"><span>勾配±5%未満</span><span>登り</span><span>下り</span><span>不明</span></div>'
export function chart(r:Route,mini=false){
 const {samples,segments,summary}=profile(r)
 const known=samples.map(p=>p.metres).filter((x):x is number=>x!=null)
 if(!known.length||r.length<10)return mini?'':'<p class="hint">この区間では標高差を算出できません。</p>'
 const min=Math.floor(Math.min(...known)),max=Math.ceil(Math.max(...known)),span=Math.max(4,max-min)
 const x=(i:number)=>4+312*i/(samples.length-1)
 const y=(n:number)=>87-72*(n-min)/span
 const shape=segments.map(({grade},i)=>{
   const a=samples[i].metres,b=samples[i+1].metres
   if(a==null||b==null||grade==null)return `<rect x="${x(i)}" y="10" width="${x(i+1)-x(i)}" height="80" fill="#dce4eb"/>`
   const d="M"+x(i)+" "+y(a)+"L"+x(i+1)+" "+y(b)
   const color=grade>=5?slopePalette.up:grade<=-5?slopePalette.down:slopePalette.flat
   return `<path d="${d}V90H${x(i)}Z" fill="${color}" opacity=".13"/><path d="${d}" stroke="${color}" stroke-linecap="round" stroke-width="3"/>`
 }).join("")
 const gradeId=mini?"mapGrade":"gradeSlider"
 const plot=`<div class="elevation"><svg viewBox="0 0 320 96" preserveAspectRatio="none" role="img" aria-label="出発地から到着地までの推定標高。${min}〜${max}メートル"><path d="M4 15H316 M4 52H316 M4 90H316" fill="none" stroke="#d8e4e6" stroke-dasharray="4 3"/>${shape}<path class="slider-line" d="M4 6V91" stroke="#13364d" opacity=".88" stroke-width="2"/></svg>
 <input type="range" aria-label="通学路の地点を地図で確認" min="0" max="${samples.length-1}" value="0" id="${gradeId}"></div>`
 if(mini)return `<div class="route-strip">${plot}<div class="readout"><span id="mapGradeText">スライダーで坂道を確認</span><button data-act="spot" class="text-link">${icon("pin",14)}拡大</button></div></div>`
 const partial=!summary.known?(summary.observedGain!=null?"標高が確認できた約"+Math.min(summary.coverage,99)+"%の区間の登りを集計。橋・トンネルや標高の欠測区間は含みません。":"標高が十分に分からないため、登りは計算できません。"):""
 return `<div class="profile"><div class="between"><h3>${icon("hill",17)}道の高低差</h3><small>推定　標高 ${min}〜${max} m</small></div>
 ${plot}
 <div class="readout"><span id="gradeText">スライダーで坂道を確認</span><button class="text-link" data-act="spot">${icon("pin",15)}地点を表示</button></div>
 ${slopeKey}
 ${partial?'<p class="hint">'+partial+'</p>':""}</div>`
}
function landmarks(r:Route){
 const {features,summary:s,steep}=profile(r)
 const labels={stairs:"階段",signal:"信号",cross:"横断箇所",bridge:"橋・トンネル"}
 const rows=features.map(({type,distance},i)=>`<button data-act="feature" data-id="${i}"><span>${labels[type]}</span><small>出発から ${meters(distance)}</small>${icon("right",16)}</button>`)
 return `<div class="road-features"><b>通学前に下見したい場所</b>
 ${steep&&steep.end-steep.start>=35?`<button data-act="steep" class="hill-line">${icon("hill",17)}<span>約${meters(steep.end-steep.start)}続く登り<small>出発から ${meters(steep.start)} ・ 推定勾配5%以上</small></span>${icon("right",16)}</button>`:""}
 <p>階段 ${s.flights}か所　横断 ${s.crossings}か所　信号 ${s.signals}か所</p>${s.structures?"<p>橋・トンネル "+s.structures+"区間</p>":""}
 ${rows.length?`<details><summary>目印を地図で確認（${rows.length}）</summary><div class="route-spots">${rows.join("")}</div></details>`:""}
 <p class="hint">地図に登録された目印のみ。近接した記録はまとめて表示します。通行の可否や安全性は現地でご確認ください。</p></div>`
}
const driveLink=`<button class="route-drive" data-act="drive" data-key="route">${icon("play",16)}<span>この道を徒歩で３Ｄ体験</span><small>試験版</small>${icon("right",15)}</button>`
export function travelResult(p:Planner){
 return (p.stop?stopSummary(p)+stopMapButton(p):"")+legResult(p)
}
function legResult(p:Planner){
 if(p.busy)return '<div class="busy" role="status"><span class="loading-spinner"></span>端末内で経路を計算しています</div>'
 if(p.daily&&p.error&&!p.error.includes("取得"))return `<p class="warn">${safe(p.error)}</p>`
 if(p.error)return `<div class="blank"><h3>${safe(p.error)}</h3><button class="light" data-act="retry">${icon("refresh",17)}再試行</button></div>`
 if(p.motor)return carResult(p)
 const {mode,pace}=p
 const t=p.trips[p.tripIndex],walk=p.walk
 const busInfo=mode==="bus"?busNotice(p.busCheck,t,!!p.trips[0]?.service):""
 const guide=mode!=="bus"?"":t?.service?
   busSource(t.service)+(p.school?busGuide(p.school,p.school.island,t.service.url):""):
   busGuide(p.school,p.daily&&p.origin?areaOf(p.origin):undefined)
 const archive=!!p.busCheck&&p.trips.length>0&&!p.trips[0].service
 const choices=p.trips.length>1||archive?`<label>${archive?"参考用に地図の記録を開く":"直通候補を選択"}<select id="lineChoice">
 ${archive?`<option value="-1" ${p.tripIndex<0?"selected":""}>乗車・降車（日付未確認）</option>`:""}
 ${options(p.trips.map((q,i)=>[String(i),p.busCheck?busChoice(q):q.line] as const),String(p.tripIndex))}</select></label>`:""
 if(mode==="walk"?!walk:!t)return `<div class="blank">${icon("sign",30)}<h3>${mode==="bus"?"直通バスの候補がありません":mode==="rail"?"駅までの徒歩候補がありません":"経路が見つかりませんでした"}</h3>
 <p>${mode==="bus"?"近くの停留所を通る、乗り換えなしの収録路線を検索します。未収録の路線もあります。":mode==="rail"?"沖縄本島で両端から徒歩約2km以内の駅が対象です。":"出発地を近くの道路に合わせてください。島をまたぐ場合や未収録の道路では計算できません。"}</p>
 ${busInfo}${choices}<button class="light" ${p.daily?`data-act="adjustPoint" data-key="${legPins(p)[0]}"`:'data-act="pick"'}>${icon("pick",17)}${p.daily&&legPins(p)[0]==="via"?"駐車場の位置":p.daily&&legPins(p)[0]==="stop"?"立ち寄り先":"出発位置"}を調整する</button>${guide}</div>`
 const showMap=`<button class="light full" data-act="journey">${icon("map",17)}全経路を地図で見る</button>`
 const settings=`<p class="hint">道路上の概算です。信号待ち・施設内の移動は含みません。地図の「発」「着」は道路上の計算地点です。階段には未登録の箇所があります。</p>`
 if(mode==="walk"&&walk){
   if(sameAccess(walk))return sharedAccessView(walk,p.daily?"outing":"commute",p.reverse,legPins(p))+(p.daily?entryAdvice(p):"")
   const {summary:s}=profile(walk),notice=p.daily?dailyCheck(walk):""
   return `<div class="walk-top"><div><small>徒歩の目安</small><b>${walkEstimate(walk.length,pace)}</b></div><div><small>道路距離</small><b>${meters(s.length)}</b></div><div><small>${!s.known&&s.observedGain!=null?"登り（一部）":"登り合計"}</small><b>${s.observedGain==null?"—":"約"+s.observedGain+" m"}</b></div></div>${p.daily?entryAdvice(p):""}${notice}${walk.length>=1?mapAndSteps(!!(p.via||p.stop)):showMap}${walk.length>=1?reviewButton(0,p.daily?"歩く道の詳細を見る":undefined)+driveLink:""}${p.parkingBack||p.stop?"":planClock(p)}${chart(walk)}
   ${landmarks(walk)}${notice?"":gapInfo(...s.gaps)}${settings}`
 }
 const walkPart=(leg:Route,station:string,side:string)=>{
   if(leg.length<.5)return ""
   const gate=stationAccess(station)
   return `<div>${icon("walk",17)}徒歩 ${time(leg,pace)}　${meters(leg.length)}${gate?`<small>${safe(gate.name)}${side}。${walkLimit(gate)}</small>`:""}</div>`
 }
 const [first,ride,last]=t.legs,walkMinutes=walkingTime(first.length,pace)+walkingTime(last.length,pace)
 const accessGap=first.gaps[1]+last.gaps[0]
 const accessLabel=t.kind==="rail"?"駅側の徒歩発着点":"停留所"
 return `<div class="transit-info">
 ${choices}
 ${busInfo}
 <h3>${t.fare?"徒歩＋乗車 約"+(walkMinutes+t.fare[1])+"分":"直通バス · 前後の徒歩 約"+walkMinutes+"分"}</h3>
 ${!t.fare?`<p class="bus-caution">乗車・待ち時間は別途確認</p>`:""}
 ${planClock(p)}<p class="hint">${t.fare?"乗車は公式の標準時間。列車待ち・駅構内の移動を除きます。":"徒歩は乗る前と降りた後の合計です。運行日や時刻は公式情報でご確認ください。"}</p>
 ${t.kind==="bus"?busJourney(t,pace):`<div class="trip">${walkPart(first,t.board,"まで")}<strong>${safe(t.board)} で乗車</strong><div class="ride">${icon(t.kind,19)} ${safe(t.line)}
 <small>${t.fare?"乗車 "+t.fare[1]+"分":"乗車区間 約"+meters(ride.length)}</small>
 ${t.stops.length?`<details><summary>途中の駅（${t.stops.length}）</summary><ol>${t.stops.map(n=>"<li>"+safe(n)+"</li>").join("")}</ol></details>`:""}
 </div><strong>${safe(t.exit)} で降車</strong>${walkPart(last,t.exit,"から")}</div>`}${showMap}
 ${first.length>=1?reviewButton(0,"乗車前の道を下見　"+meters(first.length)):""}
 ${last.length>=1?reviewButton(2,"降車後の道を下見　"+meters(last.length)):""}
 ${t.fare?`<h4>ゆいレールの${p.daily?"運賃":"通学費"}</h4><p>普通運賃 ${t.fare[0]}円（片道）</p>
 ${p.daily?"":`<p>通学定期　1か月 <b>${t.fare[2].toLocaleString("ja-JP")}円</b> ／ 3か月 <b>${t.fare[3].toLocaleString("ja-JP")}円</b></p>
 <p class="hint">公式運賃表の額です。通学証明、対象区間や補助制度をご確認ください。</p>`}
 ${external("https://www.yui-rail.co.jp/","ゆいレール公式で運賃・時刻を確認")}<p class="hint">駅情報から「${safe(t.board)}」を選んでください。</p>`:guide}
 ${p.school?assistance(p.school.isPrivate,true):""}
 ${gapInfo(first.gaps[0],last.gaps[1])}${accessGap>=.5?`<p class="hint">${accessLabel}と道路の間の未計算区間は計 ${meters(accessGap)} です。</p>`:""}${settings}</div>`
}
export function miniRoute(p:Planner){
 const t=p.trips[p.tripIndex],s=p.school
 let text=""
 if(p.motor&&p.car)text=sameAccess(p.car)?"入口の位置を確認":"車 "+carTime(p.car.length,p.kph??30)+" · "+meters(p.car.length)
 if(!p.motor&&p.mode==="walk"&&p.walk)text=sameAccess(p.walk)?"入口の位置を確認":"徒歩 "+time(p.walk,p.pace)+" · "+meters(p.walk.length)
 if(p.mode!=="walk"&&t)text=t.board+" → "+t.exit
 return `<button data-act="commute" class="mini-main">${icon(p.motor?"car":p.mode,20)}<span><b>${safe(text)}</b><small>${safe(s?.name||tripPoint(p,legPins(p)[1])?.name||"")}　経路の詳細</small></span>${icon("right",17)}</button><button data-act="closeMap" class="icon-button" aria-label="経路を閉じる">${icon("close")}</button>${p.walk&&p.mode==="walk"?chart(p.walk,true):""}`
}
