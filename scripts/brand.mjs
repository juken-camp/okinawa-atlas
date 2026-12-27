import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const p = await browser.newPage();
  const icon = readFileSync("public/icon-512.png").toString("base64");
  await p.setContent(`<style>body{margin:0}img{width:100%;display:block}</style><img src="data:image/png;base64,${icon}">`);
  for (const n of [32, 180, 192]) {
    await p.setViewportSize({ width: n, height: n });
    await p.screenshot({ path: "public/icon-" + n + ".png" });
  }
  const coast = readFileSync("artwork/coast.webp").toString("base64");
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
 </style><main><strong>県立・私立 71校</strong><h1>沖縄の高校<br><b>３Ｄマップ</b></h1>学科・偏差値・通学ルート<footer>Designed by JUKEN CAMP</footer></main>`);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: "public/share-map.jpg", quality: 92 });
} finally {
  await browser.close();
}
