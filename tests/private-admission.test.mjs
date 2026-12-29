import test from "node:test"
import assert from "node:assert/strict"
import {execFileSync} from "node:child_process"
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {catalog,blankFilter,filterSchools,safe} from "../catalog.ts"
import {privateAdmissions,privateChecked} from "../private-admissions.ts"
import {admissionDetails,admissionUrl,privateDetails,privateGuide} from "../admission.ts"
import {calendarFile} from "../calendar.ts"
import {comparePage,detailPage} from "../school-view.ts"
import {directoryTable} from "../directory.ts"

const schools=catalog.filter(s=>s.isPrivate)
const courses=schools.flatMap(s=>s.courses)
const course=id=>courses.find(c=>c.id===id)
const html=(id,now=null)=>privateDetails(course(id),now)
const summary=(id,iso)=>html(id,Date.parse(iso)).match(/<summary>(.*?)<\/summary>/)[1]
const filter=blankFilter()
const hosts=new Set([
  "www.okisho.ed.jp","konan-h.ed.jp","my.ebook5.net","www.catholic-okinawa.ed.jp",
  "www.showayakka-jh.ed.jp","www.sendaiikuei.ed.jp","www.oshiro.ed.jp","www.yashima.ac.jp",
  "www.hchs.ed.jp","nnn.ed.jp","mizuho-msc.com","www.pref.okinawa.jp"
])

test("私立12校13課程を案内し、県立の選抜要約やカレンダーとは分離する",()=>{
  assert.equal(schools.length,12)
  assert.equal(courses.length,13)
  assert.deepEqual(Object.keys(privateAdmissions).sort(),courses.map(c=>c.id).sort())
  assert.equal(privateChecked,"2026-12-30")
  const datesByCourse=Object.fromEntries(courses.flatMap(c=>{
    const ds=privateAdmissions[c.id].dates
    return ds?[[c.id,ds.map(d=>d.day.slice(5)+(d.time?"T"+d.time:"")+(d.alternative?"/"+d.alternative.slice(5):""))]]:[]
  }))
  assert.deepEqual(datesByCourse,{
    "okisho-private":["01-10","01-30T12:00","02-02T17:00","02-06"],
    "konan-private":["01-20","02-09","02-10","03-18T12:00","03-20"],
    "catholic-private":["01-05","01-07T17:00","01-09","03-14","03-16T17:00","03-19"],
    "sendaiikuei-private":["02-09T17:00","02-11","03-22T17:00","03-23","03-29T17:00","03-30"],
    "enagic-private":["01-22","02-05","02-26"],
    "yashima-correspondence":["04-30"],
    "n-correspondence":["01-05","01-16/01-17","02-09","02-20/02-21"],
    "mizuho-correspondence":["01-08","01-16/01-17","02-05","02-13/02-14"]
  })
  const calendar=calendarFile()
  for(const s of catalog)for(const c of s.courses){
    if(!s.isPrivate){assert.equal(privateDetails(c,null),"");continue}
    const body=html(c.id)
    assert.ok(body.includes('data-private-guide="'+c.id+'"'))
    assert.ok(body.includes("2026/12/30（日本時間）"))
    assert.doesNotMatch(body,/受付中|募集中|本日|次の締切|特色選抜|data-guide=/)
    assert.equal(admissionDetails(c),"")
    assert.ok(!calendar.includes(s.name))
    const {sources=[],dates=[]}=privateAdmissions[c.id]
    assert.equal(body.includes("2027年度"),dates.length>0)
    let previous=""
    for(const d of dates){
      assert.ok(d.day>previous)
      for(const day of [d.day,d.alternative].filter(Boolean)){
        assert.match(day,/^2027-\d\d-\d\d$/)
        assert.equal(new Date(day).toISOString().slice(0,10),day)
      }
      if(d.alternative)assert.ok(d.alternative>d.day&&!d.time)
      if(d.time)assert.match(d.time,/^(12|17):00$/)
      previous=d.alternative||d.day
    }
    const center=c.track==="通信制"&&s.private.correspondence?.center
    for(const link of [admissionUrl(s,c),...sources.map(a=>a.url),...(center?[center.url]:[])]){
      const url=new URL(link)
      assert.equal(url.protocol,"https:")
      assert.ok(hosts.has(url.hostname),link)
      assert.equal(url.username+url.password+url.port,"")
      assert.doesNotMatch(url.pathname,/login|apply|register|result|form\.php/i)
    }
    for(const a of sources){
      assert.ok(body.includes('href="'+safe(a.url)+'" target="_blank" rel="noopener noreferrer"'),a.url)
      if(a.published)assert.ok(body.includes(safe(a.published)))
    }
  }
})

