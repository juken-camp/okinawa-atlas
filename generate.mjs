import photos from "./photos.json" with {type:"json"};
import { topbar, landing } from "./entry.mjs";
import schools from "./schools.json" with { type: "json" };
import { writeFileSync as write } from "node:fs";
const url =
  process.env.SITE_URL || "https://okinawa-map.jp/";
const shareImage = url + "share-map.jpg?v=2";
const shareAlt = "沖縄の高校３Ｄマップ｜県立・私立70校の地図と通学ルート";
const title = "沖縄の高校3Dマップ｜県立・私立70校の一覧・地図・通学ルート";
const description =
  "沖縄の高校70校を一覧と3D地図で探せます。県立59校の偏差値・内申点・志願倍率を学科別に比較。私立11校の課程や入学案内、各校の所在地、周辺の駅・バス停からの徒歩ルートと所要時間の目安も確認できます。";
const photoCredits = photos.map(({school,author,pageUrl,license,licenseUrl})=>{
 const title=decodeURIComponent(pageUrl.split("File:")[1]).replaceAll("_"," ");
 const conditions=licenseUrl?`<a href="${licenseUrl}" target="_blank" rel="noopener">${license}</a>`:license;
 return `<p><b>${school}高校</b>　${author}　${conditions}<br><a href="${pageUrl}" target="_blank" rel="noopener">${title}</a></p>`;
}).join("");
const schema = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "沖縄の高校３Ｄマップ",
  alternateName: "OKINAWA HIGH SCHOOL 3D MAP",
  url,
  description,
  inLanguage: "ja",
  applicationCategory: "EducationalApplication",
  operatingSystem: "Web",
  creator: {
    "@type": "Organization",
    name: "JUKEN CAMP",
    url: "https://www.juken-camp.online/",
  },
};
const links = ["koukou", "nyushi", "zukan", "goukaku", "shikumi"]
  .map(
    (k, i) =>
      '<a href="https://okinawa-' +
      k +
      '.jp/">' +
      ["高校情報", "入試情報", "高校図鑑", "合格プラン", "入試の仕組み"][i] +
      " ↗</a>",
  )
  .join(" ");
function privateArticle(s) {
  const info = s.private;
  const name = s.name.endsWith("学院") ? s.name : s.name + "高校";
  return `<details><summary>${name}　私立・${info.track}</summary><article><h2>${name}</h2><p>${s.address}</p><div class="admission"><strong>私立　${info.track} ／ 普通科</strong><p>${info.note}</p>${info.track.includes("通信") ? "<p>地図は本校の位置です。通信制のスクーリング会場や学習センターは別の場所の場合があります。</p>" : ""}<a href="${info.url}" target="_blank" rel="noopener">${info.label} ↗</a>${info.track.includes("狭域") ? '<a href="https://www.oshiro.ed.jp/hs/" target="_blank" rel="noopener">通信制の案内 ↗</a>' : ""}<a href="tel:${info.phone}">電話　${info.phone}</a></div></article></details>`;
}
const directory = schools
  .map((s, i) =>
    s.private
      ? privateArticle(s)
      : `<details><summary>${s.name}高校　${s.courses.length}課程</summary><article><h2>${s.name}高校</h2><p>${s.address}</p>${s.courses.map((c) => `<section><strong>${c.dept}</strong><dl>${[...c.v, c.special].map((v, k) => `<div><dt>${["偏差値", "内申点", "一般倍率", "募集定員", "特色上限", "特色倍率"][k]}</dt><dd>${v == null ? "—" : (k === 2 || k === 5 ? v.toFixed(2) : v) + ["", "点", "倍", "人", "%", "倍"][k]}</dd></div>`).join("")}</dl></section>`).join("")}<p>2026年度の参考値・志願倍率／定員と特色上限は2027年度。— はデータなし。</p><a href="https://okinawa-nyushi.jp/">入試情報を詳しく見る ↗</a></article></details>`,
  )
  .join("");
