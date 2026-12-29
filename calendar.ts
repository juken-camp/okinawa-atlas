import {sources} from "./sources.ts";

// R9 full-time and part-time schools. Hours belong to the prefectural
// procedure. Keep all-day dates, event identities and the order of the
// school calendar stable, even for applications with a separate deadline.
export type Milestone = {
  start: string;
  end: string;
  title: string;
  note: string;
  group: string;
  hours?: string;
  closes?: number;
  conditions?: string;
  reference?: string;
};
const change = "一般選抜で第一志望を変えられるのは、志願者が定員を超えた学科に出願し、出身中学校等と志願先高校の両校長が認めた場合です。変更できる人数に限りがあり、抽選になることがあります。";
const second = "第二志望（コースは第2希望）だけなら、倍率に関係なく変更・追加・取り消しができます。中学校を通じて志願変更願（第6号様式）を提出してください。";
const retake = "追検査を希望する場合はすぐに中学校へ連絡してください。中学校等を通じて希望届と証明書類を提出します。受付は3月3日9時〜16時、4日9時〜正午です。";
function make(day:string, title:string, note:string, hours?:string,
  options:Partial<Pick<Milestone,"closes"|"conditions"|"reference"|"group"|"end">>={}):Milestone{
  return { group:"出願", ...options, start:"2027-"+day, end:"2027-"+(options.end??day),title,note,hours };
}
export const milestones=[
 make("01-18","Web出願","連携型・特色・一般選抜。中学校の校内締切と登録内容を確認してください。県外・海外の中学校等からは紙で出願します。","登録は1月28日 正午まで",{end:"01-28",closes:12}),
 make("01-20","県外からの入学志願許可願 締切","対象者は教育長の許可が必要です。保護者の住所等によって必要書類が変わります。県外・海外からの出願は一般選抜のみです。","受付は2026年12月1日から",{reference:sources.outside}),
 make("02-01","願書受付","Web登録とは別に、書類を中学校等を通じて提出します。郵送の場合も原則必着です。","2月2日 14時まで",{end:"02-02",closes:14}),
 make("02-02","初回志願状況の発表","県の発表で一般選抜の志願者数と倍率を確認できます。",undefined,{group:"発表"}),
 make("02-05","志願変更の申し出（1日目）","第一志望の変更には条件があります。希望する場合は早めに担任の先生に相談してください。","受付 9時〜16時",{closes:16,conditions:change+" "+second}),
 make("02-08","志願変更の申し出（2日目）","第二志望だけの変更は第6号様式での申し出のみ。願書の取り下げ・再出願は不要です。","受付 9時〜14時",{closes:14,conditions:change+" "+second}),
 make("02-15","願書の取り下げ・再出願","一般選抜で第一志望の変更が認められた人が対象です。第二志望だけの変更には不要です。","15日 9時〜16時 ／ 16日 9時〜14時",{end:"02-16",closes:14}),
 make("02-16","最終志願状況の発表","県が一般選抜の志願変更後の受付状況を発表します。",undefined,{group:"発表"}),
 make("03-03","学力検査 1日目","集合時刻や面接・実技等は志願校の案内を確認してください。","国語 10時 ／ 理科 11時15分 ／ 英語 13時15分",{group:"検査",conditions:retake}),
 make("03-04","学力検査 2日目","追検査の申し出は3月4日 正午まで。受検できない場合はすぐに中学校へ連絡してください。","社会 10時 ／ 数学 11時15分",{group:"検査",conditions:retake}),
 make("03-09","学力検査 追検査","対象者のみ。受検の申し出は3月3日・4日です。集合時刻を事前に確認してください。","1時限目は9時開始",{group:"検査",conditions:retake}),
 make("03-17","合格発表","入学手続きの期限や必要書類は学校ごとに確認しましょう。","9時 志願校のウェブサイト",{group:"発表"}),
 make("03-18","第2次募集 願書受付","募集のある学科と出願資格を確認してください。郵送の場合も原則必着です。","18日 9時〜16時 ／ 19日 9時〜14時",{group:"第2次",end:"03-19",closes:14}),
 make("03-23","第2次募集 志願変更・再出願","この日のみ。第二志望（コースは第2希望）だけの変更は第2次募集志願変更願（第11号様式）での申し出のみです。","受付 9時〜14時",{group:"第2次",closes:14}),
 make("03-25","第2次募集 面接","集合時刻と会場は志願校の案内を確認してください。","午前",{group:"第2次"}),
 make("03-29","第2次募集 合格発表","入学手続きの期限を確認しましょう。","9時 志願校のウェブサイト",{group:"第2次"}),
];
export const todayJST=(now=Date.now())=>new Date(now+9*3600000).toISOString().slice(0,10);
export const dayDelta=(a:string,b:string)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
export function nextEvent(day=todayJST()){
 return milestones.find(m=>m.start===day)??milestones.find(m=>m.end>=day);
}
export function dateJP(day:string){
 const d=new Date(day+"T00:00:00Z");
 return (d.getUTCMonth()+1)+"月"+d.getUTCDate()+"日（"+"日月火水木金土"[d.getUTCDay()]+"）";
}
export function relativeDay(m:Milestone,day=todayJST()){
 if(m.end<day)return "終了";
 if(m.start===day||m.end===day)return m.start===m.end?"今日":m.end===day?"今日まで":"今日から";
 return m.start<day?"期間中":"あと"+dayDelta(m.start,day)+"日";
}
// All-day reminders stay visible through the day of the event. An
// explicitly published filing cut-off, however, can pass before midnight.
export function scheduleAt(now=Date.now()){
 const today=todayJST(now)
 const closed=(m:Milestone) => !!m.closes && m.end===today && now>=Date.parse(m.end+"T"+String(m.closes).padStart(2,"0")+":00:00+09:00")
 const past=(m:Milestone)=>m.end<today||closed(m)
 const label=(m:Milestone)=>closed(m)?"受付終了":relativeDay(m,today)
 // When results and a cut-off fall on the same day, show the filing
 // window first. At the exact deadline the announcement takes over.
 const next=milestones.find(m=>m.end===today&&m.closes!==undefined&&!closed(m))
   ??milestones.find(m=>m.start===today&&!past(m))
   ??milestones.find(m=>!past(m))
 return {today,past,label,next}
}
const icalDate=(d:string)=>d.replaceAll("-","");
function escapeText(s:string){
 return s.replaceAll("\\","\\\\").replaceAll(";","\\;").replaceAll(",","\\,").replace(/\r?\n/g,"\\n");
}
// RFC 5545 folds at 75 octets including the continuation space, without
// bisecting a UTF-8 codepoint. DTEND for all-day events is exclusive.
function fold(text:string){
 let n=0,out="";
 for(const c of text){
  const b=new TextEncoder().encode(c).length;
  if(n+b>75){out+="\r\n ";n=1}
  out+=c;n+=b;
 }
 return out;
}
export function calendarFile(list=milestones){
 const body=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//JUKEN CAMP//Okinawa Admissions 2027//JA","CALSCALE:GREGORIAN"];
 for(const m of list){
  const after=new Date(Date.parse(m.end)+86400000).toISOString().slice(0,10);
  body.push("BEGIN:VEVENT","UID:r9-"+milestones.indexOf(m)+"-"+icalDate(m.start)+"@okinawa-map.jp","DTSTAMP:20261229T190700Z","SEQUENCE:1",
   "DTSTART;VALUE=DATE:"+icalDate(m.start),"DTEND;VALUE=DATE:"+icalDate(after),
   "SUMMARY:"+escapeText("沖縄県立高校｜"+m.title),
   "DESCRIPTION:"+escapeText([m.hours,m.note,m.conditions,"令和9年度 県立全日制・定時制。時刻は日本時間です。中学校の校内締切が優先です。",m.reference??sources.admissions,sources.entries].filter(Boolean).join("\n")),
   "URL:"+(m.reference??sources.entries),"TRANSP:TRANSPARENT","END:VEVENT");
 }
 return [...body,"END:VCALENDAR",""].map(fold).join("\r\n");
}
