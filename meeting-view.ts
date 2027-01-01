import { renderSVG } from "uqr";
import { safe } from "./catalog.ts";
import type { Point } from "./explore.ts";
import {
  findMeetings,
  meetingArea,
  meetingGroups,
  meetingModes,
  meetingPlace,
  meetingUrl,
  readMeeting,
  type Meeting,
} from "./meeting.ts";
import { regions } from "./regions.ts";
import { icon, options } from "./ui.ts";
import "./meeting-view.css";
export { meetingOffer } from "./meeting.ts";

type Present = (title: string, html: string) => HTMLElement;
const venue = (p: Point, label: string) =>
  `<div class="meet-venue">
    <small>${label}　${safe(meetingArea(p))}・${safe(p.kind)}</small>
    <strong>${safe(p.name)}</strong>
  </div>`;

export function receiveMeeting(
  present: Present,
  fragment: string,
  accept: (meeting: Meeting, ownOrigin: boolean) => void,
) {
  const meeting = readMeeting(fragment);
  if (!meeting) {
    present("待ち合わせ場所を確認できません",
      `<p>リンクが途中で切れているか、場所や移動手段が対象外です。施設名から探すこともできます。</p>
      <button class="primary full" data-act="choosePoint" data-key="to">${icon("search", 18)}目的地を探す</button>`);
    return;
  }
  const { to, route } = meeting;
  const body = present(route ? "共有された行き方" : "待ち合わせ場所",
    `<div class="meet-card">
      ${route ? venue(route.from, "出発地") + `<div class="meet-mode">${icon(route.mode, 17)}${meetingModes[route.mode]}</div>` : ""}
      ${venue(to, "目的地")}
    </div>
    <p>地図上の代表点です。建物の入口や集合の目印は、相手とご確認ください。</p>
    ${route ? '<p class="hint">この端末で再検索します。経由地・時刻・速度は含まれません。経路が見つからない場合もあります。</p>' : ""}
    <button type="button" class="primary full" id="meetAccept">${icon(route ? "route" : "pin", 18)}${route ? "この２地点で検索" : "目的地にして開く"}</button>
    <button type="button" class="light full" id="meetFrom">${icon("search", 18)}${route ? "自分の出発地を選ぶ" : "ここまでの行き方を調べる"}</button>`);
  body.querySelector<HTMLButtonElement>("#meetAccept")!.onclick = () => accept(meeting, false);
  body.querySelector<HTMLButtonElement>("#meetFrom")!.onclick = () => accept(meeting, true);
}

