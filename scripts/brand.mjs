import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const p = await browser.newPage();
  const svg = readFileSync("public/app-icon.svg", "utf8");
  await p.setContent("<style>body{margin:0}svg{display:block}</style>" + svg);
  for (const n of [32, 180, 192, 512]) {
    await p.setViewportSize({ width: n, height: n });
    await p.screenshot({ path: "public/icon-" + n + ".png" });
  }
  const coast = readFileSync("public/coast.webp").toString("base64");
  const pin = svg.slice(svg.indexOf("<path"));
  const w = 1200;
  await p.setViewportSize({ width: w, height: 630 });
  await p.goto("about:blank");
  await p.setContent(`<meta charset=utf-8><style>
 body{margin:0;background:linear-gradient(90deg,#fffef6 0%,#fffef6e8 28%,#fffef600 66%),url(data:image/webp;base64,${coast}) 68% center/cover;color:#063653;font-family:Arial,sans-serif}
 main{margin:103px 0 0 75px;font-size:30px;font-weight:700}
 strong{background:#007c80;color:white;padding:11px 26px;border-radius:40px;letter-spacing:2px}
 h1{font-size:91px;line-height:1.15;letter-spacing:.02em;margin:44px 0 28px}
 b{color:#007984;font-size:108px;letter-spacing:.02em}
 footer{font-size:23px;letter-spacing:.09em;margin-top:47px}
 svg{position:absolute;width:190px;left:663px;top:154px;filter:drop-shadow(0 6px 9px #00376455)}
 </style><main><strong>県立・私立 70校</strong><h1>沖縄の高校<br><b>３Ｄマップ</b></h1>偏差値・倍率・通学ルート<footer>Designed by JUKEN CAMP</footer></main><svg viewBox="0 0 512 512">${pin}`);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: "public/share-map.jpg", quality: 92 });
} finally {
  await browser.close();
}
