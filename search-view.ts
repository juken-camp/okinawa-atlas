import {gradeCalculator} from "./grade-view.ts"
import type {GradeDraft} from "./grades.ts"
import {groupChoices,townChoices,interests,trackNames,marks,range,activeFilters,safe,type Filter,type Match} from "./catalog.ts"
import {icon,options,thumb,pathFor,heart,badge,sortOptions,external,dateCard,labelFor} from "./ui.ts"
import {cities,subdivisions,zoneCaution,districtState,zoneLabel} from "./zones.ts"
import {sources} from "./sources.ts"
import {limits,colorsFor} from "./map-state.ts"

export function filterContent(f:Filter,grades:GradeDraft,origin?:string,pace=80) {
 const select=(name:keyof Filter,txt:string,rows:(string|readonly [string,string])[],empty="すべて")=>`<label>${txt}<select name="${name}">${options(rows,String(f[name]),empty)}</select></label>`
 const check=(name:keyof Filter,txt:string)=>`<label class="check"><input type="checkbox" name="${name}" ${f[name]?"checked":""}>${txt}</label>`
 return `<form id="filters">
 <fieldset><legend>高校・学びたいこと</legend>
 <div class="pair">${select("group","設置者",[["public","県立"],["private","私立"]])}${select("track","課程",trackNames)}
 ${select("region","エリア",[["0","沖縄本島全域"],...groupChoices])}${select("city","高校の所在地",townChoices)}</div>
 ${select("field","興味のある分野",Object.keys(interests),"学科・コースすべて")}
 <p class="hint">学科名から分野を分類しています。私立は県の一覧に載る課程が対象です。</p>
 ${check("available","高校からの入学を募集しない学校を除く")}</fieldset>
 <fieldset id="walkingFilter"><legend>通学にかかる時間</legend>
 ${origin?`<button type="button" class="light origin-setting" data-act="origin">${icon("flag",16)}<span>${safe(origin)} から</span>変更${icon("right",15)}</button>
 ${select("minutes","歩く時間（分速"+pace+"m）",["10","15","20","30","45","60","90"].map(v=>[v,v+"分以内"] as const),"指定しない")}
 <p class="hint">道路上を歩く時間の目安。道路までの移動・校内・信号待ちは含みません。通学ルートで歩く速さを変えられます。</p>`:
 `<button class="light" type="button" data-act="origin">${icon("route",18)}出発地を決めて徒歩時間で探す</button>`}</fieldset>
 <fieldset id="zones"><legend>2027年度の通学区域</legend>
 ${select("town","保護者の住所がある市町村",cities,"選択しない")}
 <div id="zoneSub">${zoneSub(f)}</div>
 ${check("zoneOnly","県立の学区内・県全域・追加区域の候補に絞る")}
 <p class="hint">${zoneCaution} 校区未指定で該当する可能性がある学科は「校区を確認」として残ります。浦添市の港川中は指定校変更可能な地番を除きます。</p>
 ${external(sources.drawing,"県の区域図で確認（PDF）")}</fieldset>
 <fieldset><legend>県立の入試情報</legend>
 <p class="hint">偏差値と内申点は2026年度の参考値です。指定した数値がない学科は検索から外れます。</p>
 <div class="pair">${select("low","偏差値の下限",Array.from({length:33},(_,i)=>String(i+35)),"下限なし")}${select("high","偏差値の上限",Array.from({length:33},(_,i)=>String(i+35)),"上限なし")}</div>
 <label class="score-limit">内申点の目安（上限）
 <input name="grade" type="number" autocomplete="off" min="33" max="165" step="0.5" inputmode="decimal" placeholder="上限なし（33〜165）" value="${safe(f.grade)}"></label>
 ${gradeCalculator(grades)}
 <div class="pair">${select("ratio","調査書：学力検査",["5:5","4.5:5.5","4:6"])}${select("frame","特色選抜の特別枠",[["◎","あり・要チェック"],["○","あり・チェック不要"],["×","なし"]])}</div>
 <p class="hint">選抜の比重・特別枠は2027年度。特別枠への志願時にWeb出願でチェックが必要かを区別しています。</p>
 ${external(sources.ratio,"比重と特別枠の原典（PDF）")}</fieldset>
 <div class="sticky-actions"><button type="button" data-act="clearFilters" class="quiet">条件をクリア</button><button class="primary" type="submit" id="applyFilters"></button></div>
 </form>`
}
export function zoneSub(f:Filter){
 const rows=subdivisions(f.town)
 return rows.length?`<label>小・中学校の通学区域<select name="section">${options([...rows,["other","上記以外"]],f.section,"校区が分からない")}</select></label>`:""
}
export function filterTags(f:Filter){
 const tags:[keyof Filter,string][]=[["group",f.group==="public"?"県立":"私立"],["region",f.region==="0"?"本島":groupChoices.find(g=>g[0]===f.region)?.[1]??""],["city",f.city],["track",f.track],["field",f.field],["low","偏差値"+f.low+"〜"],["high","偏差値〜"+f.high],["grade","内申〜"+f.grade],["ratio","比重 "+f.ratio],["frame",f.frame==="×"?"特別枠なし":"特別枠"+f.frame],["town",f.town+"の学区"],["zoneOnly","区域内候補"],["minutes","徒歩"+f.minutes+"分以内"],["available","高校募集あり"]]
 return tags.filter(([k])=>f[k]).map(([k,v])=>`<button data-act="removeFilter" data-key="${k}">${safe(v)} ${icon("close",13)}</button>`).join("")
}
const placesButton=`<button class="place-lookup" data-act="choosePoint" data-key="to" aria-label="住所・施設名で行き方を検索">${icon("pin",16)}住所・施設</button>`
export function searchHead(f:Filter,saved:boolean){
 return `<section id="finder">
 <div class="panorama ${saved?"my-schools":""}"><span>沖縄県　県立 59校・私立 12校</span><h2>${saved?"保存した高校":"高校を探す"}</h2><button class="wide icon-button" data-act="fold" aria-label="一覧を閉じる">${icon("hide")}</button></div>
 <div class="search-line">
 <label class="search">${icon("search",19)}<input id="search" type="search" autocomplete="off" spellcheck="false" placeholder="高校名・学科" aria-label="高校名・学科・市町村を検索" value="${safe(f.query)}"></label>
 ${placesButton}<button class="filter-button" data-act="filter">${icon("filter",17)}条件<span class="filter-count"></span></button></div>
 <div class="quick"><button data-act="group" data-key="">すべて</button><button data-act="group" data-key="public">県立</button><button data-act="group" data-key="private">私立</button><button data-act="zone">${icon("area",15)}学区</button><button data-act="minutes">${icon("walk",16)}徒歩</button></div>
 <div class="applied"></div>
 </section>
 <div class="count-line"><strong aria-live="polite" id="resultCount"></strong><label class="sort">${icon("sort",15)}<select id="sort" aria-label="並び順">${options([...sortOptions],f.sort)}</select>${icon("down",15)}</label></div>
 <div id="school-list" class="scroll"></div>`
}
export function resultRow(m:Match,f:Filter,metric:number,yes:boolean,compared:string[],i:number) {
 const {school:s,courses:cs}=m
 const zones=f.town?[...new Set(cs.map(c=>zoneLabel[districtState(s.short,c.zone,f.town,f.section)]))].join("・"):""
 const drafted=cs.some(c=>compared.includes(c.id))
 const main=metric===5?(m.time==null?"—":m.time+"分"):range(cs,metric)
 const about=cs.length===1?cs[0].dept:cs.map(c=>c.dept).slice(0,2).join("・")+(cs.length>2?" ほか"+(cs.length-2)+"件":"")
 return `<article class="school-row" data-school="${s.index}">
 <a href="./${pathFor(s)}" data-act="school" data-id="${s.index}" class="open-school">
 <span class="thumb">${thumb(s,i<5)}</span>
 <span class="row-body"><span class="row-sub">${badge(s)} ${s.city}${zones?"　"+zones:""}</span>
 <strong>${safe(s.name)}</strong><small>${safe(about)}</small></span>
 </a>${heart(s,yes)}
 <div class="row-tail">
 ${s.isPrivate&&metric!==5?`<span>${s.admission?safe(s.private!.track):"高校募集なし"}</span>`:`<span>${marks[metric]} <b>${main}</b></span>`}
 ${metric!==5&&m.time!=null?`<span class="onfoot">${icon("walk",14)}${m.time}分</span>`:!s.isPrivate&&metric===0?`<span>一般 <b>${range(cs,2)}</b></span>`:""}
 <button data-act="add" data-id="${s.index}" class="add ${drafted?"in":""}" aria-label="${safe(s.name)}を比較${drafted?"中":""}">${icon(drafted?"check":"plus",14)}比較${drafted?"中":""}</button>
 </div></article>`
}
export function legend(metric:number){
 const [a,b]=limits[metric]
 const unit=["","点","倍","人","%","分"][metric]
 const info=metric===5?"道路を歩く目安":((metric<3?"2026参考":"2027募集")+"・"+(metric===3?"合計":"最高値"))
 return `<label class="metric-select">${icon(metric===5?"walk":"layers",18)}<select id="metric" aria-label="地図に表示する指標">${options(marks.map((m,i)=>[String(i),m] as const),String(metric))}</select>${icon("down",16)}</label>
 <div class="legend-key"><span>${a}</span><i style="background:linear-gradient(90deg,${colorsFor(metric).join(",")})"></i><span>${b}${unit}${metric===5?"+":""}</span></div>
 <button class="metric-help" data-act="metrics">${info} ${icon("info",12)}</button>`
}
export function mobileSearch(f:Filter,total:number){
 const count=activeFilters(f)
 return `<button class="search-tap" data-act="search">${icon("search",20)}<span>${safe(f.query||"高校名・学科")}</span><b>${total}校</b></button>${placesButton}<button class="filter-button" data-act="filter">${icon("filter",18)}条件${count||""}</button>`
}
