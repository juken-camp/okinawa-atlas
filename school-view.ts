import {siteOf} from "./sites.ts"
import type {Goal} from "./arrival.ts"
import {walkStart} from "./arrival-view.ts"
import {assistance} from "./aid.ts"
import {admissionDetails,admissionUrl} from "./admission.ts"
import {safe,catalog,frameText,numberLabel,maxAdmission,type Course,type School,type Filter} from "./catalog.ts"
import {sources} from "./sources.ts"
import {badge,bookUrl,dateCard,external,heart,icon,labelFor,model,options,pathFor,thumb} from "./ui.ts"
import {districtState,exceptions,zoneCaution,zoneLabel} from "./zones.ts"
import {photoCover} from "./photos.ts"
import {meters,walkingTime,type Summary} from "./commute.ts"
import type {Trip} from "./transit.ts"
export const coursesById=new Map(catalog.flatMap(s=>s.courses.map(c=>[c.id,{s,c}] as const)))
export const academicNote="偏差値・内申点はJUKEN CAMPの目安で、合格を保証する数値ではありません。倍率は志願倍率です。— は未掲載・対象外。"
export const datesNote="県立は2027年度（令和9年度）の募集情報、2026年度の参考値を掲載しています。私立の入学方法や日程は各校の案内をご覧ください。"
const previous=(n:number|null)=>n==null?"—":n.toFixed(2)+"倍"
const zone=(c:Course,s:School,f:Filter)=>{
 const state=districtState(s.short,c.zone,f.town,f.section)
 return state==="private"?"学校別":c.zone?c.zone+"学区"+(state==="unset"?"":"・"+zoneLabel[state]):"県全域"
}
export function capacityNote(c:Course){
 const m=maxAdmission(c.id)
 if(m)return "併設中学校からの入学予定者（約"+m+"人）を含む定員です。"
 if(c.other&&c.zone!=="private")return "転入学・編入学を含む募集人数です。"
 return ""
}
function course(s:School,c:Course,f:Filter,checked:boolean,match:boolean){
 const stat=(label:string,n:number|null,k:number)=>`<div><dt>${label}</dt><dd>${numberLabel(n,k)}</dd></div>`
 const note=capacityNote(c)
 const add=exceptions(s.short)
 const target=`<button data-act="toggleCourse" data-key="${c.id}" class="add ${checked?"in":""}" aria-pressed="${checked}" aria-label="${safe(labelFor(c))}を比較${checked?"から外す":"に追加"}">${icon(checked?"check":"plus",16)}比較${checked?"中":""}</button>`
 return `<section class="course ${match?"matching":""}" data-course="${c.id}">
 <div class="between"><div>${match?'<b class="fit">検索条件に一致</b>':""}${!c.other?`<small>${c.track}</small>`:""}<h4>${safe(c.dept)}</h4></div>${target}</div>
 ${s.isPrivate?`<p>${safe(s.private!.note)}</p>${c.track==="通信制"?'<p class="hint">本校の所在地を表示しています。実際の登校先・日数はコースや学習拠点によって異なります。</p>':""}
 ${external(s.private!.url,s.private!.label)}`:`
 <p class="zone-line">${icon("area",16)}${zone(c,s,f)}${c.zone?'<button data-act="zone">学区を確認</button>':""}</p>
 ${c.zone&&add?`<p class="hint">追加区域　${safe(add)}</p>`:""}
 <h5>2027年度の募集</h5>
 <dl class="numbers">${stat("募集定員",c.v[3],3)}
 ${!c.other?stat("特色上限",c.v[4],4)+`<div><dt>調査書：学力</dt><dd>${c.ratio}</dd></div>`:""}</dl>
 ${note?`<p class="warn">${note}</p>`:""}
 ${c.other?external(sources.remote,"通信制の実施要項（PDF）"):`
 <p class="hint">${frameText(c)}。特色上限は特別枠を含みます。</p>
 ${admissionDetails(c)}
 <h5>2026年度の参考</h5><dl class="numbers prev">${stat("偏差値",c.v[0],0)}${stat("内申点",c.v[1],1)}${stat("一般倍率",c.v[2],2)}</dl>
 <details><summary>倍率の推移と特色選抜</summary>
 <p>一般　2025年度 ${previous(c.general25)} → 2026年度 ${previous(c.v[2])}</p><p>特色選抜　2026年度 ${previous(c.special)}</p></details>
 ${external(bookUrl(s,c),"学校別データブックで詳しく見る")}`}`}
 </section>`
}
export function detailPage(s:School,f:Filter,saved:boolean,compared:string[],match:string[],memo:string,origin:string,time?:number){
 const contact=s.contact
 return `<div class="section-head"><button data-act="back" class="quiet">${icon("left",18)}戻る</button><div class="inline">
 <button data-act="schoolMap" class="light">${icon("pin",17)}地図で見る</button>
 <button data-act="shareSchool" class="icon-button" aria-label="高校を共有">${icon("share",19)}</button></div></div>
 <div class="scroll school-body">
 <div class="school-cover ${s.photo?"photographed":""}">${s.photo?photoCover(s.short):model(s.index)}</div>
 <div class="school-info">
 <div class="between"><div>${badge(s)} <span class="subtle">${s.city}　${s.courses.length}学科・課程</span></div>${heart(s,saved,true)}</div>
 <h2 tabindex="-1">${safe(s.name)}</h2>
 <p class="address">${icon("pin",16)}<span>〒${contact.postal} ${safe(s.address)}</span><button class="icon-button" data-act="copyAddress" aria-label="住所をコピー">${icon("copy",16)}</button></p>
 <div class="inline contact"><a href="tel:${contact.phone}">${icon("phone",16)}${contact.phone}</a>${external(contact.url,contact.url.includes("pref.okinawa")?"県の一覧":s.isPrivate?s.private!.label:"学校サイト")}${!s.isPrivate&&s.courses.every(c=>admissionUrl(s,c)===admissionUrl(s,s.courses[0]))?external(admissionUrl(s,s.courses[0]),"入試情報"):""}</div>
 ${s.isPrivate&&contact.exam?external(contact.exam,"高校の入試案内","light full"):""}
 ${!s.admission?'<p class="warn">高校からの一般募集はありません。</p>':""}
 <button data-act="routeSchool" class="primary full">${icon("route")}${origin&&time!=null?"徒歩 約"+time+"分・通学路を見る":"この高校への通学ルート"} ${icon("right",17)}</button>
 <button data-act="campus" class="site-link full">${icon("layers",18)}${siteOf(s)?.gates.length?"校地と入口を地図で確認":siteOf(s)?.kind==="校地"||siteOf(s)?.kind==="共用校地"?"校地と周辺道路を確認":"学校周辺を拡大して見る"}${icon("right",16)}</button>
 <div id="nearby"></div>
 ${assistance(s.isPrivate)}
 ${s.guide?`<section class="guide">
 <h3>${icon("book",17)}この学校で学べること</h3>
 <p>${safe(s.guide)}</p>
 <small>${external(bookUrl(s),"学校別データブックで詳しく見る")}</small></section>`:""}
 <div class="between section-title"><h3>学科・入試情報</h3>${s.isPrivate?"":'<button class="text-link" data-act="metrics">数値の見方</button>'}</div>
 ${!s.isPrivate?`<p class="hint">${academicNote}</p>`:""}
 ${[...s.courses].sort((a,b)=>Number(match.includes(b.id))-Number(match.includes(a.id))).map(c=>course(s,c,f,compared.includes(c.id),match.length>0&&match.length<s.courses.length&&match.includes(c.id))).join("")}
 ${!s.isPrivate?`<div class="links">${external(sources.ratio,"県の募集割合・選抜比重（PDF）")}${external(sources.entries,"県の入試実施要項")}</div>${dateCard()}`:""}
 <details class="enrollment"><summary>課程ごとの在籍人数（2026年度）</summary>${Object.entries(contact.enrollment).map(([k,v])=>`<p>${k}　${v.toLocaleString("ja-JP")}人</p>`).join("")}
 <p class="hint">県の学校一覧による全学年の在籍者数。通信制は県外の在籍者を含むことがあります。実際の募集人数とは異なります。</p>
 ${external(sources.contacts,"県の学校一覧（PDF）")}</details>
 <label class="memo">${icon("notes",17)}自分用メモ<textarea maxlength="800" id="schoolMemo" placeholder="説明会で聞きたいこと、通学時の注意など">${safe(memo)}</textarea></label>
 <p class="hint" id="memoState">入力すると、この端末に保存します。共有リンクや印刷に含めません。</p>
 <button data-act="back" class="light full">${icon("left",17)}戻る</button>
 </div></div>`
}
export const maxCompare=4
export function chooser(added:string[],rows:School[]){
 return `<label class="search chooser">${icon("search")}<input id="compareFind" type="search" placeholder="高校名・学科を検索" aria-label="比較する高校を検索"></label>
 <div id="chooseList">${rows.map(s=>`<section class="choice" data-index="${s.index}"><h3>${badge(s)} ${safe(s.name)}</h3>${s.courses.map(c=>`<button data-act="toggleCourse" data-key="${c.id}" aria-pressed="${added.includes(c.id)}">${icon(added.includes(c.id)?"checkBox":"box",20)}${safe(labelFor(c))}</button>`).join("")}</section>`).join("")}</div>
 <div class="sticky-actions"><button class="light" data-act="close">閉じる</button><button class="primary" data-act="compare">比較表へ（<span id="chosenCount">${added.length}</span>）</button></div>`
}
export function comparePage(ids:string[],filter:Filter,walks:Map<number,Summary>,trains:Map<number,Trip|null>,pace:number,hasOrigin:boolean,goal?:Goal){
 const rows=ids.flatMap(id=>coursesById.get(id)??[])
 if(!rows.length)return `<div class="blank spacious">${icon("compare",42)}<h3>気になる学科を並べて比較</h3><p>同じ高校の別の学科も選べます。<br>最大4件まで入試・通学の違いを確認できます。</p><button class="primary" data-act="choose">${icon("plus",18)}学科を選ぶ</button></div>`
 type Row=typeof rows[number]
 const trow=(key:string,fn:(a:Row)=>string)=>`<tr><th scope="row">${key}</th>${rows.map(a=>`<td>${fn(a)}</td>`).join("")}</tr>`
 const band=(v:string)=>`<tr class="band"><th colspan="${ids.length+1}">${v}</th></tr>`
 const number=(k:number)=>({c}:Row)=>numberLabel(c.v[k],k)
 const time=({s}:Row)=>{const w=walks.get(s.index);return w?walkingTime(w.length,pace)+"分": "—"}
 const hasRail=rows.some(({s})=>trains.get(s.index))
 return `<div class="compare-bar"><span>選択中 <b>${rows.length}</b> / 4</span>
 <button data-act="choose" class="light">${icon("plus",16)}学科を編集</button>
 <button data-act="shareCompare" class="light">${icon("share",16)}共有</button>
 <button data-act="print" class="light">${icon("print",16)}印刷</button></div>
 <p class="hint">共有するのは高校と学科のみです。印刷には所要時間と学区の結果も入ります。</p>
 ${ids.length>2?'<div class="swipe-hint narrow">← 表を左右に動かせます →</div>':""}
 <div class="table-wrap" tabindex="0" aria-label="学科別比較表。左右にスクロールできます"><table class="compare-table">
 <thead><tr><th>高校・学科</th>${rows.map(({s,c})=>`<th scope="col"><button class="discard" data-act="toggleCourse" data-key="${c.id}" aria-label="${safe(s.name+labelFor(c))}を比較から削除">${icon("close",15)}</button>
 <a data-act="school" data-id="${s.index}" href="./${pathFor(s)}">${safe(s.name)}</a><small>${safe(labelFor(c))}</small></th>`).join("")}</tr></thead>
 <tbody>${trow("所在地",({s})=>s.city)}${trow("設置・課程",({s,c})=>(s.isPrivate?"私立":"県立")+"・"+c.track)}
 ${band("2027年度の募集・選抜")}
 ${trow("通学区域",({c,s})=>zone(c,s,filter))}
 ${trow("募集定員",({c,s})=>!s.admission?"高校募集なし":numberLabel(c.v[3],3)+(capacityNote(c)?" ※":""))}
 ${trow("調査書：学力",({c})=>c.ratio||"—")}
 ${trow("特色上限",number(4))}${trow("特別枠",({c})=>c.frame==="◎"?"あり・要チェック":c.frame==="○"?"あり・チェック不要":c.frame==="×"?"なし":"—")}
 ${band("2026年度の参考・倍率の推移")}
 ${trow("偏差値",number(0))}${trow("内申点",number(1))}${trow("一般倍率",number(2))}
 ${trow("一般 2025",({c})=>previous(c.general25))}${trow("特色倍率",({c})=>previous(c.special))}
 ${hasOrigin?band("通学の目安・徒歩 分速"+pace+"m")+trow("徒歩時間",time)+
 (goal?.time?trow(`徒歩で出発<small>${safe(goal.time)}の${goal.early}分前着</small>`,({s})=>{
   const w=walks.get(s.index)
   return w?"<b>"+walkStart(goal,w.length,pace)+"</b>":"—"
 }):"")+(rows.some(({s})=>walks.get(s.index)?.adjusted)?trow("学校側の位置",({s})=>!walks.has(s.index)?"—":walks.get(s.index)?.adjusted?"指定点":"代表点"):"")+trow("道路距離",({s})=>{const x=walks.get(s.index);return x?meters(x.length):"—"})+trow("登り（推定）",({s})=>{const h=walks.get(s.index);return h?.observedGain==null?"—":h.observedGain+" m"+(h.known?"":"（一部）")})+trow("階段の記録",({s})=>{const x=walks.get(s.index);return x?x.flights+"か所":"—"})+(hasRail?trow("ゆいレール併用",({s})=>{const t=trains.get(s.index);return t?.fare?walkingTime(t.legs[0].length,pace)+t.fare[1]+walkingTime(t.legs[2].length,pace)+"分":"—"})+trow("通学定期（月）",({s})=>{const t=trains.get(s.index);return t?.fare?t.fare[2].toLocaleString("ja-JP")+"円":"—"}):""):""}
 ${trow("問い合わせ",({s})=>`<a href="tel:${s.contact.phone}">${s.contact.phone}</a>`)}
 <tr class="no-print"><th scope="row">公式情報</th>${rows.map(({s,c})=>`<td>${external(admissionUrl(s,c),"入試情報")}</td>`).join("")}</tr>
 <tr class="only-print"><th scope="row">学校の住所</th>${rows.map(({s})=>`<td>${safe(s.address.replace(/^沖縄県/,""))}</td>`).join("")}</tr>
 </tbody></table></div>
 <div class="comparison-notes">
 ${rows.some(({c})=>c.frame==="◎"||c.frame==="○")?"<p>特別枠は、志願時にWeb出願でチェックが必要かを表示しています。</p>":""}
 ${rows.some(({c})=>capacityNote(c))?"<p>※ "+rows.filter(({c})=>capacityNote(c)).map(({s,c})=>s.name+" "+capacityNote(c)).join("　")+"</p>":""}
 <p>${academicNote} 募集定員や倍率は今回の募集学科単位です。${filter.town?"学区は保護者の住む地域に基づく参考表示です。":""}</p>
 ${hasOrigin?'<p>徒歩の集計は道路距離12kmまで。校内移動・道路までの区間・信号待ち・列車待ち等は含みません。登りは地表の推定です。階段の記録には漏れがあります。</p>':""}
 </div>
 <div class="row-actions no-print"><button data-act="origin" class="light">${icon("route",17)}${hasOrigin?"出発地を変更":"通学も比較"}</button>${hasOrigin?'<button data-act="compareRail" class="light">'+icon("rail",17)+'ゆいレールも調べる</button>':""}<button data-act="zone" class="light">${icon("area",17)}学区を確認</button></div>
 <details class="code-share no-print">
 <summary>スマホで読み取る二次元コード</summary>
 <p class="hint">この比較表を別の端末で開けます。出発地・メモ・検索条件は含みません。</p><div class="code-box"></div>
 </details>`
}
