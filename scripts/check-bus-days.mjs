// Test a production build under a nested path, entirely from local files.
// Set SHOTS for screenshots, ENGINE=webkit for the second browser.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { chromium, webkit } from "playwright";
import { catalog } from "../catalog.ts";
import release from "../bus-editions.json" with { type: "json" };

const base = "https://okinawa-map.jp/preview/atlas/";
const root = resolve(process.env.DIST ?? "dist");
const shots = process.env.SHOTS;
const safari = process.env.ENGINE === "webkit";
const width = Number(process.env.WIDTH) || (safari ? 393 : 320);
const height = Number(process.env.HEIGHT) || (safari ? 852 : 568);
// Local date is 12/29 in Los Angeles, 12/30 in Okinawa. Fix both contexts
// so a later rerun can still verify this edition after its expiry.
const now = Date.parse("2026-12-29T15:05:00Z");
const browser = safari
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
    args: ["--disable-gpu", "--disable-webgl"],
  });
if (shots) mkdirSync(shots, { recursive: true });

try {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: true, hasTouch: true, locale: "ja-JP",
    timezoneId: "America/Los_Angeles", serviceWorkers: "block",
  });
  context.setDefaultTimeout(120_000);
  const errors = [], requested = [];
  let islandLoads = 0;
  await context.route("**/*", async route => {
    const request = route.request(), u = new URL(request.url());
    if (u.origin === "https://www.googletagmanager.com")
      return route.fulfill({ contentType: "application/javascript", body: "" });
    const name = u.pathname.slice(new URL(base).pathname.length);
    const file = resolve(root, name || "index.html");
    if (!u.href.startsWith(base) || !file.startsWith(root + sep) ||
        /石垣|宮古|那覇|空港|2027-01|沖縄市|[0-9]{2,3}\.\d{4}/.test(decodeURI(u.pathname + u.search))) {
      errors.push(u.href);
      return route.abort();
    }
    if (name.startsWith("bus-days/")) {
      requested.push(name);
      if (u.search || request.method() !== "GET" || request.postData()) errors.push(u.href);
      if (name.startsWith("bus-days/3-")) {
        islandLoads++;
        if (islandLoads === 1) return route.abort();
        if (islandLoads === 2) {
          // Simulate a cache that returns a stale response for the new URL.
          const data = JSON.parse(gunzipSync(readFileSync(file)));
          data.key = "old";
          return route.fulfill({ body: gzipSync(JSON.stringify(data)), contentType: "application/octet-stream" });
        }
      }
    }
    if (name.startsWith("assets/foot.worker-"))
      return route.fulfill({ contentType: "application/javascript",
        body: `Date.now=()=>${now};\n` + readFileSync(file, "utf8") });
    try { return await route.fulfill({ path: file }); }
    catch (e) {
      if (e.code === "ENOENT") errors.push(file);
      return route.abort().catch(() => {});
    }
  });
  await context.addInitScript(time => {
    window.testTime = time;
    Date.now = () => window.testTime;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind.includes("webgl") ? null : get.call(this, kind, ...args);
    };
  }, now);
  const page = await context.newPage();
  page.on("pageerror", e => errors.push(String(e)));
  const at = sel => page.locator(sel);
  const result = () => at("#travelResult").innerText();
  const ready = () => at("#travelResult .busy").waitFor({ state: "hidden" });
  const choose = async (end, q, name) => {
    await at(`.every-end.${end} [data-act=choosePoint]`).click();
    await page.fill("#placeQuery", q);
    await at("#places .place-row").filter({ hasText: name }).first().click();
    await ready();
  };
  const check = async (label, target = ".bus-journey") => {
    const wide = await page.evaluate(() => [...document.querySelectorAll(
      ".outings,.bus-day,#travelResult,.bus-journey,.bus-notice,.stop-list,.bus-sources,.transit-info",
    )].filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 2).map(n => n.className));
    assert.deepEqual(wide, [], label);
    assert.equal(await at("#travelResult [data-act=drive],#driveDialog").count(), 0);
    assert.equal(page.url(), base + "#route");
    if (shots) {
      await at(target).evaluate(e => e.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: resolve(shots, label + "-" + width + ".png") });
    }
    console.log(label, "ok");
  };

  await page.goto(base + "#route");
  await at(".outings [data-act=transport][data-key=bus]").click();
  assert.equal(await at("#busDay").inputValue(), release.edition);
  assert.equal(await at('label[for="busDay"]').count(), 1);
  assert.match(await at("#busDayHelp").innerText(), /最終便の後/);
  assert.deepEqual(requested, []);
  await check("day", ".bus-day");

  await choose("from", "UEO", "久米島空港");
  assert.deepEqual(requested, []);
  await choose("to", "兼城港", "兼城港");
  await at(".bus-notice.published").waitFor();
  assert.match(await result(), /久米島町営バス 空港線快速/);
  await at(".stop-via summary").click();
  await check("kume");
  await page.fill("#busDay", "2027-01-01");
  await ready();
  assert.match(await result(), /設定がある便.*ありません/);
  assert.match(await result(), /元日は全便運休/);
  assert.equal(await at(".bus-journey").count(), 0);
  await check("holiday", ".bus-notice");
  await page.selectOption("#lineChoice", "0");
  assert.match(await result(), /地図資料.*運行・乗降制限は未確認/s);
  await page.selectOption("#lineChoice", "-1");
  assert.equal(await at(".bus-journey").count(), 0);
  await page.fill("#busDay", "2027-02-01");
  await ready();
  assert.match(await result(), /2027-01-31まで/);
  assert.equal(await at(".bus-journey").count(), 0);
  await at("[data-act=busToday]").click();
  await at(".bus-notice.published").waitFor();
  assert.equal(requested.length, 1);

  await at("[data-act=resetPoints]").click();
  await choose("from", "宮古空港", "宮古空港");
  await choose("to", "みやこ下地島空港 バス停", "みやこ下地島空港");
  await at(".bus-notice.published").waitFor();
  await at(".stop-via summary").click();
  assert.deepEqual(await at(".stop-rule").allInnerTexts(), Array(5).fill("乗車のみ"));
  await check("miyako");
  await at("[data-act=swapPoints]").click();
  await ready();
  await at(".stop-via summary").click();
  assert.deepEqual(await at(".stop-rule").allInnerTexts(), Array(5).fill("降車のみ"));
  const verify = at(".bus-guides a").first();
  assert.match(await verify.getAttribute("href"), /^https:\/\/ck-okinawa\.com\//);
  assert.match(await verify.getAttribute("rel"), /noreferrer/);
  await at(".bus-sources summary").click();
  assert.match(await result(), /OTTOP.*CC BY 4\.0/s);
  await check("credit", ".bus-sources");

  await at("[data-act=resetPoints]").click();
  await choose("from", "ISG", "新石垣空港");
  await choose("to", "石垣港離島ターミナル", "石垣港離島ターミナル");
  for (let i = 0; i < 2; i++) {
    const retry = at('.bus-notice [data-act="retry"]');
    await retry.waitFor();
    assert.equal(await at(".bus-journey").count(), 0);
    await retry.click();
    await ready();
  }
  await at(".bus-notice.published").waitFor();
  assert.equal(islandLoads, 3);
  const choice = await at("#lineChoice option").filter({ hasText: "カリー観光" }).getAttribute("value");
  await page.selectOption("#lineChoice", choice);
  assert.equal(await at(".stop-via").count(), 0);
  assert.match(await result(), /カリー観光.*乗車.*石垣空港.*降車.*石垣港離島ターミナル/s);
  await check("ishigaki");

  await at("[data-act=resetPoints]").click();
  await choose("from", "南城市役所", "南城市役所");
  await choose("to", "斎場御嶽入口 バス停", "斎場御嶽入口");
  await at(".bus-notice.published").waitFor();
  assert.match(await result(), /南城市 Nバス/);
  await page.fill("#busDay", "2026-12-31");
  await ready();
  assert.equal(await at(".bus-journey").count(), 0);
  assert.match(await result(), /南城市 Nバス.*土日祝日ダイヤ.*候補から外しました/s);
  assert.equal(await at(".bus-bulletin a").getAttribute("href"), "https://nbus-nanjo.jp/");
  await check("nanjo", ".bus-notice");
  await page.fill("#busDay", "2027-01-01");
  await ready();
  assert.match(await result(), /知念方面.*欠便/s);
  assert.match(await at(".bus-journey").innerText(), /次の停留所/);
  await check("sunrise", ".bus-notice");

  await at("[data-act=resetPoints]").click();
  await choose("from", "Naha Bus Terminal", "那覇バスターミナル");
  await choose("to", "屋慶名バスターミナル", "屋慶名バスターミナル");
  await at(".bus-notice.published").waitFor();
  assert.match(await result(), /沖縄バス/);
  await check("naha");
  await page.fill("#busDay", "2026-12-31");
  await ready();
  assert.match(await result(), /祝日ダイヤ/);
  await at("[data-act=busToday]").click();
  await ready();
  await page.evaluate(() => {
    window.testTime = Date.parse("2027-10-01T00:00:00+09:00");
    window.dispatchEvent(new Event("pageshow"));
  });
  await ready();
  assert.equal(await at("#busDay").inputValue(), "2027-10-01");
  assert.equal(await at(".bus-notice.published,.bus-journey").count(), 0);
  assert.match(await result(), /2027-09-30まで/);
  await check("expired", ".bus-notice");
  assert.deepEqual(new Set(requested), new Set(release.files.map((r, a) => `bus-days/${a}-${r.key}.bin`)));
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state])),
    /2027-01-01|那覇バスターミナル|石垣港|宮古空港/);
  await page.reload();
  await at(".outings").waitFor();
  assert.equal(await at(".bus-journey").count(), 0);
  // School comparisons use a separate date. The shared comparison is a
  // local fixture with only course IDs. No share or print leaves the page.
  const school = name => catalog.find(s => s.short === name);
  const modal = selector => at("#modal " + selector);
  const button = id => modal(`[data-act="${id}"]`);
  const schoolTrip = name => modal(`[data-act=compareRoute][data-key=bus][data-id="${school(name).index}"]`);
  const table = () => modal(".compare-table").innerText();
  const openSchools = async (names, origin) => {
    const ids = names.map(name => school(name).courses[0].id).join(",");
    await page.goto("about:blank");
    await page.goto(base + "#compare/" + ids);
    await page.evaluate(() => { window.print = () => {}; });
    await button("origin").click();
    await at("#placeQuery").fill(origin);
    await at("#places .place-row").filter({ hasText: origin }).first().click();
    await modal("#compareBusDay").waitFor();
    assert.equal(await at("#compareBusDay").inputValue(), release.edition);
    await button("compareBus").click();
    await modal('[data-act=compareBus][aria-busy=false]').waitFor();
    assert.equal(page.url(), base + "#compare/" + ids);
  };
  const compareDay = async day => {
    await at("#compareBusDay").fill(day);
    await modal('[data-act=compareBus][aria-busy=false]').waitFor();
    assert.equal(await at("#compareBusDay").inputValue(), day);
  };
  const sheet = async () => {
    await button("print").click();
    const html = await at("#printArea").innerHTML();
    assert.doesNotMatch(html, /県庁前|沖銀本店前|首里城公園入口|那覇バスターミナル|平安名<|石垣港離島ターミナル|登野城小学校前|compareBusDay|data-time=/);
    if (shots && !safari && width === 320 && html.includes("事業者資料")) {
      await page.pdf({ path: resolve(shots, "school-bus.pdf"), preferCSSPageSize: true });
    }
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    assert.equal(await at("#printArea").innerHTML(), "");
    return html;
  };
  const schoolShot = async (label, target) => {
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(
      ".planner,.bus-day,.compare-places,.dialog-body,.comparison-notes,.bus-notice,.bus-journey",
    )].filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 2).map(n => n.className)), [], label);
    if (shots) {
      await at(target).first().evaluate(e => e.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: resolve(shots, label + "-" + width + ".png") });
    }
    console.log(label, "ok");
  };
  await openSchools(["与勝","首里","那覇国際","那覇商業"], "那覇バスターミナル");
  assert.match(await table(), /沖縄バス 777/);
  await compareDay("2026-12-31");
  assert.match(await table(), /沖縄バス 27/);
  assert.doesNotMatch(await table(), /沖縄バス 777/);
  await schoolShot("comparison", "#compareBusDay");
  await schoolShot("columns", ".compare-stops");
  assert.match(await sheet(), /バス前後の徒歩.*事業者資料.*2026-12-31/s);
  await schoolTrip("与勝").click();
  await at(".bus-notice.published").waitFor();
  assert.equal(await at("#busDay").inputValue(), "2026-12-31");
  assert.match(await result(), /祝日ダイヤ.*沖縄バス 27/s);
  await schoolShot("published", ".bus-notice");
  await at(".time-card summary").click();
  await at('[data-time="depart"]').fill("08:15");
  await at("#busDay").fill("2027-01-12");
  await ready();
  assert.match(await result(), /沖縄バス 777/);
  assert.equal(await at('[data-time="depart"]').inputValue(), "");
  await at('.planner [data-act="reverse"]').click();
  await ready();
  assert.match(await at(".boarding").innerText(), /平安名/);
  assert.equal(await at("#busDay").inputValue(), "2027-01-12");
  await at(".section-head [data-act=back]").click();
  assert.equal(await at("#compareBusDay").inputValue(), "2027-01-12");
  assert.doesNotMatch(await table(), /2026-12-31/);
  await page.evaluate(() => {
    for (const day of ["2026-12-31","2027-01-12"]) {
      const control = document.getElementById("compareBusDay");
      control.value = day;
      control.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await modal('[data-act=compareBus][aria-busy=false]').waitFor();
  assert.match(await table(), /沖縄バス 777/);
  await schoolTrip("与勝").click();
  await ready();
  await at('.planner [data-act="outing"]').click();
  await at(".outings [data-act=transport][data-key=bus]").click();
  assert.equal(await at("#busDay").inputValue(), release.edition);
  await at('.outings [data-act="schoolTrip"]').click();
  await ready();
  assert.equal(await at("#busDay").inputValue(), "2027-01-12");
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage,history.state,location.href])),
    /2027-01-12|2026-12-31|那覇バスターミナル|08:15/);

  await openSchools(["首里"], "県庁前駅");
  assert.match(await table(), /徒歩 2分 ＋ 5分/);
  assert.match(await table(), /地図・日付未確認.*沖銀本店前.*首里城公園入口/s);
  assert.match(await sheet(), /バス前後の徒歩.*地図・日付未確認/s);
  await schoolTrip("首里").click();
  await ready();
  assert.match(await result(), /地図資料の候補.*沖銀本店前/s);
  await schoolShot("map-only", ".bus-notice");
  await at(".section-head [data-act=back]").click();
  await compareDay("2027-01-12");
  assert.match(await table(), /地図資料.*日付未確認/s);
  assert.doesNotMatch(await sheet(), /バス前後の徒歩/);
  await schoolTrip("首里").click();
  await ready();
  assert.equal(await at(".bus-journey").count(), 0);
  await at("#lineChoice").selectOption("0");
  assert.match(await result(), /沖銀本店前/);
  await at(".section-head [data-act=back]").click();
  assert.doesNotMatch(await sheet(), /バス前後の徒歩/);

  await openSchools(["八重山"], "石垣港離島ターミナル");
  assert.match(await table(), /東バス/);
  await schoolTrip("八重山").click();
  await ready();
  assert.match(await result(), /乗車.*石垣港離島ターミナル/s);
  await at(".section-head [data-act=back]").click();
  await page.evaluate(() => {
    window.testTime = Date.parse("2027-04-01T00:00:00+09:00");
    window.dispatchEvent(new Event("pageshow"));
  });
  await modal('[data-act=compareBus][aria-busy=false]').waitFor();
  await ready();
  assert.equal(await at("#compareBusDay").inputValue(), "2027-04-01");
  assert.equal(await at("#busDay").inputValue(), "2027-04-01");
  assert.equal(await at(".bus-journey").count(), 0);
  assert.doesNotMatch(await sheet(), /バス前後の徒歩/);
  assert.doesNotMatch(await table(), /東バス/);
  assert.match(await table(), /資料の対象外/);
  await schoolShot("restored", "#compareBusDay");
  assert.deepEqual(errors, []);
  console.log(safari ? "WebKit" : "Chromium", width, height, "passed");
} finally { await browser.close(); }
