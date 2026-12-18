import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({
    viewport: { width: 393, height: 648 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(90000);
  await p.goto(process.env.BASE || "http://localhost:4173");
  const shot = async (n) => {
    await p.screenshot({
      path: (process.env.SHOTS || "shots") + "/393-" + n + ".png",
    });
  };
  async function map(n) {
    await p.waitForSelector("canvas[data-moving=false][data-map-ready=true]");
    await shot(n);
    const data = await p.locator("canvas").evaluate((c) => ({ ...c.dataset }));
    console.log(n, data.selectedWidth, data.visible);
    return data;
  }
  await p.tap("#list");
  await p.tap("#filters button:nth-child(3)");
  assert.equal(await p.locator(".row").count(), 11);
  await shot("private-list");
  await p.tap("#filters button:last-child");
  assert.equal(await p.locator(".row").count(), 6);
  await p.fill("input", "ｎ高等学校");
  assert.equal(await p.locator(".row").count(), 1);
  await p.tap(".row");
  await p.waitForSelector("#gesture", { state: "detached" });
  assert.match(
    await p.locator("dialog .admission a").first().getAttribute("href"),
    /nnn.ed.jp/,
  );
  await map("remote");
  await p.tap("#close");
  await p.selectOption("#scope", "private");
  await p.tap("nav button:first-child");
  let data = await map("private-map");
  assert.equal(data.visible.split(",").length, 10);
  assert.ok(data.visible.split(",").every((i) => Number(i) >= 59));
  await p.tap("#privateInfo");
  await p.locator(".row").filter({ hasText: "昭和薬科" }).tap();
  assert.match(await p.innerText("dialog"), /高校入試なし/);
  await map("faq");
  await p.tap("#close");
  await p.selectOption("#scope", "all");
  await p.tap("#search");
  await p.fill("input", "南部農林");
  await p.tap(".row");
  const detail = await map("detail");
  await p.tap("#close");
  await map("campus");
  for (let i = 0; i < 4; i++) await p.tap("#minus");
  const far = await map("zoom");
  assert.ok(Number(far.selectedWidth) < Number(detail.selectedWidth));
  assert.match(await p.innerText(".tag.focus:visible"), /南部農林高校/);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