test("日本時間の日付境界、正午、17時、試験の候補日と年度経過を区別する",()=>{
  const catholic="catholic-private", okisho="okisho-private", n="n-correspondence"
  assert.match(summary(catholic,"2027-01-05T14:59:59Z"),/1月5日.*前期 Web・検定料/)
  assert.match(summary(catholic,"2027-01-05T15:00:00Z"),/1月7日.*17時.*調査書/)
  assert.match(summary(catholic,"2027-01-07T07:59:59Z"),/1月7日.*17時/)
  assert.match(summary(catholic,"2027-01-07T08:00:00Z"),/1月9日.*前期 試験/)
  assert.match(summary(okisho,"2027-01-30T02:59:59Z"),/1月30日.*正午/)
  assert.match(summary(okisho,"2027-01-30T03:00:00Z"),/2月2日.*17時.*再受験/)
  assert.match(summary(n,"2027-01-17T14:59:59Z"),/1月16日.*1月17日.*のいずれか/)
  assert.match(summary(n,"2027-01-17T15:00:00Z"),/2月9日.*第4期/)
  for(const c of courses){
    const d=privateAdmissions[c.id].dates
    if(!d)continue
    const past=html(c.id,Date.parse("2028-01-01"))
    assert.match(past,/掲載日程はすべて過ぎています/)
    assert.ok(past.includes("過ぎた日程（"+d.length+"件）"))
    assert.doesNotMatch(html(c.id),/過ぎています|過ぎた日程/)
  }
})

test("全日制の区分、出願条件、期日、試験会場と資料間の不一致を明示する",()=>{
  assert.match(html("okisho-private"),/宮古・石垣.*一般B.*5教科評定4\.0.*前回の受験票.*2日必着.*面接済み.*パイオニアβ/s)
  for(const p of ["03","04","05"])assert.ok(html("okisho-private").includes("/sr_"+p+"_2027.pdf"))
  assert.match(html("konan-private"),/書類の持参は16時30分.*1月20日.*簡易書留.*総合進学は専願のみ.*30日以上/s)
  assert.match(html("catholic-private"),/1月5日.*1月6日は10～17時.*1月9日.*3月14日.*3月16日.*内部推薦者/s)
  assert.match(html("sendaiikuei-private"),/年と曜日が一致しません.*2月9日.*学校説明会と個別相談会.*栄光校舎.*UP3・4.*不要/s)
  assert.match(html("showayakka-private"),/高校入試はありません.*高3を除き.*空き/)
  assert.equal(schools.find(s=>s.slug==="showayakka").admission,false)
})

test("通信制で全日制の募集日や転入期限を案内しない",()=>{
  assert.match(html("enagic-private"),/2026年10月30日掲載.*第2回総合型用.*1月22日.*実技.*フロンティア募集見送り.*2026年10月21日/s)
  assert.doesNotMatch(html("enagic-correspondence"),/1月22日|2月5日|フロンティア|enagicsports-hs/)
  assert.match(html("enagic-correspondence"),/通信制.*転学照会.*新入学の出願期間/s)
  assert.match(html("n-correspondence"),/第3期.*第4期.*第5・6期は転入学のみ.*沖縄伊計.*2026年10月発行 第2版/s)
  assert.match(html("mizuho-correspondence"),/個別相談.*1月8日.*2月5日.*簡易書留.*第7期以降/s)
  assert.match(html("human-correspondence"),/持参.*郵送は5日前/)
  assert.match(html("yashima-correspondence"),/4月30日.*書類必着/)
  for(const id of ["tsukuba-correspondence","okinawachuo-correspondence"]){
    assert.match(html(id),/県の一覧ページは2026年10月26日更新.*学校へ確認/s)
    assert.doesNotMatch(html(id),/2027年度|締切日|必着/)
  }
})

