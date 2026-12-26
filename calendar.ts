import {sources} from "./sources.ts";

export type Milestone = {start:string; end:string; title:string; note:string; group:string};
function make(day:string, title:string, note:string, group="出願", last=day):Milestone{
 return {start:"2027-"+day,end:"2027-"+last,title,note,group};
}
// Official dates for the public full-time and part-time process, not a
// school's internal deadline. The two discontinuous pairs are separate.
export const milestones=[
 make("01-18","Web出願","連携型・特色・一般選抜。中学校から指定された提出期限と入力内容を確認しましょう。","出願","01-28"),
 make("01-20","県外からの入学志願許可願 締切","対象者のみ。県外・海外からの出願手続きを先に確認してください。"),
 make("02-01","願書受付","連携型・特色・一般選抜。Web出願とは別に中学校を通した書類提出があります。","出願","02-02"),
 make("02-02","初回志願状況の発表","一般選抜の志願状況を県の発表で確認できます。","発表"),
 make("02-05","志願変更の申し出（1日目）","一般選抜。担任の先生に早めに相談しましょう。"),
 make("02-08","志願変更の申し出（2日目）","一般選抜。申し出後に書類の取り下げ・再出願が必要です。"),
 make("02-15","志願変更の取り下げ・再出願","一般選抜。手続きの時刻は中学校に確認してください。","出願","02-16"),
 make("02-16","最終志願状況の発表","一般選抜の最終志願状況が発表されます。","発表"),
 make("03-03","学力検査 1日目","国語・理科・英語。面接、実技等や集合時間は志願校の募集要項を確認してください。","検査"),
 make("03-04","学力検査 2日目","社会・数学。面接や学校独自の検査は志願校の案内に従ってください。","検査"),
 make("03-09","学力検査 追検査","対象者のみ。受検できない場合はすぐに中学校へ連絡し、必要な手続きを確認してください。","検査"),
 make("03-17","合格発表","発表方法、入学手続きと提出書類の期限は学校ごとに確認しましょう。","発表"),
 make("03-18","第2次募集 願書受付","募集のある学科と出願資格を確認してください。","第2次","03-19"),
 make("03-23","第2次募集 志願変更・再出願","変更はこの日のみ。中学校で手続きを確認してください。","第2次"),
 make("03-25","第2次募集 面接","午前。集合時刻と会場は志願校の案内を確認してください。","第2次"),
 make("03-29","第2次募集 合格発表","入学手続きの期限を確認しましょう。","第2次"),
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
  body.push("BEGIN:VEVENT","UID:r9-"+milestones.indexOf(m)+"-"+icalDate(m.start)+"@okinawa-map.jp","DTSTAMP:20261226T192200Z",
   "DTSTART;VALUE=DATE:"+icalDate(m.start),"DTEND;VALUE=DATE:"+icalDate(after),
   "SUMMARY:"+escapeText("沖縄県立高校｜"+m.title),
   "DESCRIPTION:"+escapeText("令和9年度 全日制・定時制。一部の対象者向け日程を含みます。中学校の校内締切が優先です。\n"+m.note+"\n"+sources.entries),
   "URL:"+sources.entries,"TRANSP:TRANSPARENT","END:VEVENT");
 }
 return [...body,"END:VCALENDAR",""].map(fold).join("\r\n");
}
