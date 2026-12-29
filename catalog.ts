import schools from "./schools.json" with {type:"json"};
import programs from "./programs.json" with {type:"json"};
import directory from "./contacts.json" with {type:"json"};
import guides from "./school-guides.json" with {type:"json"};
import photos from "./photos.json" with {type:"json"};
import {mainlandArea, regions, navigation} from "./regions.ts";
import {districtState,zoneOf} from "./zones.ts";

export const normal=(s:string)=>s.normalize("NFKC").toLowerCase().replaceAll("高等学校","高校").replaceAll("ヶ","ケ").replaceAll("髙","高").replace(/[\u30a1-\u30f6]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/[\s・（）()／/]/g,"");
export const safe=(s:string|number)=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export const islandNames=["沖縄本島","久米島","宮古地域","石垣島"];
export const trackNames=["全日制","定時制","通信制"];
export const interests:Record<string,RegExp>={
 "普通科":/^普通科/,
 "理数・探究":/理数|文理|探究|フロンティア/,
 "国際・語学":/国際|英語/,
 "商業・観光":/ビジネス|企業システム|地域産業|観光|商業|オフィス|流通|国際経済/,
 "情報・IT":/情報|IT|デジタル|コンピュータ|マルチメディア/,
 "工業・建築":/工業|機械|工学|建築|土木|電気|電子|設備|自動車|インテリア/,
 "農業・水産":/自然環境|生物|農業|農林|アグリ|資源|造園|園芸|海洋|海事|グリーン|環境創造/,
 "食・生活":/調理|生活|食料生産|食品|フード|食と環境|服飾|ライフ/,
 "福祉・保育":/福祉|保育/,
 "芸術・デザイン":/芸術|音楽|美術|デザイン|アーツ|アート|染織|郷土文化/,
 "スポーツ":/スポーツ|体育|健康/,
 "総合学科":/^総合学科/,
};
const aliases:Record<string,string>={
 沖縄尚学:"沖尚",昭和薬科大学附属:"昭和薬科 薬科", 美来工科:"未来工科", 那覇国際:"那覇国 那覇国際 なはこく",那覇商業:"那覇商",沖縄工業:"沖工",那覇工業:"那覇工",浦添工業:"浦工",浦添商業:"浦商",北部農林:"北農",中部農林:"中農",南部農林:"南農",八重山商工:"八商工",コザ:"こざ",N:"エヌ",豊見城:"とみぐすく",豊見城南:"とみぐすくみなみ", 沖縄中央:"伊良部島",
};
type Contact={slug:string;kana:string;phone:string;postal:string;url:string;exam?:string;enrollment:Record<string,number>};
export type Course={id:string;dept:string;track:string;v:(number|null)[];special:number|null;no?:number;subject:string;general25:number|null;ratio:string;frame:string;zone:string;fields:string[];lookup:string;other:boolean};
const enroll:Record<string,number>={泊:250,宜野湾:80};
const photoIndex=new Map(photos.map(p=>[p.school,p]));
export const catalog=schools.map((s,index)=>{
 const contact:Contact=directory[s.name as keyof typeof directory];
 const isPrivate=!!s.private;
 const name=s.name+(s.name.endsWith("学院")?"":"高校");
 const island=s.lon>127?0:s.lon>126?1:s.lon>125?2:3;
 const region=island||mainlandArea(s.address);
 const city=s.address.replace(/^沖縄県(?:.*?郡)?/,"").match(/^.+?[市町村]/)?.[0]??"";
 const admission=!s.private?.note.startsWith("高校入試なし");
 const base=normal([name,(isPrivate?"私立":"沖縄県立")+name,contact.kana+"こうこう",s.address,aliases[s.name]??"",islandNames[island],regions[region],isPrivate?"私立":"県立 公立",contact.slug.length>1?contact.slug:""].join(" "));
 const courses:Course[]=s.courses.map(c=>{
   const info=programs[c.id as keyof typeof programs];
   const zone=zoneOf(s.name,c.id,info.track,info.subject);
   const fields=Object.keys(interests).filter(k=>interests[k].test(c.dept));
   const lookup=base+normal([c.dept,info.track,info.course??"",info.subject,...fields,zone?zone+"学区":"県全域"].join(" "));
   return {...c,...info,zone,fields,lookup,other:false};
 });
 for(const track of s.private?s.private.track.split("・"):enroll[s.name]?["通信制"]:[]){
    const remote=track.includes("通信");
    const dept="普通科（"+track+"）";
    const center=remote?s.private?.correspondence?.center:undefined;
    const branch=center?[center.name,center.kana,center.address,center.building].join(" "):"";
    courses.push({id:contact.slug+(remote?"-correspondence":"-private"),dept,track:remote?"通信制":track,subject:"普通科",zone:isPrivate?"private":"",v:[null,null,null,enroll[s.name]??null,null],general25:null,special:null,frame:"",ratio:"",fields:["普通科"],lookup:base+normal(dept+branch+(isPrivate?"":"県全域")),other:true});
 }
 const photo=photoIndex.get(s.name);
 const guide=guides[s.name as keyof typeof guides]||"";
 return {...s,index,guide,short:s.name,name,contact,isPrivate,admission,region,city,island,photo,courses,slug:contact.slug};
});
export type School=(typeof catalog)[number];
export const bySlug=(slug:string)=>catalog.find(s=>s.slug===slug);
export const collate=new Intl.Collator("ja");
export const groupChoices= navigation.slice(1).map(i=>[String(i),i===2?"宮古・伊良部":regions[i]] as const);
export const townChoices=Array.from(new Set(catalog.map(x=>x.city))).sort(collate.compare);
export const maxAdmission= (id:string)=> ({'nago-fr':40,'kyuyo-bunri':80,'kaiho-g':80,'yokatsu-f':80} as Record<string,number>)[id];
export const frameText=(c:Course)=>c.frame==="◎"?"特別枠あり・枠を志願する人はWeb出願でチェックが必要":c.frame==="○"?"特別枠あり・Web出願の特別枠チェック不要":c.frame==="×"?"特別枠なし":"—";
export const marks=["偏差値","内申点","一般倍率","募集定員","特色上限","徒歩時間"];
export function numberLabel(n:number|null|undefined,k:number){
 if(n==null)return "—";
 return (k===2?n.toFixed(2):String(n))+(["","点","倍","人","%","分"][k]??"");
}
export function rollup(cs:Course[],k:number){
 const values=cs.map(c=>c.v[k]).filter((x):x is number=>x!=null);
 if(!values.length)return null;
 return k===3?values.reduce((a,b)=>a+b,0):Math.max(...values);
}
export function range(cs:Course[],k:number){
 const vs=cs.map(c=>c.v[k]).filter((v):v is number=>v!=null);
 if(!vs.length)return "—";
 const min=Math.min(...vs),max=Math.max(...vs);
 return k===3||min===max?numberLabel(rollup(cs,k),k):(k===2?min.toFixed(2):min)+"〜"+numberLabel(max,k);
}
export function blankFilter(){return {query:"",group:"",region:"",city:"",track:"",field:"",low:"",high:"",grade:"",ratio:"",frame:"",town:"",section:"",zoneOnly:false, minutes:"",available:false, sort:"kana"}}
export type Filter=ReturnType<typeof blankFilter>;
export function activeFilters(f:Filter){
 const init=blankFilter();
 return (Object.keys(init) as (keyof Filter)[]).filter(k=>!["sort","query","section"].includes(k)&&f[k]!==init[k]).length;
}
export type Match={school:School;courses:Course[];time?:number};
export function filterSchools(f:Filter,times:Map<number,number>=new Map(),saved?:Set<string>){
 const words=f.query.trim().split(/\s+/).map(normal).filter(Boolean);
 const list:Match[]=[];
 for(const school of catalog){
  if(saved&&!saved.has(school.short))continue;
  if(f.group&&(f.group==="public"?school.isPrivate:!school.isPrivate))continue;
  if(f.region&&(f.region==="0"?school.island!==0:school.region!==Number(f.region)))continue;
  if(f.city&&school.city!==f.city)continue;
  if(f.available&&!school.admission)continue;
  const time=times.get(school.index);
  if(f.minutes&&(time==null||time>Number(f.minutes))) continue;
  const courses=school.courses.filter(c=>{
   if(f.track&&c.track!==f.track||f.field&&!c.fields.includes(f.field))return false;
   if(f.ratio&&f.ratio!==c.ratio||f.frame&&f.frame!==c.frame)return false;
   if(!words.every(w=>c.lookup.includes(w)))return false;
   if(f.zoneOnly&&f.town){
    const state=districtState(school.short,c.zone,f.town,f.section);
    if(state==="outside"||state==="private")return false;
   }
   const [dev,nai]=c.v;
   if(f.low&&(dev==null||dev<Number(f.low))||f.high&&(dev==null||dev>Number(f.high))||f.grade&&(nai==null||nai>Number(f.grade)))return false;
   return true;
  });
  if(courses.length)list.push({school,courses,time});
 }
 function sortVal(m:Match){
  if(f.sort==="near")return m.time;
  if(f.sort==="quota")return rollup(m.courses,3);
  if(f.sort==="dev")return rollup(m.courses,0);
  if(f.sort==="grades")return rollup(m.courses,1);
  if(f.sort==="cap")return rollup(m.courses,4);
  if(f.sort==="ratio")return rollup(m.courses,2);
  return undefined;
 }
 list.sort((a,b)=>{
  if(f.sort==="area"&&a.school.region!==b.school.region)
    return navigation.indexOf(a.school.region)-navigation.indexOf(b.school.region);
  const x=sortVal(a),y=sortVal(b);
  if(x!=null&&y!=null&&x!==y)return f.sort==="near"?x-y:y-x;
  if((x==null)!==(y==null))return x==null?1:-1;
  if(words.length){
    const rank=({school:s}:Match)=>[normal(s.short),s.contact.kana].some(q=>q===words[0])?0:[normal(s.name),s.contact.kana].some(q=>q.startsWith(words[0]))?1:2;
    if(rank(a)!==rank(b))return rank(a)-rank(b);
  }
  return collate.compare(a.school.contact.kana,b.school.contact.kana);
 });
 return list;
}
