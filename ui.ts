import {Map as MapIcon,School,Heart,Search,MapPin,Route,SlidersHorizontal,Navigation,ArrowUpDown,Columns2,CalendarDays,BookOpen,Info,GraduationCap,Sun,RotateCcw,Layers,MapPinned,ChartColumn,ChartNoAxesCombined,LocateFixed,Plus,Minus,ChevronsUpDown,ChevronDown,ChevronRight,ChevronLeft,ExternalLink,ArrowRight,ArrowLeft,X,Check,CheckCheck,Share2,Printer,Copy,Phone,Globe,TrainFront,Bus,Footprints,Mountain,TrendingUp,TrendingDown,Clock,House,FileText,Download,ClipboardList,Bookmark,LayoutList,Sparkles,Filter,CircleHelp,CircleAlert,ArrowLeftRight,Pencil,Focus,Trash2,SquarePen,RefreshCcw,ArrowUpRight,Users,ListFilter,Eye,Mail,MapPinCheck,CalendarPlus,Link as LinkIcon,Compass,NotebookPen,Save,Camera,Signpost,Star,Flag,Square,SquareCheck,PanelLeftClose,PanelLeftOpen,Coins,Calculator,CloudSun,CarFront,Play,SquareParking} from "lucide"
import {safe, type School as HighSchool, marks, catalog, type Course} from "./catalog.ts"
import {navigation,regions} from "./regions.ts"
import {sources} from "./sources.ts"
import {dateJP,scheduleAt} from "./calendar.ts"
const icons={map:MapIcon,school:School,heart:Heart,search:Search,pin:MapPin,route:Route,filter:SlidersHorizontal,navigation:Navigation,sort:ArrowUpDown,compare:Columns2,calendar:CalendarDays,book:BookOpen,info:Info,cap:GraduationCap,sun:Sun,reset:RotateCcw,layers:Layers,area:MapPinned,graph:ChartColumn,trend:ChartNoAxesCombined,gps:LocateFixed,plus:Plus,minus:Minus,options:ChevronsUpDown,down:ChevronDown,right:ChevronRight,left:ChevronLeft,external:ExternalLink,arrow:ArrowRight,back:ArrowLeft,close:X,check:Check,done:CheckCheck,share:Share2,print:Printer,copy:Copy,phone:Phone,globe:Globe,rail:TrainFront,bus:Bus,walk:Footprints,hill:Mountain,uphill:TrendingUp,downhill:TrendingDown,time:Clock,home:House,document:FileText,download:Download,clipboard:ClipboardList,bookmark:Bookmark,list:LayoutList,spark:Sparkles,funnel:Filter,help:CircleHelp,alert:CircleAlert,swap:ArrowLeftRight,edit:Pencil,focus:Focus,delete:Trash2,note:SquarePen,refresh:RefreshCcw,visit:ArrowUpRight,people:Users,sortList:ListFilter,eye:Eye,mail:Mail,pick:MapPinCheck,calendarAdd:CalendarPlus,link:LinkIcon,compass:Compass,notes:NotebookPen,save:Save,camera:Camera,sign:Signpost,star:Star,flag:Flag,box:Square,checkBox:SquareCheck,hide:PanelLeftClose,show:PanelLeftOpen,coins:Coins,calculator:Calculator,sunCloud:CloudSun,car:CarFront,play:Play,parking:SquareParking}
export type Glyph=keyof typeof icons
export const icon=(name:Glyph,size=20)=>`<svg class="icon i-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name].map(([tag,attrs])=>"<"+tag+" "+Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(" ")+"/>").join("")}</svg>`
export const el=(id:string)=>document.getElementById(id)!
export const val=(id:string)=>(el(id) as HTMLInputElement).value
export const all=(selector:string,root:ParentNode=document)=>Array.from(root.querySelectorAll<HTMLElement>(selector))
export const url=(path:string)=>new URL(path,document.baseURI).href
export {schoolPath as pathFor} from "./seo.ts"
export const external=(href:string,label:string,cls="text-link")=>`<a href="${safe(href)}" target="_blank" rel="noopener noreferrer" class="${cls}">${safe(label)}${icon("external",15)}</a>`
export const badge=(s:HighSchool)=>`<span class="badge ${s.isPrivate?"private":""}">${s.isPrivate?"私立":"県立"}</span>`
export const option=(value:string,label:string,selected:string)=>`<option value="${safe(value)}"${selected===value?" selected":""}>${safe(label)}</option>`
export const options=(values:(string|readonly [string,string])[],selected:string,any?:string)=>(any!=null?option("",any,selected):"")+values.map(o=>typeof o==="string"?option(o,o,selected):option(o[0],o[1],selected)).join("")
export const model=(i:number)=>`<span class="symbol" style="background-position:${(i%9)*12.5}% ${Math.floor(i/9)*12.5}%" aria-hidden="true"></span>`
export const thumb=(s:HighSchool,priority=false)=>s.photo?`<img alt="" width="90" height="66" src="./thumb/${s.photo.file.replace(".jpg",".webp")}" ${priority?"":'loading="lazy"'} decoding="async">`:model(s.index)
export const bookUrl=(s:HighSchool,c?:Course)=>sources.book+"#/s/"+encodeURIComponent(s.short)+(c&&!c.other?"/"+s.courses.indexOf(c):"")
export const labelFor=(c:Course)=>c.other?c.dept:c.dept+(c.track==="定時制"&&!c.dept.includes("定時制")?"（定時制）":"")
export function heart(s:HighSchool,yes:boolean,large=false){
 const text=yes?"保存済み":"保存"
 return `<button data-act="heart" data-id="${s.index}" class="heart ${large?"act":""}" aria-pressed="${yes}" aria-label="${safe(s.name)}${yes?"の保存を解除":"を保存"}">${icon("heart",large?19:21)}${large?text:""}</button>`
}
export const metricLabels=["偏差値","内申点","一般倍率","募集定員","特色選抜","徒歩時間"]
export const sortOptions=[["kana","五十音順"],["area","エリア順"],["near","徒歩時間が短い順"],["dev","偏差値が高い順"],["grades","内申点が高い順"],["ratio","倍率が高い順"],["cap","特色上限が高い順"],["quota","募集定員が多い順"]] as const
const tabs:[string,Glyph,string,string][]=[
 ["map","map","地図で探す","地図"],["list","list","高校一覧","一覧"],["commute","route","ルート検索","ルート"],["saved","heart","保存した高校","保存"],["compare","compare","比較する","比較"]
]
export function dateCard(){
 const {next:n,today,label}=scheduleAt()
 const active=n&&today>n.start
 return n?`<button data-act="dates" class="deadline">${icon("calendar",19)}<span><small>県立入試・${dateJP(active?n.end:n.start)}${active?"まで":""}</small><b>${n.title}</b></span><strong>${label(n)}</strong>${icon("right",16)}</button>`:""
}
export function shell(){
 return `<a class="skip" href="#side">高校情報へ</a><header id="appbar">
 <button class="brand" data-act="top"><h1>沖縄の高校３Ｄマップ</h1><span>Designed by <b>JUKEN CAMP</b></span></button>
 <nav id="navigation" aria-label="メイン">${tabs.map(([a,g,label,short])=>`<button data-act="${a}" data-tab="${a}">${icon(g,21)}<span class="wide">${label}</span><span class="narrow">${short}</span>${a==="compare"||a==="saved"?'<b class="counter" id="'+a+'Count" hidden></b>':""}</button>`).join("")}</nav>
 <div class="right-head"><button data-act="drive" class="ride-open" aria-label="３Ｄドライブ（試験版）"><span class="ride-mark">${icon("car",20)}<b>3D</b></span><span>ドライブ</span><small>試験版</small></button><button data-act="dates" class="dates-btn">${icon("calendar",19)}入試日程</button><button class="icon-button" data-act="help" aria-label="使い方・データの出典">${icon("help",23)}</button></div>
 </header>
 <main id="workspace"><section id="side" tabindex="-1" aria-label="高校情報"></section>
 <section id="directory" aria-label="学科別に探す" hidden></section><section id="world" aria-label="沖縄の3D高校地図">
 <div id="loading" role="status"><span class="loading-spinner"></span>地図を読み込んでいます</div>
 <svg id="lines" aria-hidden="true"></svg><div id="labels"></div>
 <div id="targetPin" hidden></div><span id="pickPin" hidden>${icon("pin",38)}</span>
 <div id="mobileSearch" data-shield class="narrow"></div>
 <div id="legendBox" data-shield></div>
 <div id="display" data-shield><button aria-pressed="true">${icon("school",18)}校舎</button><button aria-pressed="false">${icon("graph",18)}グラフ</button></div>
 <button id="unfold" class="wide map-button" data-act="fold" data-shield aria-label="一覧を表示">${icon("show",19)}</button>
 <div id="tools" data-shield>
 <button id="imagery" aria-label="航空写真を切り替える" aria-pressed="false">${icon("layers",18)}<span>航空</span></button>
 <button id="north" title="北を上に戻す" aria-label="北を上に戻す"><b>N</b><svg width="19" height="23" viewBox="0 0 20 24" aria-hidden="true"><path fill="#e75753" d="M10 0 19 23 10 18Z"/><path fill="#fd9685" d="M10 0 1 23 10 18Z"/></svg></button>
 <button id="tilt" aria-label="真上から見る">真上</button>
 <div class="zoom"><button id="plus" aria-label="拡大">${icon("plus",22)}</button><button id="minus" aria-label="縮小">${icon("minus",22)}</button></div>
 <button id="locate" data-act="locate" title="現在地を地図で表示" aria-label="現在地を地図で表示">${icon("gps",22)}</button>
 <button id="reset" aria-label="地図の表示を戻す" title="地図の表示を戻す">${icon("reset",19)}</button>
 </div>
 <div id="locality" data-shield hidden></div>
 <div id="imagerySource" data-shield hidden></div>
 <nav id="regions" data-shield aria-label="地域に移動">${navigation.map(i=>`<button data-act="region" data-id="${i}" aria-label="${i===2?"宮古・伊良部":regions[i]}に移動"><span class="island r-${i}"></span>${i===0?"本島":i===2?"宮古":i===3?"石垣":regions[i]}</button>`).join("")}</nav>
 <div id="mapFoot" data-shield><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · <a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a> · <button data-act="help">出典・使い方</button></div>
 <div id="siteInfo" data-shield hidden></div><div id="pickBox" class="floating" data-shield hidden><p>地図を動かしてピンを合わせてください</p><strong id="pickName"></strong><div class="row-actions"><button class="light" data-act="cancelPick">戻る</button><button class="primary" data-act="pickDone" id="pickDone" disabled>ここを出発地にする</button></div></div>
 <div id="mapCard" class="floating" data-shield hidden></div>
 </section></main><dialog id="modal" aria-labelledby="dialogTitle"></dialog>
 <div id="notice" hidden role="status" aria-live="polite"></div><div id="printArea"></div>`
}