export function offerMeeting(
  present: Present,
  offer: Meeting | undefined,
  via: boolean | "stop",
  useDestination: (point: Point) => void,
) {
  let query = "", area = "", group = "";
  function choose(focus?: Point) {
    const body = present("待ち合わせ場所を選ぶ",
      `<p class="hint">リンクを作れるのは一覧の施設だけです。自宅・現在地・住所・保存した場所は使いません。</p>
      <div class="meet-filters">
        <label class="search">${icon("search", 18)}
          <input type="search" id="meetQuery" aria-label="待ち合わせ場所を検索" autocomplete="off" spellcheck="false" placeholder="施設名・駅名・地名">
        </label>
        <select id="meetArea" aria-label="地域">${options(regions.slice(0, 4).map((label, i) => [String(i), label] as const), area, "全地域")}</select>
        <select id="meetGroup" aria-label="施設の種類">${options([...meetingGroups], group, "すべての種類")}</select>
      </div>
      <p id="meetCount" class="hint" role="status"></p>
      <div id="meetList"></div>`);
    const search = body.querySelector<HTMLInputElement>("#meetQuery")!;
    const region = body.querySelector<HTMLSelectElement>("#meetArea")!;
    const kind = body.querySelector<HTMLSelectElement>("#meetGroup")!;
    const list = body.querySelector<HTMLElement>("#meetList")!;
    search.value = query;
    function update() {
      query = search.value;
      area = region.value;
      group = kind.value;
      const rows = findMeetings(query, area, group);
      body.querySelector("#meetCount")!.textContent = rows.length
        ? rows.length + "件　場所を選んで共有内容を確認"
        : "候補がありません。地域や種類を変えるか、短い名前でお試しください。";
      list.innerHTML = rows.map(([id, p]) =>
        `<button type="button" data-venue="${id}">
          <span>${safe(p.name)}<small>${safe(meetingArea(p))}・${safe(p.kind)}</small></span>
          ${icon("right", 17)}
        </button>`).join("");
    }
    search.oninput = region.onchange = kind.onchange = update;
    list.onclick = (event) => {
      const id = (event.target as Element).closest<HTMLButtonElement>("[data-venue]")?.dataset.venue;
      const to = id && meetingPlace(id);
      if (to) confirm(offer?.to === to ? offer : { to });
    };
    update();
    if (focus) {
      const previous = [...list.querySelectorAll<HTMLButtonElement>("[data-venue]")]
        .find(button => meetingPlace(button.dataset.venue!) === focus);
      previous?.focus();
    }
  }
  function confirm(meeting: Meeting) {
    const { to, route } = meeting;
    const body = present("待ち合わせリンクを作る",
      `<div class="meet-card">${venue(to, "目的地")}</div>
      ${route ? `<label class="check meet-choice"><input id="meetRoute" type="checkbox" autocomplete="off">
        <span>出発地と移動手段も含める<small>${safe(route.from.name)} から ${meetingModes[route.mode]}</small></span>
      </label>` : ""}
      <p class="meet-scope" id="meetScope" role="status"></p>
      <div class="meet-actions">
        <button type="button" class="primary" id="meetCopy">${icon("copy", 17)}リンクをコピー</button>
        ${typeof navigator.share === "function" ? `<button type="button" class="light" id="meetShare">${icon("share", 17)}共有</button>` : ""}
      </div>
      <div id="meetFeedback" role="status"></div>
      <label hidden id="meetManual">リンクを選択してコピーしてください<input readonly></label>
      <details class="code-share"><summary>スマホで読み取る二次元コード</summary>
        <div class="code-box" role="img" aria-label="待ち合わせリンクの二次元コード"></div>
      </details>
      <p class="hint">リンクを知る人は誰でも開けます。自宅・現在地・住所・保存した場所や時刻は含みません。</p>
      ${meeting !== offer ? `<button type="button" id="meetUse" class="light full">${icon("pin", 17)}この場所を目的地にする</button>` : ""}
      <button type="button" class="text-link full" id="meetOther">${icon("search", 16)}ほかの待ち合わせ場所を探す</button>`);
    const include = body.querySelector<HTMLInputElement>("#meetRoute");
    const code = body.querySelector<HTMLDetailsElement>(".code-share")!;
    const box = body.querySelector<HTMLElement>(".code-box")!;
    const feedback = body.querySelector<HTMLElement>("#meetFeedback")!;
    const manual = body.querySelector<HTMLLabelElement>("#meetManual")!;
    const field = manual.querySelector("input")!;
    let revision = 0;
    function reset() {
      revision++;
      // A previously displayed code or manual URL must not outlive opt-in.
      code.open = false;
      box.replaceChildren();
      manual.hidden = true;
      field.value = feedback.textContent = "";
      body.querySelector("#meetScope")!.textContent = include?.checked
        ? "２地点と移動手段を共有します。相手の端末で経路を再検索します。"
        : via && meeting === offer
          ? via === "stop"
            ? "目的地だけを共有します。出発地と立ち寄り先は含みません。"
            : "目的地だけを共有します。出発地と経由する駐車場は含みません。"
          : "目的地だけを共有します。";
    }
    if (include) {
      include.checked = false;
      include.onchange = reset;
    }
    reset();
    const link = () => meetingUrl(meeting, document.baseURI, !!include?.checked);
    async function provide(native: boolean) {
      const url = link();
      if (!url) return;
      const current = ++revision;
      feedback.textContent = "";
      try {
        if (native) await navigator.share({ title: "沖縄で待ち合わせ", url });
        else await navigator.clipboard.writeText(url);
        if (current === revision && !native) feedback.textContent = "リンクをコピーしました";
      } catch (error) {
        if (current !== revision || !body.isConnected) return;
        if (native) {
          if (!(error instanceof DOMException && error.name === "AbortError"))
            feedback.textContent = "共有メニューを開けませんでした。リンクのコピーをお試しください。";
          return;
        }
        manual.hidden = false;
        field.value = url;
        field.select();
      }
    }
    body.querySelector<HTMLButtonElement>("#meetCopy")!.onclick = () => void provide(false);
    const share = body.querySelector<HTMLButtonElement>("#meetShare");
    if (share) share.onclick = () => void provide(true);
    code.ontoggle = () => {
      if (!code.open) return;
      const url = link();
      if (!url) return;
      box.innerHTML = renderSVG(url, { ecc: "M", border: 4 });
      box.scrollIntoView({ block: "nearest" });
    };
    const use = body.querySelector<HTMLButtonElement>("#meetUse");
    if (use) use.onclick = () => useDestination(to);
    body.querySelector<HTMLButtonElement>("#meetOther")!.onclick = () => choose(to);
  }
  if (offer) confirm(offer);
  else choose();
}
