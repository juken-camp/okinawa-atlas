import {catalog,collate,type School} from "./catalog.ts"
import {sources} from "./sources.ts"
export const brand="沖縄の高校３Ｄマップ"
const homeTitle="沖縄の高校一覧・偏差値・通学ルート｜沖縄の高校3Dマップ"
export const schoolPath=(s:School)=>"school/"+s.slug+"/"
export const description="沖縄の県立59校・私立12校を地図で検索。2027年度の県立高校の募集定員・学区と、偏差値・内申点・倍率の目安を学科別に比較。徒歩の道のりや坂道、バス・ゆいレールの通学候補、入試日程も確認できます。"
export const sorted=catalog.slice().sort((a,b)=>collate.compare(a.contact.kana,b.contact.kana))

export function pageInfo(host:string,s?:School){
 const schoolUrl=(item:School)=>host+schoolPath(item)

 const title=s?s.name+"（"+s.city+"）の学科・"+(s.isPrivate?"入学案内":"偏差値・倍率")+"・通学経路｜"+brand:homeTitle
 const url=s?schoolUrl(s):host
 const desc=s?s.name+"の所在地、"+s.courses.slice(0,3).map(c=>c.dept).join("・")+(s.courses.length>3?"など":"")+"の情報、"+(s.isPrivate?"入学案内と連絡先":"2027年度募集情報と過去の入試データ")+"を掲載。"+s.city+"周辺の3D地図、坂道や交通機関を使った通学経路を確認し、沖縄県内の高校と比較できます。":description
 const json=s?{
  "@context":"https://schema.org","@type":"WebPage",name:title,description:desc,url,inLanguage:"ja",isPartOf:{"@type":"WebSite",name:brand,url:host},
  mainEntity:{"@type":"HighSchool",name:s.name,url:s.contact.url,telephone:s.contact.phone,address:{"@type":"PostalAddress",postalCode:s.contact.postal,addressCountry:"JP",addressRegion:"沖縄県",addressLocality:s.city,streetAddress:s.address.split(s.city).slice(1).join(s.city) || s.address},geo:{"@type":"GeoCoordinates",latitude:s.lat,longitude:s.lon}},
  breadcrumb:{"@type":"BreadcrumbList",itemListElement:[{"@type":"ListItem",position:1,name:brand,item:host},{"@type":"ListItem",position:2,name:s.name,item:url}]}
 }:{
  "@context":"https://schema.org","@type":"CollectionPage",name:brand,url,inLanguage:"ja",description:desc,publisher:{"@type":"Organization",name:"JUKEN CAMP",url:sources.camp},
  mainEntity:{"@type":"ItemList",numberOfItems:sorted.length,itemListElement:sorted.map((s,i)=>({"@type":"ListItem",position:i+1,name:s.name,url:schoolUrl(s)}))}
 }
 return {title,desc,url,json}
}

let current:string|undefined
export function syncMetadata(s?:School){
 const link=document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
 if(!link)return
 const host=new URL(link.href)
 host.pathname=host.pathname.replace(/school\/[^/]+\/$/,"")
 const {url,title,desc,json}=pageInfo(host.href,s)
 if(current===url)return
 current=url
 document.title=title
 link.href=url
 for(const [kind,value] of [["title",title],["description",desc],["url",url]]){
   document.querySelectorAll<HTMLMetaElement>(`meta[property="og:${kind}"],meta[name="twitter:${kind}"],meta[name="${kind}"]`).forEach(meta=>meta.content=value)
 }
 const data=document.querySelector('script[type="application/ld+json"]')
 if(data)data.textContent=JSON.stringify(json).replaceAll("<","\\u003c")
}
