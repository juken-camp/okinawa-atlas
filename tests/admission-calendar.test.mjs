import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {gunzipSync} from "node:zlib"
import {admissionUrl,privateGuide,selection} from "../admission.ts"
import {calendarFile,milestones,scheduleAt} from "../calendar.ts"
import {blankFilter,catalog,filterSchools} from "../catalog.ts"
import {directoryTable} from "../directory.ts"
import {includeCampuses} from "../drive/places.ts"
import {detailPage} from "../school-view.ts"
import {sources} from "../sources.ts"
import {dates} from "../support.ts"

const stamp = t=>Date.parse("2027-"+t+"+09:00")
test("県の締切は日本時間。校内提出は別。締切後は日程カードが次の予定を選ぶ",()=>{
 for(const [day,hour,next] of [
  ["01-28",12,"02-01"],["02-02",14,"02-02"],["02-05",16,"02-08"],["02-08",14,"02-15"],["02-16",14,"02-16"],["03-19",14,"03-23"],["03-23",14,"03-25"]]){
   const time=stamp(day+"T"+hour+":00:00")
   const event=milestones.find(m=>m.end==="2027-"+day&&m.closes!==undefined)
   assert.ok(event)
   const before=scheduleAt(time-1),after=scheduleAt(time)
   assert.equal(before.past(event),false)
   assert.equal(before.next,event)
   assert.equal(after.past(event),true)
   assert.equal(after.label(event),"受付終了")
   assert.equal(after.next?.start,"2027-"+next)
   const page=dates(time)
   assert.match(page,/終了した日程/)
   assert.match(page,/受付終了/)
 }
 assert.equal(scheduleAt(stamp("01-20T00:00:00")).next.title,"県外からの入学志願許可願 締切")
 assert.equal(scheduleAt(stamp("03-30T00:00:00")).next,undefined)
})

test("日程表示と個別の終日予定に同じ時刻と例外を載せ、変更の様式を混同しない",()=>{
 const ui=dates(Date.parse("2026-12-29T09:00:00Z"))
 for(const m of milestones) {
  const ics=calendarFile([m]).replaceAll("\r\n ","")
  assert.ok(ics.includes("SEQUENCE:1"))
  assert.ok(ics.includes(sources.entries))
  for(const v of [m.hours,m.conditions,m.note].filter(Boolean)) {
    assert.ok(ics.includes(v),v)
    assert.ok(ui.includes(v),v)
  }
 }
 const event=d=>calendarFile([milestones.find(m=>m.start==="2027-"+d)]).replaceAll("\r\n ","")
 assert.ok(event("01-20").includes(sources.outside))
 assert.match(event("01-18"),/正午まで.*紙で出願/)
 assert.match(event("02-05"),/抽選.*倍率に関係なく/)
 assert.match(event("02-08"),/第二志望.+第6号様式.+不要/)
 assert.match(event("02-15"),/第二志望だけの変更には不要/)
 for(const d of ["03-03","03-04","03-09"])
   assert.match(event(d),/希望届と証明書類.*3月3日9時〜16時、4日9時〜正午/)
 assert.match(event("03-23"),/第11号様式/)
 assert.doesNotMatch(event("03-23"),/第6号様式/)
 assert.match(event("03-29"),/9時 志願校のウェブサイト/)
})

test("エナジックの全日制・通信制で検索・比較・公式の案内先と登校先を分ける",()=>{
 const s=catalog.find(x=>x.slug==="enagic")
 const full=s.courses.find(c=>c.track==="全日制")
 const remote=s.courses.find(c=>c.track==="通信制")
 assert.match(admissionUrl(s,full),/\/admission\/10376\/$/)
 assert.match(privateGuide(s,full).note,/フロンティアコースの募集は見送り/)
 const official="https://www.oshiro.ed.jp/hs/"
 assert.equal(admissionUrl(s,remote),official)
 const center=s.private.correspondence.center
 assert.match(center.address,/南風原町字宮平460-1/)
 const f=blankFilter()
 const rows=filterSchools({...f,query:"那覇学習センター"})
 assert.deepEqual(rows.map(x=>x.courses.map(c=>c.id)),[[remote.id]])
 const dir=directoryTable(rows,f,[],true,false)
 assert.ok(dir.includes(official))
 assert.ok(!dir.includes(admissionUrl(s,full)))
 const detail=detailPage(s,f,false,[],[],"","")
 const section=detail.split('data-course="'+remote.id+'"')[1].split("</section>")[0]
 assert.ok(section.includes(official))
 assert.ok(section.includes(center.address))
 assert.ok(section.includes('data-act="learningCenter"'))
 assert.ok(!section.includes(admissionUrl(s,full)))
 assert.equal(includeCampuses(s.name,[])[0].school,s.index)
 const rowsOSM=JSON.parse(gunzipSync(readFileSync("public/places.bin"))).filter(r=>r[0]===center.building)
 assert.equal(rowsOSM.length,1)
 for(const q of ["那覇学習センター", "なはがくしゅうせんたー",center.name]) {
  const result=includeCampuses(q,[])[0]
  assert.equal(result.name,center.name)
  assert.equal(result.school,undefined)
  assert.deepEqual([result.lon,result.lat],rowsOSM[0].slice(1,3))
 }
})

