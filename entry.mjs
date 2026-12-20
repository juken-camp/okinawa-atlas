const glyphs = {
  map: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15m6-12v15",
  school:
    "M3 21h18M5 21V9l7-5 7 5v12M12 4V1h5v2h-5M10 21v-6h4v6M11 10h2M1 21v-9h4m14 0h4v9",
  heart:
    "M20.5 5.6C18 3 14 3 12 6.3 10 3 6 3 3.5 5.6c-4.3 4.5.5 10 8.5 15 8-5 12.8-10.5 8.5-15z",
  search: "M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0m-2 5 6 6",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  pin: "M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13Zm3-13a3 3 0 1 0-6 0 3 3 0 0 0 6 0",
};
const icon = (k) =>
  `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${glyphs[k]}"/></svg>`;
const wave =
  '<svg viewBox="0 0 60 16" fill="none" width="54" aria-hidden="true"><path d="M1 5Q7-1 14 5T27 5 40 5 53 5M1 12Q7 6 14 12T27 12 40 12 53 12" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/></svg>';
const cards = [
  ["沖縄本島", "OKINAWA", 62],
  ["久米島", "KUME", 1],
  ["宮古島", "MIYAKO", 3],
  ["石垣島", "ISHIGAKI", 4],
];
export const topbar = `<header>
<a href="#home" id="brand" aria-label="沖縄の高校３Ｄマップ トップ"><h1>沖縄の高校３Ｄマップ<small>Designed by <b>JUKEN CAMP</b></small></h1></a>
<button id="explore" aria-label="3Dマップ">${icon("map")}<span>3Dマップ</span></button>
<button id="list" aria-label="高校一覧">${icon("school")}<span>高校一覧</span></button>
<button id="saved" aria-label="気になる高校">${icon("heart")}<span>気になる高校</span><b hidden></b></button>
<button id="search" aria-label="高校・場所を検索">${icon("search")}<span>高校・場所を検索</span></button>
<button id="help" aria-label="使い方">?</button>
</header>`;
export const landing = `<div id="landing">
<div class="seascape">
<div class="copy">
<div class="eyebrow">${wave} 高校入試・通学ガイド</div>
<h2><em>地図<svg viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true"><path fill="#ffaf47" d="M1 15Q86 -3 193 6L199 9 175 10 196 13Q128 8 4 19L23 14Z"/></svg></em>から始める、<br>高校えらび。</h2>
<p>沖縄の県立 <b>59</b> 校と私立 <b>11</b> 校を、<br>島を旅するように、3Dマップで探そう。</p>
<button id="begin">${icon("map")}3Dマップで探す${icon("arrow")}</button>
</div>
<svg class="tide" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true"><path fill="#fffdf7" d="M0 34 Q275 -6 560 28T1100 27 T1500 34V60H0Z"/></svg>
</div>
<div class="isles">
<div class="journeys"><button id="tripEntry"><span>▶</span><b>通学トリップ<small>高校までの道を体験</small></b>${icon("arrow")}</button><button id="travelEntry"><span>${icon("map")}</span><b style="font-family: Arial, &quot;Hiragino Sans&quot;, &quot;Noto Sans CJK JP&quot;, sans-serif">沖縄トリップ<small>好きな場所から自由に旅する</small></b>${icon("arrow")}</button></div>
<div class="areaTitle"><h2>${icon("pin")}島から探す</h2><span>ISLANDS</span><div></div>${wave}</div>
<div class="postcards">${cards.map(([jp, en, count], i) => `<button class="postcard area${i}" data-island="${i}"><span class="painting"></span><span class="caption"><small>${en}</small>${jp}<b>${count}校</b></span>${icon("arrow")}</button>`).join("")}</div>
</div>
<div class="endnote"><a href="https://www.juken-camp.online/">Designed by <b>JUKEN CAMP</b></a><button id="about">出典・使い方</button></div></div>`;