write(
  "index.html",
  `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="${url}"><link rel="icon" sizes="32x32" href="./icon-32.png?v=2">
<link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png?v=2">
<link rel="manifest" href="./manifest.webmanifest">
<meta name="apple-mobile-web-app-title" content="沖縄高校マップ">
<meta name="mobile-web-app-capable" content="yes"><meta name="theme-color" content="#ffffff">
<!-- Google Analytics 4: production domain only -->
<script>
  if (window.location.hostname === 'okinawa-map.jp') {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', 'G-FQL9J1QTR8', {
      allow_google_signals: false,
      allow_ad_personalization_signals: false
    });
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=G-FQL9J1QTR8';
    document.head.appendChild(script);
  }
</script>
${Object.entries({
  title,
  description,
  url,
  type: "website",
  image: shareImage,
  "image:width": 1200,
  "image:height": 630,
  "image:type": "image/jpeg",
  "image:alt": shareAlt,
  site_name: "沖縄の高校３Ｄマップ",
  locale: "ja_JP",
})
  .map(([k, v]) => `<meta property="og:${k}" content="${v}">`)
  .join("")}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${shareImage}">
<meta name="twitter:image:alt" content="${shareAlt}">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<script type="application/ld+json">${JSON.stringify(schema)}</script>
<script type="application/ld+json">${JSON.stringify({"@context":"https://schema.org","@type":"WebSite",name:"沖縄の高校３Ｄマップ",alternateName:"沖縄高校マップ",url,inLanguage:"ja"})}</script>
<link rel="preload" as="font" href="./display.ttf" crossorigin><link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="./journey.css"></head><body class="welcome">
${topbar}${landing}<noscript><style>main,#landing,header{display:none}</style></noscript><main><div id="world"></div><div id="pickBar" hidden><button id="pickCancel">戻る</button><b id="pickLabel"></b><button id="pickDone">ここに決定</button></div><div id="pickPin" hidden></div><svg id="lines"></svg><div id="labels"></div>
<aside><button aria-label="島選択へ戻る" id="islandStamp" class="area0"><span class="painting"></span><strong>沖縄本島</strong></button><button id="privateInfo"></button><div class="cap">県立の表示データ</div><div id="metrics"></div><div id="legend"></div><div id="display" role="group" aria-label="3Dの表示方法"><button aria-pressed="true"><svg class="icon" viewBox="0 0 24 24"><path d="M2 21h20M4 21V9l8-6 8 6v12M10 21v-6h4v6M11 10h2"/></svg>校舎</button><button aria-pressed="false"><svg class="icon" viewBox="0 0 24 24"><path d="M4 20v-7m7 7V4m7 16V9"/></svg>グラフ</button></div></aside>
<nav aria-label="地域"></nav><div id="imagerySource" hidden></div><div id="tools"><button id="imagery" aria-label="航空写真の切り替え" aria-pressed="false">航空</button><select id="scope" aria-label="地図の学校区分"><option value="all">全校</option><option value="public">県立</option><option value="private">私立</option><option value="remote">私立通信</option></select><button id="north" aria-label="北を上に">N<i></i></button><div><button id="plus" aria-label="拡大">＋</button><button id="minus" aria-label="縮小">−</button></div><button id="reset" aria-label="視点をリセット"></button></div>
<footer><a href="https://www.juken-camp.online/">Designed by <b>JUKEN CAMP</b></a><a id="source" href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a><button id="credit">出典・使い方</button></footer>
<button id="locate">◎ 現在地</button><div id="locationStatus" role="status"></div><div id="targetPin" hidden><span></span><i></i></div><div id="locality" hidden></div><div id="placeCard" hidden><div><button id="returnPoint" aria-label="選んだ地点に戻る"><small id="placeArea"></small><strong></strong></button><button id="stops">駅・バス停</button><button id="clearPoint" aria-label="地点を閉じる">×</button></div><div><select id="origin" aria-label="出発地"></select><button id="swap" aria-label="出発地と目的地を入れ替える" hidden>⇅</button><output id="range" aria-live="polite"></output></div><div><button id="editTrip">地点変更</button><button id="homeSettings">自宅設定</button><small id="footnote"></small></div><div class="tourButtons" hidden id="tourButtons"><button id="fitRoute" hidden>全経路</button><button id="walkRide">▶ 徒歩</button><button id="drive">車</button><button id="busRide">バス</button></div><p id="busInfo" role="status"></p></div><div id="loading">地形を読み込み中…</div>
</main><dialog><div class="dismiss"><button id="close" aria-label="閉じる">×</button></div><div id="content"></div></dialog>
<div id="directory"><h2>沖縄の高校一覧　県立59校・私立11校</h2><p>${description}</p>
<div id="guide"><h2>地図の使い方</h2><p>左上のタイトルでトップへ戻れます。学校詳細のハートを押すと、このブラウザの「気になる高校」に保存されます。風景イラストは各地域のイメージです。</p><p>本島は北部・中部・那覇・南部へ移動できます。広域地図では地域ごとに校名の表示順を日替わりにし、重なりを避けて表示します。掲載順は学校の評価やおすすめ順を示すものではありません。上下のドラッグで地図の傾きを連続して変えられます。下に引ききると真上から見渡せます。左右で回転、右ドラッグで移動、ホイールで拡大縮小。スマートフォンでは1本指で傾きと回転を調整し、2本指で移動・拡大縮小できます。校舎・ピン・グラフ・校名を選ぶと学科別の情報を表示します。</p>
<h3>学校写真</h3><p><a href="https://okinawa-koukou.jp/">学校別データブック</a>の県立57校と Wikimedia Commons の私立7校の写真を掲載しています。「写真・出典」で写真全体と撮影者、利用条件を確認できます。現在の外観と異なる場合があります。写真がない学校はイラストを表示します。</p><details class="photoSources"><summary>学校写真の出典一覧（${photos.length}校）</summary><p>Wikimedia Commons の写真を掲載用に縮小し、見出しでは一部を切り取って表示しています。各写真には以下の利用条件が適用されます。</p>${photoCredits}</details>
<h3>私立高校の掲載範囲</h3><p><a href="https://www.pref.okinawa.lg.jp/kyoiku/gakko/1009425/1018925.html">沖縄県の私立学校一覧</a>（2024年9月19日更新）に基づき、全日制6校と通信制6校を掲載。両方を設置するエナジックスポーツ高等学院は1校と数えます。県外本校の学習センターやサポート校は対象外です。紫は私立を示し、県立の入試数値とは比較しません。募集状況・連絡先は出願前に各校でご確認ください。</p><h3>データの読み方</h3><p>校舎は学科や地域から着想を得た創作模型です。実際の敷地面積・建物や設備とは異なります。地図では台座の色で指標を示します。一覧の模型の色は装飾です。近くの学校が重なる場所では色付きのピンに切り替わります。拡大すると校舎が見えます。「グラフ」では色と高さで比較できます。学校内の学科の最大値を表示し、募集定員は合計します。欠測は集計から除きます。偏差値・内申点はJUKEN CAMP独自の目安です。合格を保証するものではありません。</p>
<p>偏差値・内申点・志願倍率は2026年度。募集定員と特色選抜の募集割合の上限（特別枠を含む）は<a href="https://www.pref.okinawa.jp/_res/projects/default_project/_page_/001/041/122/09hijyu4.pdf">沖縄県の2027年度資料</a>より。内部進学者がいる学校では外部募集人数と定員が異なります。出願前に学校の最新要項をご確認ください。</p>
<h3>地形・航空写真と建物</h3><p>「航空」で写真に切り替え、上下にドラッグすると傾きが変わります。学校周辺などの写真を収録し、未収録の範囲・縮尺は表示区画の番号を国土地理院に送って取得します。時期・解像度は地域で異なり、欠測時には地図を表示します。出典は<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a>（シームレス空中写真、標高タイルを加工）。那覇周辺は5m標高データを約9m間隔に集約。那覇市の建物とトリップ中の道路の外周には<a href="https://www.geospatial.jp/ckan/dataset/plateau-47201-naha-shi-2020">国土交通省 PLATEAU 那覇市 2020年度</a>のLOD1を加工して使用。県庁前駅から牧志駅周辺の航空表示には同年度のLOD2配信データを軽量化して使用。写真のない面は単色で表示します。出典 <a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P29-v2_0.html">国土数値情報（学校データ、国土交通省、2021年度）</a>を加工し周辺学校の検索に使用。校名や位置は現況と異なる場合があります。</p><p>沖縄トリップでは、学校周辺など一部の区画に<a href="https://github.com/gsi-cyberjapan/gsimaps-vector-experiment">国土地理院ベクトルタイル提供実験</a>の建物外周を加工して収録しました。道路や店舗、駐車場、砂浜にはOpenStreetMapの情報も使います。地表の色や屋根の明暗には、収録範囲内で国土地理院の航空写真を使います。入口、外壁、屋上設備、車線、路肩、標識、横断歩道の塗装、駐車位置は推定です。地図に記録がない場所では、電柱や電線の一部も演出で補っています。「建物補完」を入れると、現在の表示区画の番号を国土地理院に送ります。地理院地図Vectorの建物データ（提供実験）から、収録済みの建物がない部分を補います。高さ・階数・店先・人物・植栽は推定や演出を含みます。通信できないときは収録済みの街並みを表示します。<a href="./review/routes/">各地域の見え方</a>もご覧ください。</p><p>3D素材は Poly Haven の <a href="https://polyhaven.com/a/island_tree_01">Island Tree 01</a>、<a href="https://polyhaven.com/a/island_tree_02">Island Tree 02</a>、<a href="https://polyhaven.com/a/street_lamp_01">Street Lamp 01</a>、<a href="https://polyhaven.com/a/kloppenheim_06_puresky">Kloppenheim 06 Pure Sky</a>（CC0）。トリップの「昼」から夕暮れ・夜・雨を選べます。時刻・天候、街路設備やトリップ中の外装は体験用の演出です。</p><h3>沖縄トリップ</h3><p>画面上の地名はトリップの再生位置です。地名をタップすると一時停止し、周辺地図を開きます。左右は進行方向が基準です。通り名は経路と道路の位置・向きから推定します。「沿い」は歩行経路の近くで並行する道路です。町名は統計上の区域に基づく目安で、現在の住所や番地とは異なる場合があります。</p><p>町名は<a href="https://geoshape.ex.nii.ac.jp/ka/">『国勢調査町丁・字等別境界データセット』（CODH作成）</a>「令和2年国勢調査町丁・字等別境界データ」（e-Stat）を加工（doi:10.20676/00000450、<a href="https://creativecommons.org/licenses/by/4.0/deed.ja">CC BY 4.0</a>）。道路名は <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>（ODbL 1.0）。</p><p>出発地と目的地を検索するか「地図で指定」で選びます。道路から離れた場所や島をまたぐ経路には対応していません。街中の建物はPLATEAUとOpenStreetMapの建物輪郭をもとに、外壁や階数を推定して表示しています。実際の外観とは異なります。</p><h3>通学トリップ</h3><button class="route" data-commute>県庁前駅から首里高校まで試す　›</button><p>目的地を開き、徒歩の出発地から「場所を検索」を選ぶと施設同士の経路も試せます。「▶ 徒歩」で3D模型の街を進みます。ドラッグで一時停止して周囲を見渡せます。左上の地図は進行方向が上です。タップすると再生が止まり、北を上にした地図で「現在位置」と「全経路」を切り替えられます。ドラッグで移動、２本指や＋・−で拡大縮小できます。矢印は再生中の位置を示します。車は車道を使い、一方通行を考慮します。建物の外観・街路樹・路面はイメージです。右左折規制や工事には対応せず、実際の運転案内には使えません。住所は<a href="https://github.com/geolonia/japanese-addresses">Geolonia 住所データ</a>（<a href="https://creativecommons.org/licenses/by/4.0/deed.ja">CC BY 4.0</a>）の沖縄県分を加工した町名・丁目の代表地点です。バス体験はOpenStreetMap収録の一部直通区間を使ったシミュレーションです。停留所の省略・変更があります。実際の運行、乗り場、時刻は必ず事業者にご確認ください。</p><h3>自宅からの通学</h3><p>現在地や検索した施設を選び、下部の「自宅設定」で登録します。高校の徒歩ルートを開くと自宅からの道路距離と時間を表示します。自宅設定から変更・削除できます。</p><h3>場所を探す</h3><p>虫眼鏡から施設・地名・道路を選ぶと、3D地図上にピンを表示します。画面下の名前を押すとその地点に戻れます。高校・駅・バス停・現在地から、地図上の道路に沿った徒歩経路を推定します。道路までの移動・信号待ち・坂道を除き、分速80 mで換算した目安です。通行可否、校門や横断箇所は現地で確認してください。現在地は選択時のみ取得し、自宅に登録した場合のみこのブラウザに保存します。施設・道路は収録範囲の代表点で、入口と異なる場合があります。</p><h3>地図の出典</h3><p>市町村名は<a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html">国土数値情報 行政区域（2025年）</a>を加工した概略表示です。道路名・徒歩経路は<a href="https://download.geofabrik.de/asia/japan/kyushu.html">Geofabrik 九州</a>のOpenStreetMapデータを加工しています。</p><p><a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院・標高タイル</a>を加工。道路・市街地・水域などは <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors（ODbL）</a>、<a href="https://openfreemap.org/">OpenFreeMap</a>、<a href="https://openmaptiles.org/">© OpenMapTiles</a> のデータを加工しています。<a href="https://github.com/juken-camp/okinawa-atlas">詳細地図データ（ODbL 1.0）</a>。海岸付近の色は装飾です。拡大時は道路を描き直し、3Dでは主な建物を立体表示します。高さには推定値が含まれ、見やすさのために誇張しています。建物・地物・道路の一部は省略しています。地図データの整備時期によって実際と異なる場合があります。縮尺は地図の中心付近での横方向の目安です。主な島の周辺のみ収録。学校位置・住所は国土交通省「<a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P29-2023.html">国土数値情報（学校データ）</a>」令和5年度版を加工した代表地点です。</p>
<h3>トリップの土地と植生</h3><p>通常ルートでは<a href="https://doi.org/10.5281/zenodo.7254221">ESA WorldCover 2021 v200</a>の約10 m単位の衛星分類を地図に合わせて加工し、国土地理院の航空写真と併用しています。OpenStreetMap に記録がある場所では、農地などの境界や塀の位置も使います。地表の材質、樹木や作物、塀の外観や高さの欠損部分は推定です。<a href="./kokusai/credits.txt">データと3D素材の出典</a></p><p>© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></p>
<h3>アクセス解析</h3><p>本サイトでは利用状況の把握と改善のため、Google Analyticsを使用します。現在地や自宅の座標を計測用のイベントとして送信することはありません。<a href="https://policies.google.com/technologies/partner-sites?hl=ja">Googleによるデータの使用について</a></p><h3>JUKEN CAMP の関連サイト</h3>${links}<p><a href="https://www.juken-camp.online/">Designed by JUKEN CAMP</a></p></div>${directory}</div>
<script type="module" src="./main.ts"></script></body></html>`,
);
write(
  "public/sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${url}</loc></url></urlset>`,
);
write(
  "public/robots.txt",
  "User-agent: *\nAllow: /\nSitemap: " + url + "sitemap.xml\n",
);
