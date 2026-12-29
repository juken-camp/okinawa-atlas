// Run after building. Fulfil *all* requests from dist/ under a nested path,
// including the document on the production hostname. There is no server,
// external request, system clipboard access, geolocation or actual sharing.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve, sep } from "node:path";
import { chromium, webkit } from "playwright";
import { renderSVG } from "uqr";

const base = "https://okinawa-map.jp/preview/atlas/";
const root = resolve(process.env.DIST || "dist");
const shots = process.env.SHOTS;
const webgl = process.env.WEBGL === "1";
const safari = process.env.ENGINE === "webkit";
const browser = safari
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: webgl ? ["--enable-unsafe-swiftshader"] : ["--disable-gpu", "--disable-webgl"],
    });
if (shots) mkdirSync(shots, { recursive: true });

async function run(width) {
  const height = Number(process.env.HEIGHT) || (width <= 320 ? 568 : width <= 840 ? 852 : 896);
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: width <= 840, hasTouch: width <= 840,
    timezoneId: "Asia/Tokyo", locale: "ja-JP", serviceWorkers: "block",
  });
  context.setDefaultTimeout(60_000);
  const errors = [], requests = [], outside = [];
  let offline = false;
  context.on("page", p => p.on("pageerror", e => errors.push(String(e))));
  await context.route("**/*", async route => {
    const request = route.request();
    const u = new URL(request.url());
    if (u.origin !== new URL(base).origin) {
      outside.push(u.href);
      // Simulate a history observer in a tab opened without a share.
      // Never load a real third-party script or send any of its events.
      if (u.origin === "https://www.googletagmanager.com") return route.fulfill({
        contentType: "application/javascript",
        body: `{
          const observed = window.probe.observed = [location.href];
          const log = e => observed.push(location.href, e.newURL || "");
          addEventListener("popstate", log, true);
          addEventListener("hashchange", log, true);
          const replace = history.replaceState.bind(history);
          history.replaceState = (...args) => {
            observed.push(location.href, String(args[2]));
            return replace(...args);
          };
        }`,
      });
      return route.abort();
    }
    const path = u.pathname.slice(new URL(base).pathname.length);
    requests.push(path);
    if (offline && /meeting-view-.*\.js$/.test(path)) return route.abort();
    const file = resolve(root, path || "index.html");
    if (!u.href.startsWith(base) || !file.startsWith(root + sep) ||
        /#|泉崎|[0-9]{2,3}\.\d{4}/.test(request.headers().referer || "") ||
        /route\/m1|泉崎|非公開|那覇空港|首里城|[0-9]{2,3}\.\d{4}/.test(decodeURI(u.pathname + u.search))) {
      errors.push(u.pathname + u.search);
      return route.abort();
    }
    try { return await route.fulfill({ path: file }); }
    catch (e) {
      if (e.code === "ENOENT") errors.push(file);
      return route.abort().catch(() => {});
    }
  });
  await context.addInitScript(enabled => {
    if (location.protocol !== "https:") return;
    if (!enabled) {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        return kind.includes("webgl") ? null : get.call(this, kind, ...args);
      };
    }
    const probe = window.probe = { writes: [], shares: [], gps: 0, denied: false };
    Object.defineProperties(navigator, {
      clipboard: { value: { async writeText(url) {
        if (probe.denied) throw new DOMException("denied", "NotAllowedError");
        probe.writes.push(url);
      } } },
      share: { configurable: true, value: async data => {
        probe.shares.push(data);
        throw new DOMException("cancel", "AbortError");
      } },
      geolocation: { value: { getCurrentPosition() { probe.gps++; } } },
    });
    if (!localStorage.length) {
      localStorage.setItem("atlas.home.v1", JSON.stringify({ lat: 26.21293, lon: 127.6791 }));
      localStorage.setItem("atlas.places.v1", JSON.stringify([{
        alias: "非公開の宿", point: { name: "那覇空港", kind: "空港", lon: 127.65117, lat: 26.20629 },
      }]));
    }
  }, webgl);
  let page = await context.newPage();
  const probe = () => page.evaluate(() => window.probe);
  const state = () => page.evaluate(() => ({
    url: location.href, state: history.state, local: JSON.stringify(localStorage),
    session: JSON.stringify(sessionStorage), gps: window.probe.gps,
  }));
  const open = () => page.getByRole("button", { name: "待ち合わせ場所を共有" }).click();
  const close = async () => {
    await page.keyboard.press("Escape");
    await page.locator("#modal").waitFor({ state: "hidden" });
  };
  const choose = async (end, q, expected) => {
    await page.click(".every-end." + end + " [data-act=choosePoint]");
    await page.fill("#placeQuery", q);
    await page.locator("#places .place-row").filter({ hasText: expected }).first().click();
    await page.locator("#travelResult .busy").waitFor({ state: "hidden" });
  };
  const check = async key => {
    const bad = await page.evaluate(() => [...document.querySelectorAll(
      ".outing-head,.planner,.dialog-top,.dialog-body,.meet-filters,.meet-actions,.meet-card,#meetList,.entry-choices,.trip,#places",
    )].filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 2).map(n => n.className));
    assert.deepEqual(bad, [], key);
    const offCentre = await page.evaluate(() => {
      const modal = document.querySelector("#modal[open]");
      if (!modal) return 0;
      const box = modal.getBoundingClientRect();
      return Math.abs(box.left + box.right - innerWidth);
    });
    assert.ok(offCentre <= 2, key + " off centre");
    if (shots) await page.screenshot({ path: resolve(shots, width + "-" + key + ".png") });
  };
  try {
    await page.goto(base + "#route");
    await page.waitForSelector(".outing-head");
    const initial = await state();
    assert.ok(!requests.some(s => s.includes("meeting-view")));
    assert.equal(initial.url, base + "#route");
    assert.equal(await page.evaluate(() => window.dataLayer[1][2].page_location), base);
    await check("planner");
    await open();
    await page.waitForSelector("#meetList button");
    assert.equal(await page.locator("#meetList button").count(), 157);
    await check("catalogue");
    for (const [query, venue] of [["Onoyama Park", "p20"], ["Onoyama Park Station", "r04"]]) {
      await page.fill("#meetQuery", query);
      assert.equal(await page.locator("#meetList button").first().getAttribute("data-venue"), venue);
    }
    await page.fill("#meetQuery", "");
    await page.selectOption("#meetArea", "3");
    await page.selectOption("#meetGroup", "af");
    await page.fill("#meetQuery", "ISG");
    await page.click('[data-venue="a04"]');
    assert.equal(await page.locator("#meetRoute").count(), 0);
    assert.deepEqual((await probe()).writes, []);
    await page.click("#meetUse");
    assert.match(await page.innerText(".every-end.to"), /新石垣空港/);
    await page.click("[data-act=resetPoints]");
    await choose("from", "那覇空港", "那覇空港");
    await choose("to", "首里城", "首里城");
    await page.click('[data-act=transport][data-key="car"]');
    await page.waitForSelector(".walk-top");
    await page.selectOption("#carSpeed", "50");
    await open();
    await page.waitForSelector("#meetRoute");
    assert.equal(await page.isChecked("#meetRoute"), false);
    assert.deepEqual((await probe()).shares, []);
    assert.deepEqual((await probe()).writes, []);
    await check("confirm");
    const single = base + "#route/m1/v02";
    const pair = base + "#route/m1/car/a01/v02";
    await page.click("#meetCopy");
    assert.deepEqual((await probe()).writes, [single]);
    const checkCode = async (url, key) => {
      await page.click(".meeting-dialog summary");
      await page.waitForSelector(".code-box svg");
      assert.equal(await page.locator(".code-box svg path").last().getAttribute("d"),
        [...renderSVG(url, { ecc: "M", border: 4 }).matchAll(/ d="([^"]+)"/g)].at(-1)[1]);
      const visible = await page.locator(".code-box svg").evaluate(svg => {
        const clip = svg.closest(".dialog-body").getBoundingClientRect();
        const { top, bottom } = svg.getBoundingClientRect();
        return top >= clip.top - 1 && bottom <= clip.bottom + 1;
      });
      assert.ok(visible, "QR code clipped");
      await check(key);
    };
    await checkCode(single, "single");
    await page.focus("#meetRoute");
    await page.keyboard.press("Space");
    assert.equal(await page.isChecked("#meetRoute"), true);
    assert.equal(await page.locator(".code-box svg").count(), 0);
    await checkCode(pair, "code");
    await page.click("#meetCopy");
    await page.click("#meetShare");
    assert.deepEqual((await probe()).writes, [single, pair], "cancelling native share must never copy");
    assert.deepEqual((await probe()).shares, [{ title: "沖縄で待ち合わせ", url: pair }]);
    await page.evaluate(() => { window.probe.denied = true; });
    await page.click("#meetCopy");
    await page.waitForSelector("#meetManual input");
    assert.equal(await page.inputValue("#meetManual input"), pair);
    await page.uncheck("#meetRoute");
    assert.equal(await page.inputValue("#meetManual input"), "");
    assert.equal(await page.locator(".code-box svg").count(), 0);
    await close();
    await open();
    assert.equal(await page.isChecked("#meetRoute"), false);
    await close();
    await page.evaluate(() => { Object.defineProperty(navigator, "share", { value: undefined }); });
    await choose("from", "那覇市泉崎1-1-1", "住居表示");
    await open();
    await page.waitForSelector("#meetCopy");
    assert.doesNotMatch(await page.innerText("#modal"), /非公開|泉崎|1-1-1/);
    assert.equal(await page.locator("#meetRoute").count(), 0);
    assert.equal(await page.locator("#meetShare").count(), 0);
    await close();
    await page.click("[data-act=swapPoints]");
    await open();
    await page.waitForSelector("#meetList button");
    assert.equal(await page.locator("#meetCopy").count(), 0);
    assert.doesNotMatch(await page.innerText("#modal"), /泉崎1丁目1番1号/);
    await close();
    await page.click("[data-act=swapPoints]");
    await page.click("[data-act=outingHome]");
    await open();
    await page.waitForSelector("#meetCopy");
    assert.equal(await page.locator("#meetRoute").count(), 0);
    await close();
    await page.click(".outing-shortcuts [data-act=book]");
    await page.click('[data-act=bookTo]');
    assert.match(await page.innerText(".every-end.to"), /非公開の宿/);
    await open();
    await page.waitForSelector("#meetList button");
    assert.doesNotMatch(await page.innerText("#modal"), /非公開の宿/);
    assert.equal(await page.locator("#meetCopy").count(), 0);
    await close();
    assert.deepEqual(await state(), initial);
    // Pasting a valid or invalid link into the current tab must not expose
    // the original fragment via location, history wrappers or hashchange.
    assert.ok((await probe()).observed.length > 0);
    await page.goto(pair);
    await page.waitForSelector("#meetAccept");
    await close();
    assert.match(await page.innerText(".every-end.to"), /非公開の宿/);
    await page.goto(pair + "?malformed=1");
    await page.getByText("待ち合わせ場所を確認できません", { exact: true }).waitFor();
    await close();
    assert.doesNotMatch(JSON.stringify((await probe()).observed), /route\/|malformed/);
    assert.deepEqual(await state(), initial);
    await page.close();

    page = await context.newPage();
    const first = requests.length, previousExternal = outside.length;
    offline = true;
    await page.goto(pair);
    const retry = page.getByRole("button", { name: "再試行" });
    await retry.waitFor();
    assert.deepEqual(await state(), initial);
    offline = false;
    await retry.click();
    await page.waitForSelector("#meetAccept");
    assert.deepEqual(await state(), initial);
    assert.equal(await page.evaluate(() => "dataLayer" in window), false);
    assert.ok(outside.slice(previousExternal).every(s => !s.includes("googletagmanager")));
    assert.ok(!requests.slice(first).some(s => /car-\d\.bin/.test(s)));
    assert.ok(await page.locator("#modal #notice").isHidden());
    await check("receive");
    await page.click("#meetAccept");
    await page.waitForSelector(".walk-top");
    assert.match(await page.innerText(".every-end.from"), /那覇空港/);
    assert.match(await page.innerText(".every-end.to"), /首里城/);
    assert.equal(await page.inputValue("#carSpeed"), "30");
    await check("restored");
    await page.reload();
    await page.waitForSelector(".outing-head");
    assert.ok(await page.locator("#modal").isHidden());
    assert.doesNotMatch(await page.innerText(".every-pair"), /那覇空港|首里城/);
    await page.goto(pair);
    await page.click("#meetFrom");
    await page.waitForSelector("#placeQuery");
    await page.fill("#placeQuery", "Kencho-mae Station");
    await page.locator("#places .place-row").filter({ hasText: "県庁前駅" }).first().click();
    await page.waitForSelector(".walk-top");
    assert.match(await page.innerText(".every-end.from"), /県庁前駅/);
    await open();
    await page.check("#meetRoute");
    await page.click("#meetCopy");
    assert.deepEqual((await probe()).writes, [base + "#route/m1/car/r07/v02"]);
    await close();
    await page.goto(single);
    await page.click("#meetAccept");
    assert.match(await page.innerText(".every-end.from"), /出発地を検索/);
    assert.match(await page.innerText(".every-end.to"), /首里城/);
    // A passenger entrance is usable for routing, but cannot turn into a
    // shared coordinate or silently become the associated public venue.
    await page.click("[data-act=resetPoints]");
    await page.click('[data-act=transport][data-key="walk"]');
    await choose("from", "那覇空港", "那覇空港");
    await choose("to", "那覇空港駅", "那覇空港駅");
    await page.locator("#travelResult .walk-top").filter({ hasText: "249 m" }).waitFor();
    assert.match(await page.innerText(".every-end.to"), /那覇空港駅 連絡通路口/);
    await page.getByRole("button", { name: /出発側の出入口を選ぶ.*那覇空港/ }).click();
    assert.equal(await page.inputValue("#placeQuery"), "那覇空港 出入口");
    const rows = page.locator("#places .place-row");
    await rows.filter({ hasText: "3階 11番" }).waitFor();
    assert.equal(await rows.count(), 3);
    await check("airport-doors");
    await rows.filter({ hasText: "2階 3番" }).click();
    await page.locator("#travelResult .walk-top").filter({ hasText: "137 m" }).waitFor();
    assert.match(await page.innerText(".entry-note"), /駅や施設の中の移動は含みません/);
    await check("airport-walk");
    await open();
    await page.waitForSelector("#meetCopy");
    assert.equal(await page.locator("#meetRoute").count(), 0);
    await close();
    await page.click('[data-act=transport][data-key="car"]');
    await page.locator(".entry-note").filter({ hasText: "乗降専用" }).waitFor();
    await page.click('[data-act=transport][data-key="rail"]');
    await choose("to", "Naha Bus Terminal", "那覇バスターミナル");
    await choose("from", "なはくうこうえき", "那覇空港駅");
    await page.locator("#travelResult .trip").filter({ hasText: "175 m" }).waitFor();
    assert.match(await page.innerText("#travelResult"), /約14分/);
    assert.match(await page.innerText(".trip"), /旭橋駅 で降車/);
    assert.match(await page.innerText(".trip"), /連絡通路から/);
    assert.match(await page.innerText(".trip"), /駅の出入口と歩道橋の間は計算に含みません/);
    assert.doesNotMatch(await page.innerText("#travelResult"), /未計算区間は計 0 m/);
    await page.locator(".trip").scrollIntoViewIfNeeded();
    await check("asahibashi");
    await choose("to", "泊港", "とまりん");
    assert.match(await page.innerText(".every-end.to"), /とまりん/);
    await page.click("[data-act=resetPoints]");
    await page.click('[data-act=transport][data-key="walk"]');
    await choose("from", "宮古空港", "宮古空港");
    await choose("to", "SHI", "下地島空港");
    await page.getByRole("button", { name: /到着側の旅客棟付近のバス停を選ぶ.*下地島空港/ }).click();
    const stop = rows.filter({ hasText: "中央交通" });
    await stop.waitFor();
    assert.equal(await rows.count(), 2);
    assert.match(await stop.innerText(), /2022年度資料/);
    await check("shimojishima");
    await stop.click();
    await page.locator("#travelResult .walk-top").filter({ hasText: "19.2 km" }).waitFor();
    assert.match(await page.innerText(".every-end.to"), /みやこ下地島空港/);
    assert.deepEqual(await state(), initial);
    for (const suffix of ["/car/a01/", "/rail/a01/a04", "/bus/a04/f01", "/v99", "/a01?escaped=broken"]) {
      await page.goto(base + "#route/m1" + suffix);
      await page.getByText("待ち合わせ場所を確認できません", { exact: true }).waitFor();
      assert.equal(await page.locator("#meetAccept").count(), 0);
      assert.doesNotMatch(await page.innerText("#modal"), /escaped|broken|那覇空港/);
      assert.deepEqual(await state(), initial);
      await close();
    }
    assert.deepEqual(errors, []);
    assert.ok(!requests.some(s => /drive\.html|launcher-|\/drive-/.test(s)));
    assert.ok(outside.every(s => s.startsWith("https://www.googletagmanager.com/gtag/js") ||
      s.startsWith("https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/")));
    console.log("PASS", safari ? "WebKit" : "Chromium", width, height,
      "WebGL", webgl, "local assets", requests.length, "external blocked", outside.length);
  } catch (error) {
    console.error("FAIL", width, errors, await page.locator("body").innerText().then(s => s.slice(-400)).catch(() => ""));
    if (shots) await page.screenshot({ path: resolve(shots, width + "-fail.png"), timeout: 5000 }).catch(() => {});
    throw error;
  } finally { await context.close(); }
}
try {
  for (const width of (process.env.WIDTHS || "320 393 1366").trim().split(/\s+/).map(Number)) await run(width);
} finally { await browser.close(); }
