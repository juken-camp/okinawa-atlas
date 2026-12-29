import {groupChoices,interests,marks,numberLabel,safe,trackNames,type Course,type Match,type School,type Filter} from "./catalog.ts"
import {icon,labelFor,options,pathFor,thumb,external} from "./ui.ts"
import {districtState,zoneLabel} from "./zones.ts"
import {admissionUrl,privateGuide} from "./admission.ts"
import {capacityNote} from "./school-view.ts"

export function directoryFilters(f:Filter){
 const select=(k:"region"|"field"|"track",label:string,choices:(string|readonly[string,string])[])=>`<label>${label}<select data-field="${k}">${options(choices,f[k],"すべて")}</select></label>`
 return `<div class="direct-filters">
 ${select("region","探すエリア",[["0","沖縄本島全域"],...groupChoices])}
 ${select("track","課程",trackNames)}
 ${select("field","興味のある分野",Object.keys(interests))}
 <button class="light full" data-act="filter">${icon("filter",17)}学区・成績などを指定</button>
 <button class="text-link full" data-act="clearAll">${icon("reset",15)}すべての条件を解除</button>
 </div>`
}
type Entry={c:Course,s:School,t?:number}
const columns=["dev","grades","ratio","quota","cap","near"]
export function courseRows(results:Match[],sort:string,asc:boolean){
 const list=results.flatMap(({school,courses,time})=>courses.map(c=>({s:school,c,t:time})))
 const k=columns.indexOf(sort)
 if(k>=0){
   const value=({c,t}:Entry)=>k===5?t:c.v[k]
   list.sort((a,b)=>{
      const x=value(a),y=value(b)
      if(x==null||y==null)return Number(x==null)-Number(y==null)
      return (asc?1:-1)*(x-y)
   })
 }else if(!asc)list.reverse()
 return list
}
export function directoryTable(results:Match[],f:Filter,selected:string[],asc:boolean,withTime:boolean){
 const rows=courseRows(results,f.sort,asc)
 function column(key:string,name:string,year:string){
   const sorted=key===f.sort
   return `<th scope="col" aria-sort="${sorted?(asc?"ascending":"descending"):"none"}"><button data-act="column" data-key="${key}"><small>${year}</small>${name} ${sorted?(asc?"↑":"↓"):"↕"}</button></th>`
 }
 const keys=withTime?[3,0,1,2,5]:[3,0,1,2,4]
 return `<div class="dir-top"><div><h2>学科・課程一覧</h2><p>${rows.length}件 <span>｜ 列名で並べ替え</span> ・ 4件まで比較</p></div><button class="light" data-act="map">${icon("map",17)}地図で見る</button><button class="primary" data-act="compare">${icon("compare",17)}比較表 ${selected.length||""}</button></div>
  <div class="dir-table" id="directoryBody" tabindex="0" role="region" aria-label="県立と私立の学科・課程一覧">${!rows.length?`<div class="blank"><h3>条件に合う学科がありません</h3><button class="light" data-act="clearAll">すべての条件を解除</button></div>`:`
  <table class="course-directory"><thead><tr>
    ${column("kana","高校名","所在地・設置者")}<th scope="col">学科・課程</th>
    ${keys.map(k=>column(columns[k],k===3?"定員":marks[k],k===5?"目安":k===3||k===4?"2027":"2026")).join("")}
    <th scope="col">比較</th>
  </tr></thead>
  <tbody>${rows.map(({c,s,t})=>{
    const inList=selected.includes(c.id)
    const z=districtState(s.short,c.zone,f.town,f.section)
    return `<tr class="${inList?"chosen-course":""}" data-row="${c.id}">
      <th scope="row"><a href="./${pathFor(s)}" data-act="school" data-id="${s.index}"><span class="thumb">${thumb(s)}</span>
       <span><strong>${safe(s.name)}</strong><small>${s.city} · ${s.isPrivate?"私立":"県立"}</small></span></a></th>
      <td><b>${safe(labelFor(c))}</b><small>${!s.admission?"高校募集なし":s.isPrivate?"学校別に確認":z==="unset"?c.zone+"学区":zoneLabel[z]}</small></td>
      ${s.isPrivate?`<td class="private-note" colspan="${withTime?4:5}">${s.admission?external(admissionUrl(s,c),s.private?.correspondence?privateGuide(s,c)!.label:s.contact.url.includes("pref.okinawa")?"県の学校一覧":"学校の入学案内"):"高校からの一般募集なし"}</td>${withTime?`<td data-label="徒歩時間">${numberLabel(t,5)}</td>`:""}`:keys.map(k=>`<td data-label="${marks[k]}" class="${f.sort===columns[k]?"sorted":""}">${numberLabel(k===5?t:c.v[k],k)}${k===3&&capacityNote(c)?`<span title="${safe(capacityNote(c))}">※</span>`:""}</td>`).join("")}
      <td><button data-act="toggleCourse" data-key="${c.id}" class="dir-compare" aria-pressed="${inList}" aria-label="${safe(s.name+" "+labelFor(c))}を比較">${icon(inList?"check":"plus",18)}</button></td>
    </tr>`
    }).join("")}</tbody></table>`}
  </div>
  <div class="dir-foot"><p>県立の定員・特色上限は2027年度、偏差値・内申点・一般倍率は2026年度の参考値です。<br>※ 併設中学校からの進学者などを含む場合があります。学校ごとの注記をご確認ください。— は未掲載・対象外です。</p><button data-act="metrics" class="text-link">${icon("info",16)}<span>募集は2027年度・成績と倍率は2026年度の参考値</span><strong>数値の見方</strong></button></div>`
}