test("募集要項の科別配点と学校ごとに異なる資格・添付・集合・例外を区別する",()=>{
 const summary=id=>[...selection[id].points,selection[id].note].join(" ")
 for(const id of Object.keys(selection)) {
  if(!/^(maehara|miraikoka|tomiminami|chinen|urako|okiko)-/.test(id))continue
  const t=summary(id)
  const marks=t.match(/(\d+)点(?:満点)?＝([^。]+)/)
  if(marks)assert.equal([...marks[2].matchAll(/\d+/g)].reduce((q,m)=>q+Number(m[0]),0),Number(marks[1]),id)
  if(id.startsWith("miraikoka-"))assert.match(t,/実績が必要/)
  if(id.startsWith("okiko-")){
    assert.match(t,/3年間で計5日以下/)
    assert.match(t,/1月28日正午/)
    assert.match(t,/2月10日13時に体育館集合/)
  }
 }
 assert.match(summary("maehara-sp"),/通常枠2200点、特別枠1600点/)
 assert.match(summary("chinen-f"),/2月17日13時30分に体育館集合.*5回未満.*5日未満/)
 assert.match(summary("okiko-kagaku"),/受検者が1人の場合は面接のみ/)
 assert.match(summary("okiko-seikatsu"),/保育.*食生活/)
 assert.match(summary("urako-design"),/1点持参.*5分以内/)
 assert.match(summary("miraikoka-jd"),/3年次に評定1がなく.*3\.0以上/)
 assert.match(summary("miraikoka-es"),/各学年5日以下/)
 for(const id of ["miraikoka-it","miraikoka-cd"])assert.match(summary(id),/3\.3以上/)
})

test("午前部と夜間部、専攻、出願資格と判定基準の異なる条件を案内する",()=>{
 const text=id=>[...selection[id].points,selection[id].note].join(" ")
 assert.match(text("tomari-am"),/2\.8以上.*3年間の評定に1がない.*必ず1点/)
 assert.match(text("tomari-night"),/2\.5以上.*3年次に評定1がない.*複数可/)
 assert.match(text("kaiho-art-music"),/専攻名・課題曲記入用紙.*各1部.*中学校から郵送/)
 assert.match(text("kaiho-art-art"),/平面作品1点.*折らずに持参.*デッサン120分/)
 assert.match(text("nahakok-k"),/英語を2倍、他4教科を1\.5倍/)
 assert.match(text("nahakok-f"),/5教科の合計を1\.5倍/)
 assert.match(text("koza-f"),/評定1がある場合や3年間の無届欠席が7日以上の場合は、合否判定で慎重に審議/)
 assert.match(text("futenma-f"),/欠席総数は30日以内、無届欠席は計5日以内/)
 for(const id of ["kumejima-en","kumejima-f"])
   assert.match(text(id),/特色選抜詳細版.*3年間の内申点合計80点以上（135点満点）/)
 assert.match(text("itoman-f"),/中学校長が推薦.*特別枠第1号様式をWebと紙の両方で提出/)
})

test("実技のみ別日になる併願・追加書類・調整中の記載を区別する",()=>{
 const text=id=>[...selection[id].points,selection[id].note].join(" ")
 assert.match(text("haebaru-kyodo"),/両方で受ける場合、面接は3月4日.*両方受ける場合も実技は2月18日/)
 assert.match(text("kadena-ca"),/キャリアアップ専用の志願理由書.*志願者副申書も紙で提出/)
 assert.doesNotMatch(text("kadena-dd"),/志願者副申書も紙で提出/)
 assert.match(text("yaeyama-f"),/「調整中」/)
})

test("全校の公表資料の区分と募集枠訂正、学科別の実技、県との日付相違を保つ",()=>{
 const text=id=>[...selection[id].points,selection[id].note].join(" ")
 assert.equal(Object.keys(selection).length,164)
 for(const [id,v] of Object.entries(selection)) {
   assert.equal(v.source,"学校資料",id)
   assert.match(v.url,/^https:\/\//,id)
 }
 assert.match(text("yomitan-f"),/定員320名の25％以内、部活動特別枠は16名以内/)
 assert.doesNotMatch(text("yomitan-f"),/64名/)
 assert.match(text("yomitan-f"),/各学年の無届欠席は5日未満/)
 assert.match(text("shuri-f"),/一般選抜を他校に出願する人のみ面接/)
 assert.match(text("nago-f"),/今回から特色の面接なし.*普通科特別枠のみ2月16日13時/)
 assert.match(text("nago-fr"),/今回から特色の面接なし/)
 assert.doesNotMatch(text("nago-fr"),/体育館集合/)
 assert.match(text("nishihara-kenko"),/実技550.*面接は行わない/)
 assert.match(text("misato-f"),/郵送.*学校へ必着日を確認/)
 for(const id of ["yaeno-af","yaeno-gl","yaeno-fp","yaeno-ls"])
   assert.match(text(id),/県の実施要項でWeb登録は2027年1月18日から1月28日正午まで.*日付が異なる/)
})
