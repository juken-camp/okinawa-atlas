import {admissionDetails} from "./admission.ts"
import {mkdirSync,readFileSync,writeFileSync} from "node:fs"
import {catalog,safe,numberLabel,collate} from "./catalog.ts"
import {sources} from "./sources.ts"

const host=(process.env.SITE_URL||"https://okinawa-map.jp/").replace(/\/?$/,"/")
const brand="沖縄の高校３Ｄマップ"
const homeTitle="沖縄の高校一覧・偏差値・通学ルート｜県立・私立71校を3D地図で比較"
const schoolUrl=s=>host+"school/"+s.slug+"/"
const description="沖縄の県立59校・私立12校を地図で検索。2027年度の県立高校の募集定員・学区と、偏差値・内申点・倍率の目安を学科別に比較。徒歩の道のりや坂道、バス・ゆいレールの通学候補、入試日程も確認できます。"
const sorted=catalog.slice().sort((a,b)=>collate.compare(a.contact.kana,b.contact.kana))
function metadata(s){
 const title=s?s.name+"（"+s.city+"）の学科・"+(s.isPrivate?"入学案内":"偏差値・倍率")+"・通学経路｜"+brand:homeTitle
 const url=s?schoolUrl(s):host
 const desc=s?s.name+"の所在地、"+s.courses.slice(0,3).map(c=>c.dept).join("・")+(s.courses.length>3?"など":"")+"の情報、"+(s.isPrivate?"入学案内と連絡先":"2027年度募集情報と過去の入試データ")+"を掲載。"+s.city+"周辺の3D地図、坂道や交通機関を使った通学経路を確認し、沖縄県内の高校と比較できます。":description
 const json=s?{
  "@context":"https://schema.org","@type":"WebPage",name:title,description:desc,url,inLanguage:"ja",isPartOf:{"@type":"WebSite",name:brand,url:host},
  mainEntity:{"@type":"HighSchool",name:s.name,url:s.contact.url,telephone:s.contact.phone,address:{"@type":"PostalAddress",postalCode:s.contact.postal,addressCountry:"JP",addressRegion:"沖縄県",addressLocality:s.city,streetAddress:s.address.split(s.city).slice(1).join(s.city)},geo:{"@type":"GeoCoordinates",latitude:s.lat,longitude:s.lon}},
  breadcrumb:{"@type":"BreadcrumbList",itemListElement:[{"@type":"ListItem",position:1,name:brand,item:host},{"@type":"ListItem",position:2,name:s.name,item:url}]}
 }:{
  "@context":"https://schema.org","@type":"CollectionPage",name:brand,url,inLanguage:"ja",description:desc,publisher:{"@type":"Organization",name:"JUKEN CAMP",url:sources.camp},
  mainEntity:{"@type":"ItemList",numberOfItems:sorted.length,itemListElement:sorted.map((s,i)=>({"@type":"ListItem",position:i+1,name:s.name,url:schoolUrl(s)}))}
 }
 const img=host+"share-map.jpg?v=4"
 return `<title>${safe(title)}</title><meta name="description" content="${safe(desc)}"><link rel="canonical" href="${url}">
 ${Object.entries({title,description:desc,url,type:"website","site_name":brand,locale:"ja_JP",image:img,"image:width":1200,"image:height":630,"image:alt":"沖縄の高校３Ｄマップ｜県立・私立71校を比較"}).map(([k,v])=>`<meta property="og:${k}" content="${safe(v)}">`).join("\n")}
 <meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${img}"><meta name="twitter:title" content="${safe(title)}"><meta name="twitter:description" content="${safe(desc)}">
 <script type="application/ld+json">${JSON.stringify(json).replaceAll("<","\\u003c")}</script>`
}
function staticHtml(s){
 const home=`<a class="fallback-brand" href="./">${brand}</a>`
 if(s)return `<main id="fallback">${home}<h1>${safe(s.name)}</h1><p>${s.isPrivate?"私立":"県立"}　〒${s.contact.postal} ${safe(s.address)}</p>
 ${s.guide?`<p>${safe(s.guide)}</p>`:""}
 <p><a href="tel:${s.contact.phone}">${s.contact.phone}</a>　<a href="${safe(s.contact.url)}">学校・県の案内</a></p><h2>学科・課程</h2>
 ${s.courses.map(c=>`<section><h3>${safe(c.dept)}</h3><p>${c.track}　${s.isPrivate?safe(s.private.note):"2027年度 募集定員 "+numberLabel(c.v[3],3)+(c.other?"（転編入を含む）":"　"+(c.zone?c.zone+"学区":"県全域")+"　調査書と学力検査の比重 "+safe(c.ratio))}</p>
 ${c.other?"":`${admissionDetails(c)}<p>2026年度の参考　偏差値 ${numberLabel(c.v[0],0)}　内申点 ${numberLabel(c.v[1],1)}　一般志願倍率 ${numberLabel(c.v[2],2)}</p>`}</section>`).join("")}
 ${s.isPrivate?"":`<p>偏差値・内申点はJUKEN CAMPの目安です。— はデータなし。併設中からの進学者等を含む定員があります。<a href="${sources.entries}">沖縄県の募集要項</a></p>`}
 <a href="./">沖縄の高校一覧</a><p>Designed by JUKEN CAMP</p></main>`
 return `<main id="fallback"><h1>${brand}</h1><p>${description}</p><noscript>地図・経路検索を使うにはJavaScriptを有効にしてください。</noscript><h2>県立・私立高校一覧</h2>
 <ul>${sorted.map(s=>`<li><a href="./school/${s.slug}/">${safe(s.name)}</a>　${s.city}・${s.isPrivate?"私立":"県立"}</li>`).join("")}</ul><a href="${sources.entries}">沖縄県の入試情報</a><p>Designed by JUKEN CAMP</p></main>`
}
if(process.argv.includes("--pages")){
 const built=readFileSync("dist/index.html","utf8")
 if(!built.includes('id="fallback"'))throw Error("Missing static fallback")
 for(const s of catalog){
   const dir="dist/school/"+s.slug
   mkdirSync(dir,{recursive:true})
   const html=built.replace(/<title>[\s\S]*?<\/script>/,()=>metadata(s)).replace(/<main id="fallback">[\s\S]*?<\/main>/,()=>staticHtml(s)).replace("<head>",'<head><base href="../../">')
   writeFileSync(dir+"/index.html",html)
 }
}else{
 writeFileSync("index.html",`<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
${metadata()}
<link rel="icon" sizes="32x32" href="./icon-32.png?v=2"><link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png?v=2">
<link rel="manifest" href="./manifest.webmanifest"><meta name="apple-mobile-web-app-title" content="沖縄高校マップ"><meta name="theme-color" content="#ffffff">
<meta name="referrer" content="strict-origin-when-cross-origin">
<link rel="stylesheet" href="./style.css">
<script>
 if(location.hostname==="okinawa-map.jp" && !navigator.globalPrivacyControl && navigator.doNotTrack!=="1"){
   window.dataLayer=window.dataLayer||[];
   window.gtag=function(){dataLayer.push(arguments)};
   gtag("js",new Date());
   gtag("config","G-FQL9J1QTR8",{page_location:location.origin+location.pathname,allow_google_signals:false,allow_ad_personalization_signals:false});
   const ga=document.createElement("script");
   ga.async=true;ga.src="https://www.googletagmanager.com/gtag/js?id=G-FQL9J1QTR8";
   document.head.append(ga);
 }
</script></head><body>
<script>document.documentElement.className="starting";setTimeout(function(){document.documentElement.classList.remove("starting")},5200)</script>
${staticHtml()}
<div id="app"></div><script type="module" src="./main.ts"></script></body></html>`)
 writeFileSync("public/sitemap.xml",`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[host,...catalog.map(schoolUrl)].map(u=>"<url><loc>"+u+"</loc></url>").join("\n")}</urlset>`)
 writeFileSync("public/robots.txt","User-agent: *\nAllow: /\nSitemap: "+host+"sitemap.xml\n")
}
