import {accessHtml} from "./access-view.ts"
import stopAccess from "./school-access.json" with {type:"json"}
import {admissionDetails,admissionUrl,privateGuide,privateDetails} from "./admission.ts"
import {mkdirSync,readFileSync,writeFileSync} from "node:fs"
import {catalog,safe,numberLabel} from "./catalog.ts"
import {sources} from "./sources.ts"

const host=(process.env.SITE_URL||"https://okinawa-map.jp/").replace(/\/?$/,"/")
import {pageInfo,brand,schoolPath,sorted,description} from "./seo.ts"
const officialLink=(url,label)=>`<a href="${safe(url)}" rel="noopener noreferrer">${safe(label)}</a>`
const learningAddress=c=>`<p>${officialLink(c.url,c.name)}　${safe(c.address)} ${safe(c.floor)}</p>`
const schoolUrl=s=>host+schoolPath(s)
function metadata(s){
 const {title,desc,url,json}=pageInfo(host,s)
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
 <p><a href="tel:${s.contact.phone}">${s.contact.phone}</a>　${s.isPrivate?officialLink(s.contact.url,s.private.label):`<a href="${safe(s.contact.url)}">学校・県の案内</a>`}</p><h2>学科・課程</h2>
 ${s.courses.map(c=>`<section><h3>${safe(c.dept)}</h3><p>${c.track}　${s.isPrivate?safe(privateGuide(s,c).note):"2027年度 募集定員 "+numberLabel(c.v[3],3)+(c.other?"（転編入を含む）":"　"+(c.zone?c.zone+"学区":"県全域")+"　調査書と学力検査の比重 "+safe(c.ratio))}</p>
 ${s.isPrivate?privateDetails(c,null)+officialLink(admissionUrl(s,c),privateGuide(s,c).label):c.other?`<a href="${safe(admissionUrl(s,c))}">公式案内</a>`:`${admissionDetails(c)}<p>2026年度の参考　偏差値 ${numberLabel(c.v[0],0)}　内申点 ${numberLabel(c.v[1],1)}　一般志願倍率 ${numberLabel(c.v[2],2)}</p>`}</section>`).join("")}
 ${s.private?.correspondence?.center?learningAddress(s.private.correspondence.center):""}
 ${s.isPrivate?"":`<p>偏差値・内申点はJUKEN CAMPの目安です。— はデータなし。併設中からの進学者等を含む定員があります。<a href="${sources.entries}">沖縄県の募集要項</a></p>`}
 ${accessHtml(s,stopAccess[s.short]??[])}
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
 if(!location.hash.startsWith("#route/") && location.hostname==="okinawa-map.jp" && !navigator.globalPrivacyControl && navigator.doNotTrack!=="1"){
   window.dataLayer=window.dataLayer||[];
   window.gtag=function(){dataLayer.push(arguments)};
   gtag("js",new Date());
   gtag("config","G-FQL9J1QTR8",{page_location:location.origin+location.pathname,allow_google_signals:false,allow_ad_personalization_signals:false});
   // Register the app's private link handlers first, including for a link
   // pasted into the same tab after the initial page view.
   document.addEventListener("DOMContentLoaded",()=>{
     if(location.hash.startsWith("#route/"))return;
     const ga=document.createElement("script");
     ga.async=true;ga.src="https://www.googletagmanager.com/gtag/js?id=G-FQL9J1QTR8";
     document.head.append(ga);
   },{once:true});
 }
</script></head><body>
<script>document.documentElement.className="starting";setTimeout(function(){document.documentElement.classList.remove("starting")},5200)</script>
${staticHtml()}
<div id="app"></div><script type="module" src="./main.ts"></script></body></html>`)
 writeFileSync("public/sitemap.xml",`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[host,...catalog.map(schoolUrl)].map(u=>"<url><loc>"+u+"</loc></url>").join("\n")}</urlset>`)
 writeFileSync("public/robots.txt","User-agent: *\nAllow: /\nSitemap: "+host+"sitemap.xml\n")
}
