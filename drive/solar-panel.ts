import { district } from "../locality.ts";
import {
  clockParts,
  hhmm,
  localInstant,
  minuteOfDay,
  skyPosition,
  solarDay,
  solarTimeline,
  type Locality,
  type SolarSample,
} from "./solar-time.ts";
import type { SolarLook } from "./solar-view.ts";
import "./solar-panel.css";

interface ClockControl {
  position: (s: SolarSample) => void;
  apply: (preset: string) => void;
  halt: () => boolean;
  resume: () => void;
  redraw: () => void;
}

const heading = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];

export function solarPanel(panel: HTMLElement, control: ClockControl) {
  const weather = panel.querySelector<HTMLSelectElement>("#weather")!;
  // The hidden selected item displays the clock. The explicit "edit" item
  // is always selectable, including from the native single-select on iOS.
  const active = document.createElement("option");
  active.value = "clock";
  active.hidden = true;
  weather.append(active, new Option("日時指定", "choose"));
  const hint = "時間帯・天候・日時指定";
  weather.setAttribute("aria-label", hint);
  weather.title = hint;
  const sheet = document.createElement("dialog");
  sheet.id = "solarSheet";
  sheet.setAttribute("aria-labelledby", "solarTitle");
  sheet.setAttribute("aria-describedby", "solarHelp");
  sheet.innerHTML = `
 <form>
 <div class="sunTitle">
   <button type="button" id="cancelSolar" aria-label="元に戻して閉じる">
    <svg viewBox="0 0 22 22" aria-hidden="true"><path d="m5 5 12 12M5 17 17 5"/></svg>
   </button>
   <div>
    <strong id="solarTitle">日差しを試す</strong>
    <div id="solarStatus"></div>
   </div>
   <button type="submit" id="setSolar">決定</button>
 </div>
 <div class="sunInputs">
   <input id="sunDay" type="date" aria-label="沖縄の日付" required>
   <input id="sunTime" type="time" aria-label="沖縄の時刻" required>
   <button type="button" id="sunNow">いま</button>
 </div>
 <div class="sunPath"><input id="sunSlide" type="range" min="0" max="1439" step="1" aria-label="１日の時刻"></div>
 <div class="sunStops">
   <button type="button" data-event="rise">日の出<span></span></button>
   <button type="button" data-event="noon">南中<span></span></button>
   <button type="button" data-event="set">日の入り<span></span></button>
 </div>
 <div class="sunView" role="group" aria-label="日差しを確認する向き">
   <button type="button" id="sunOriginal" aria-pressed="true">元の向き</button>
   <button type="button" id="sunLook" aria-pressed="false">太陽の方角</button>
 </div>
 <div id="solarHelp">沖縄の時刻は再生に合わせて進みます。<br>日の出と日の入りは天候や地形を含まない目安です。</div>
 <div data-ref>© OpenStreetMap contributors · 国土地理院 · PLATEAU<span class="coverBy"> · © ESA WorldCover 2021</span></div>
 </form>`;
  panel.append(sheet);
  const date = sheet.querySelector<HTMLInputElement>("#sunDay")!,
    time = sheet.querySelector<HTMLInputElement>("#sunTime")!,
    slider = sheet.querySelector<HTMLInputElement>("#sunSlide")!,
    stop = Array.from(
      sheet.querySelectorAll<HTMLButtonElement>(".sunStops button"),
    ),
    detail = sheet.querySelector<HTMLElement>("#solarStatus")!,
    now = sheet.querySelector<HTMLButtonElement>("#sunNow")!,
    confirm = sheet.querySelector<HTMLButtonElement>("#setSolar")!,
    form = sheet.querySelector("form")!,
    original = sheet.querySelector<HTMLButtonElement>("#sunOriginal")!,
    focus = sheet.querySelector<HTMLButtonElement>("#sunLook")!;
  const target: SolarLook = { azimuth: 0, altitude: 0, left: 0, top: 0 };
  let watching = false;
  function updatePlacement() {
    if (!sheet.open || !watching) return;
    const bounds = sheet.getBoundingClientRect();
    target.left = bounds.left;
    target.top = bounds.top;
    control.redraw();
  }
  const observer = new ResizeObserver(updatePlacement);
  function view(look: boolean) {
    watching = look;
    panel.classList.toggle("solarLook", look);
    focus.setAttribute("aria-pressed", String(look));
    original.setAttribute("aria-pressed", String(!look));
    if (look) updatePlacement();
    else if (sheet.open) control.redraw();
  }
  focus.onclick = () => view(true);
  original.onclick = () => view(false);
  const clock = solarTimeline();
  let point: Locality | undefined;
  let seconds = 0;
  let previousMode = weather.value;
  let snapshot: number | undefined;
  let resume = false;
  let marked = NaN;
  let month: number | undefined;
  let day = "";
  let station = "";
  function edit() {
    if (!point) return;
    const stamp = localInstant(date.value, time.value);
    focus.disabled = confirm.disabled = stamp === undefined;
    if (stamp === undefined) {
      if (watching) view(false);
      detail.textContent = "日付と時刻を入力してください";
      return;
    }
    if (day !== date.value) {
      day = date.value;
      const times = solarDay(stamp, point);
      for (const b of stop) {
        const value = times[b.dataset.event as keyof typeof times];
        b.value = value ?? "";
        b.disabled = !value;
        b.querySelector("span")!.textContent = value ?? "−";
      }
      if (times.rise && times.set) {
        const percent = (t: string) => (minuteOfDay(t) / 1439) * 100 + "%";
        sheet.style.setProperty("--rise", percent(times.rise));
        sheet.style.setProperty("--set", percent(times.set));
      }
    }
    const sun = skyPosition(stamp, point);
    const t = minuteOfDay(time.value);
    slider.value = String(t);
    slider.setAttribute("aria-valuetext", time.value);
    for (const b of stop) b.classList.toggle("atTime", b.value === time.value);
    const direction = heading[Math.round(sun.azimuth / 45) % 8];
    const place = station ? station + "　" : "";
    const rise = minuteOfDay(stop[0].value),
      set = minuteOfDay(stop[2].value);
    const light =
      t === rise
        ? direction + "・日の出"
        : t === set
          ? direction + "・日の入り"
          : t < rise
            ? "日の出前"
            : t > set
              ? "日没後"
              : direction +
                "・高度" +
                Math.max(0, Math.round(sun.altitude)) +
                "°";
    // At night there is no visible sun to follow. Preview the horizon
    // at today's rise or set, without changing the selected time of day.
    const event = t < rise ? stop[0] : t > set ? stop[2] : undefined;
    const anchor = event && localInstant(day, event.value);
    const aim = anchor === undefined ? sun : skyPosition(anchor, point);
    const label =
      t < rise ? "日の出の方角" : t > set ? "日の入りの方角" : "太陽の方角";
    if (focus.textContent !== label) focus.textContent = label;
    target.azimuth = aim.azimuth;
    target.altitude = event ? 0 : aim.altitude;
    detail.textContent = place + light;
    clock.anchor(stamp, seconds);
    control.redraw();
  }
  function setWhen(stamp: number) {
    const parts = clockParts(stamp);
    date.value = parts.date;
    time.value = parts.time;
    edit();
  }
  function finish(save: boolean, leave = false) {
    if (!sheet.open) return;
    if (!save) {
      clock.anchor(snapshot, seconds);
      weather.value = previousMode;
      if (snapshot === undefined && !leave) {
        clearMark();
        control.apply(previousMode);
      }
    } else weather.value = previousMode = "clock";
    observer.disconnect();
    sheet.close();
    view(false);
    panel.classList.remove("timing");
    if (leave) return;
    weather.focus({ preventScroll: true });
    marked = NaN;
    if (resume && !document.hidden) control.resume();
    control.redraw();
  }
  function open() {
    weather.value = previousMode;
    if (!point || sheet.open) return;
    resume = control.halt();
    snapshot = clock.read(seconds);
    day = "";
    station = district(point);
    setWhen(snapshot ?? Date.now());
    panel.classList.add("timing");
    sheet.showModal();
    observer.observe(sheet);
    observer.observe(panel);
  }
  weather.onchange = () => {
    if (weather.value === "choose" || weather.value === "clock") return open();
    previousMode = weather.value;
    clock.anchor(undefined, seconds);
    control.apply(previousMode);
    clearMark();
  };
  function clearMark() {
    month = undefined;
    delete panel.dataset.localTime;
    delete panel.dataset.solarAltitude;
    delete panel.dataset.solarAzimuth;
    marked = NaN;
    weather.title = hint;
  }
  date.oninput = time.oninput = edit;
  slider.oninput = () => {
    time.value = hhmm(+slider.value);
    edit();
  };
  for (const b of stop)
    b.onclick = () => {
      time.value = b.value;
      edit();
    };
  now.onclick = () => setWhen(Date.now());
  sheet.querySelector<HTMLButtonElement>("#cancelSolar")!.onclick = () =>
    finish(false);
  sheet.onkeydown = (e) => e.stopPropagation();
  sheet.oncancel = (ev) => {
    ev.preventDefault();
    finish(false);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!confirm.disabled) finish(true);
  };
  return {
    get month() {
      return month;
    },
    get look() {
      return watching ? target : undefined;
    },
    get open() {
      return sheet.open;
    },
    get preset() {
      return weather.value === "clock" ? "sun" : weather.value;
    },
    frame(at: Locality, elapsed: number) {
      seconds = elapsed;
      point = at;
      const sun = clock.position(elapsed, at);
      if (!sun) {
        if (!Number.isNaN(marked)) clearMark();
        return;
      }
      control.position(sun);
      const stamp = clock.read(seconds)!;
      if (marked !== Math.floor(stamp / 60000)) {
        marked = Math.floor(stamp / 60000);
        const { date, time } = clockParts(stamp);
        month = Number(date.slice(5, 7));
        active.textContent = time;
        weather.title = `沖縄 ${date} ${time}（日時指定で変更）`;
        panel.dataset.localTime = date + "T" + time;
        panel.dataset.solarAltitude = sun.altitude.toFixed(2);
        panel.dataset.solarAzimuth = sun.azimuth.toFixed(2);
      }
    },
    stop(transition: boolean) {
      finish(false, true);
      point = undefined;
      clearMark();
      if (clock.start === undefined) return;
      if (transition) {
        // Re-routing starts a new elapsed timeline at the current instant.
        clock.anchor(clock.read(seconds), 0);
      } else {
        clock.anchor(undefined, 0);
        weather.value = previousMode = "sun";
      }
    },
  };
}