test("学校詳細・一覧・比較で出願先を統一し、エナジックは課程で案内を分ける",()=>{
  const travel={walks:new Map(),routes:{rail:new Map(),bus:new Map()},pending:new Set(),pace:80,noSteps:false,status:""}
  const table=directoryTable(filterSchools(filter),filter,[],true,false)
  for(const s of schools){
    const page=detailPage(s,filter,false,[],[],"","")
    for(const c of s.courses){
      const url=admissionUrl(s,c), label=privateGuide(s,c).label
      if(s.slug==="enagic"){
        if(c.track==="通信制")assert.equal(url,"https://www.oshiro.ed.jp/hs/")
        else assert.equal(url,"https://www.oshiro.ed.jp/enagicsports-hs/admission/10376/")
      }
      const row=table.split('data-row="'+c.id+'"')[1].split("</tr>")[0]
      const card=page.split('data-course="'+c.id+'"')[1].split("</section>")[0]
      assert.ok(card.includes('data-private-guide="'+c.id+'"'))
      assert.ok(card.includes(safe(privateGuide(s,c).note)),c.id)
      const center=s.private.correspondence?.center
      if(center){
        if(c.track==="通信制"){
          assert.ok(card.includes(center.address)&&card.includes(center.floor))
          assert.equal(card.split('href="'+center.url+'"').length,2)
          assert.match(card,/data-act="learningCenter"/)
          assert.doesNotMatch(card,/アスリート|フロンティア|enagicsports-hs/)
        }else{
          assert.match(card,/アスリート.*フロンティアコースの募集は見送り/s)
          assert.doesNotMatch(card,/学習センター|learningCenter|oshiro\.ed\.jp\/hs\//)
        }
      }
      for(const text of [card,comparePage([c.id],filter,travel,"study"),...(s.admission?[row]:[])]){
        assert.ok(text.includes('href="'+safe(url)+'" target="_blank" rel="noopener noreferrer"'),c.id)
        if(text!==row||s.private.correspondence)assert.ok(text.includes(safe(label)),c.id)
      }
      if(!s.admission)assert.match(row,/高校からの一般募集なし/)
    }
  }
})

test("静的71校は絶対日付で出力し、全課程の公式URLと13件の案内を保持する",t=>{
  const cwd=mkdtempSync(join(tmpdir(),"private-pages-"))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  mkdirSync(join(cwd,"dist"))
  writeFileSync(join(cwd,"dist/index.html"),'<head><title>test</title><script></script></head><main id="fallback"></main>')
  execFileSync(process.execPath,[fileURLToPath(new URL("../generate.mjs",import.meta.url)),"--pages"],{cwd})
  let count=0
  for(const s of catalog){
    const page=readFileSync(join(cwd,"dist","school",s.slug,"index.html"),"utf8")
    assert.equal((page.match(/data-private-guide=/g)||[]).length,s.isPrivate?s.courses.length:0)
    assert.equal((page.match(/<h3>/g)||[]).length,s.courses.length)
    const center=s.private?.correspondence?.center
    if(center){
      assert.ok(page.includes(center.address)&&page.includes(center.floor))
      assert.equal(page.split('href="'+center.url+'"').length,2)
    }
    for(const [i,c] of s.courses.entries()){
      const section=page.split("<section>")[i+1].split("</section>")[0]
      assert.ok(section.includes('href="'+safe(admissionUrl(s,c))+'"'),c.id)
      if(s.isPrivate){
        assert.ok(section.includes(html(c.id)))
        assert.ok(section.includes(safe(privateGuide(s,c).note)))
        assert.ok(section.includes(safe(privateGuide(s,c).label)))
        for(const a of section.matchAll(/<a href="([^"]+)"([^>]*)>/g)){
          assert.match(a[1],/^https:\/\//)
          assert.match(a[2],/rel="noopener noreferrer"/)
        }
        if(c.id==="enagic-correspondence")assert.doesNotMatch(section,/アスリート|フロンティア|enagicsports-hs/)
        count++
      }
    }
  }
  assert.equal(count,13)
})
