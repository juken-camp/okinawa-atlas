import {external} from "./ui.ts"
import type {School} from "./catalog.ts"

// Keep the operator handoff public. No markers, locations or queries are sent.
export function busGuide(s?:School,area=s?.island,shown?:string){
 let guides: [string,string][]
 if(area===1)guides=[["https://www.town.kumejima.okinawa.jp/docs/bus/timeline.html","久米島町営バスの時刻表"]]
 else if(area===2)guides=[
   ["https://385kyoei.com/route/","協栄バスの時刻表・路線図"],
   ["https://www.yachiyo-bus-taxi.jp/rosenbus.php","八千代バスの路線案内"],
   ["https://miyako-island.net/move-tag/bus/","宮古島観光協会の事業者一覧"],
 ]
 else if(area===3)guides=[["https://yaeyama.or.jp/transportation/bus/","石垣市観光交流協会のバス会社案内"]]
 else {
   guides=[["https://www.busnavi-okinawa.com/top","のりものNAVI沖縄で時刻を確認"]]
   if(s?.city==="うるま市")guides.push(["https://www.city.uruma.lg.jp/1009001000/contents/p000038.html","うるま市の公共交通"])
   if(s?.short==="N")guides.unshift(["https://www.city.uruma.lg.jp/1009001000/contents/463.html","伊計屋慶名線の問い合わせ先"])
 }
 const links=guides.filter(([url])=>url!==shown).map(([url,text])=>external(url,text))
 return links.length?`<div class="bus-guides">${links.join("")}</div>`:""
}
