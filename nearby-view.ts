import { carDeparture } from "./parking-legs.ts";
import { afterPress } from "./place-activation.ts";
import { areaOf } from "./map-state.ts";
import { safe } from "./catalog.ts";
import { icon } from "./ui.ts";
import { request } from "./session.ts";
import { routeLocation, walkingPoint, type Point } from "./explore.ts";
import type { Planner } from "./route-view.ts";
import { byRoad, eligible } from "./nearby.ts";

// Scope both the event and any pending reply to this one place dialog.
// Additional indexes can arrive during a search. Re-run an explicit request
// when they change the list, but never reorder a new query or a new dialog.
export function placeTimes(
  field: HTMLInputElement,
  list: HTMLElement,
  panel: HTMLElement,
  anchor: Point | undefined,
  reverse: boolean,
  planner: Pick<Planner, "motor" | "kph" | "pace" | "noSteps"> & {
    mode: Planner["mode"] | "car";
  },
  section?: "立ち寄り先" | "駐車場",
) {
  const motor = planner.mode === "car" || !!planner.motor;
  if (!anchor || (!motor && planner.mode !== "walk")) return;
  const after = afterPress(field);
  const endpoint = (p: Point, start: boolean) =>
    routeLocation(!motor ? walkingPoint(p) : start ? carDeparture(p) : p);
  const ref = endpoint(anchor, !reverse);
  const speed = motor ? (planner.kph ?? 30) : planner.pace;
  const mode = motor ? "車" : "徒歩";
  const label = motor ? "車の時間で比較" : "徒歩時間で比較";
  const point = section ? section + (reverse ? "まで" : "から") : reverse ? "目的地" : "出発地";
  panel.innerHTML = `<div class="near-order">
    <div><small>${point}</small><b>${safe(anchor.name)}</b></div>
    <button type="button" class="near-sort" aria-pressed="false">${icon(motor ? "car" : "walk", 17)}<span>${label}</span></button>
  </div><p role="status" class="near-status" hidden></p>`;
  const button = panel.querySelector("button")!;
  const text = button.querySelector("span")!;
  const notice = panel.querySelector("p")!;
  const accessible = anchor.name + (reverse ? "まで" : "から");
  let token = 0,
    lastQuery = "",
    requested = false,
    failed = false,
    rows: HTMLElement[] = [],
    targets: (ReturnType<typeof routeLocation> | undefined)[] = [];
  let sorted: ReturnType<typeof byRoad> | undefined;
  const valid = () =>
    panel.isConnected &&
    panel.closest("dialog")?.open &&
    field.value.trim() === lastQuery;
  const unavailable =
    "道路データを読み込めません。再度お試しいただくか、候補をそのまま選べます。";
  function status(s: string, busy = false) {
    if (notice.textContent !== s) notice.textContent = s;
    notice.hidden = !s;
    button.setAttribute("aria-pressed", String(requested));
    button.setAttribute("aria-busy", String(busy));
    button.setAttribute("aria-disabled", String(busy));
    const caption = busy ? "計算中…" : requested ? "元の順に戻す" : label;
    if (text.textContent !== caption) text.textContent = caption;
    button.setAttribute(
      "aria-label",
      requested ? text.textContent : label + "（" + accessible + "）",
    );
  }
  function show() {
    if (!sorted) return;
    const measured = sorted.filter((r) => r.time);
    if (!measured.length) {
      requested = false;
      status(
        "つながる経路が見つかりません。別の場所を選ぶか、地図で位置を調整できます。",
      );
      return;
    }
    list.classList.add("near-ranked");
    const flagged = measured.filter((r) => r.warning).length;
    for (const r of sorted) {
      const row = rows[r.i];
      const badge = document.createElement("span");
      badge.className = "near-time";
      const content = row.children[1];
      if (r.time && r.displacement) {
        badge.innerHTML = `<b>${r.time}</b><small>${r.distance}</small>`;
        const [a, b] = r.displacement;
        if (r.warning) {
          const gap = document.createElement("small");
          gap.className = "near-warning";
          gap.append("道路までのずれ");
          const offsets = document.createElement("span");
          for (const word of [`出発側${a} m`, `到着側${b} m`]) {
            const side = document.createElement("span");
            side.textContent = word;
            if (offsets.childElementCount) offsets.append("・");
            offsets.append(side);
          }
          gap.append(offsets);
          content.append(gap);
        }
      } else {
        const target = targets[r.i];
        badge.textContent =
          target && areaOf(ref) !== areaOf(target)
            ? "地域外"
            : !target || !eligible(ref, target)
              ? "同じ地点"
              : "経路なし";
        badge.classList.add("near-missing");
      }
      row.insertBefore(badge, row.lastElementChild);
      list.append(row);
    }
    const basis = motor
      ? `平均${speed} km/h`
      : `分速${speed} m${planner.noSteps ? "・階段を避ける" : ""}`;
    const order = !flagged
      ? "道路距離順に表示。"
      : flagged === measured.length
        ? "全件で道路までのずれが大きいため、参考値です。"
        : `ずれが大きい${flagged}件を後に分け、それぞれ道路距離順に表示。`;
    status(
      `${mode} ${basis}で${measured.length}件を比較。${order}道路までの移動は含みません。`,
    );
  }
  async function compare() {
    const current = ++token;
    requested = true;
    failed = false;
    if (sorted) {
      show();
      return;
    }
    status("", true);
    const choices = targets.filter(p => p !== undefined);
    const r = await request({
      mode: "nearby",
      from: ref,
      area: areaOf(ref),
      targets: choices,
      noSteps: planner.noSteps,
      pace: planner.pace,
      motor,
      reverse,
    });
    after(() => {
      if (token !== current || !valid()) return;
      const values = r.nearby;
      if (!values || values.length !== choices.length || rows.length !== targets.length) {
        requested = false;
        failed = true;
        status(unavailable);
        return;
      }
      let i = 0;
      sorted = byRoad(targets.map(point => point ? values[i++] : null), motor, speed);
      show();
    });
  }
  button.onclick = () => {
    if (!valid() || button.getAttribute("aria-busy") === "true") return;
    if (!requested) {
      void compare();
      return;
    }
    requested = false;
    list.classList.remove("near-ranked");
    for (const row of rows) {
      row.querySelector(".near-time")?.remove();
      row.querySelector(".near-warning")?.remove();
      list.append(row);
    }
    status("");
  };
  return (ps: Point[]) => {
    token++;
    if (field.value.trim() !== lastQuery) {
      requested = false;
      failed = false;
    }
    lastQuery = field.value.trim();
    // Check availability at the same gates the trip will use. A station
    // and its reviewed walking entrance can denote the same road point.
    // As in stopRoutes, reject the same adjacent stop before resolving a
    // separate car exit or pedestrian gate. Keep the row for manual selection.
    targets = ps.map((p) =>
      section === "立ち寄り先" && areaOf(anchor) === areaOf(p) && !eligible(anchor, p)
        ? undefined : endpoint(p, reverse));
    rows = Array.from(list.querySelectorAll(".place-row"));
    sorted = undefined;
    list.classList.remove("near-ranked");
    panel.hidden = !targets.some((p) => p && eligible(ref, p));
    if (panel.hidden) requested = false;
    if (requested) void compare();
    else status(failed ? unavailable : "");
  };
}
