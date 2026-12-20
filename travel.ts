import { explore, schoolPoint, safe, type Point } from "./explore";
const point = (name: string, lon: number, lat: number): Point => ({
  name,
  lon,
  lat,
  kind: "スポット",
});
const station = point("県庁前駅", 127.67933, 26.21438);
export const samples = [
  [station, point("牧志駅", 127.69259, 26.21719)],
  [
    point("安良波公園", 127.75892, 26.3039),
    point("デポアイランド", 127.7548, 26.31607),
  ],
  [station, point("波上宮", 127.67114, 26.22056)],
  [
    point("宮古神社", 125.28049, 24.80769),
    point("パイナガマ海空すこやか公園", 125.26941, 24.80102),
  ],
  [
    point("美崎町", 124.15603, 24.33906),
    point("石垣島鍾乳洞", 124.15434, 24.36185),
  ],
  [
    point("名護市役所", 127.97761, 26.59161),
    point("名護博物館", 127.98791, 26.59791),
  ],
  [
    point("糸満市役所（バス停）", 127.66495, 26.1291),
    point("道の駅いとまん（バス停）", 127.66096, 26.13872),
  ],
  [
    point("兼城港", 126.75317, 26.34141),
    point("久米島博物館", 126.76372, 26.34169),
  ],
];
const el = (id: string) => document.getElementById(id)!;
export function planner(
  show: (s: string) => void,
  run: (a: Point, b: Point) => void,
  pick: (label: string, done: (p?: Point) => void, near?: Point) => void,
  gps: (p: Point) => void,
) {
  const ends: (Point | undefined)[] = [];
  let current = false;
  function render() {
    const row = (n: number) =>
      `<div class="waypoint"><button id="point${n}"><small>${n ? "目的地" : "出発地"}</small><b>${!n && current ? "現在地" : safe(ends[n]?.name || "住所・場所を検索")}</b></button><button id="pick${n}" aria-label="${n ? "目的地" : "出発地"}を地図で指定">地図で指定</button></div>`;
    show(`<div id="planner"><h2>沖縄トリップ</h2><p>好きな2地点を選んで、歩道や車窓から沖縄を旅しよう。再生中の「建物補完」で国土地理院の建物を追加できます。</p>
 ${row(0)}<button id="startHere" aria-pressed="${current}">◎ 現在地から</button>${row(1)}
 <button class="route" id="goTrip" ${(current || ends[0]) && ends[1] ? "" : "disabled"}>経路を調べる　›</button>
 <p id="tripMessage" role="status"></p><button class="sample pilotEntry" data-pilot><span>3D</span>国際通りをドライブ ・ 500 m<b>›</b></button><h3>地域から選ぶ</h3>
 ${samples.map(([a, b], i) => `<button class="sample" data-walk="${i}"><span>${["那覇", "北谷", "那覇", "宮古", "石垣", "名護", "糸満", "久米"][i]}</span>${a.name} → ${b.name}<b>›</b></button>`).join("")}</div>`);
    for (const i of [0, 1]) {
      const label = i ? "目的地" : "出発地";
      const accept = (p?: Point) => {
        if (p) {
          ends[i] = p;
          if (!i) current = false;
        }
        render();
      };
      el("point" + i).onclick = () => {
        explore(show, (j) => accept(schoolPoint(j)), accept);
        el("content").querySelector("h2")!.textContent = label + "を検索";
        const back = document.createElement("button");
        back.className = "back";
        back.textContent = "‹ トリップに戻る";
        back.onclick = render;
        el("find").after(back);
      };
      el("pick" + i).onclick = () =>
        pick(label, accept, ends[i] || ends[1 - i]);
    }
    el("startHere").onclick = () => {
      current = !current;
      render();
    };
    el("goTrip").onclick = () => {
      const [a, b] = ends;
      if (!b) return;
      if (current) return gps(b);
      if (!a) return;
      if (a.lon === b.lon && a.lat === b.lat) {
        el("tripMessage").textContent = "別の地点を選んでください";
        return;
      }
      run(a, b);
    };
    el("planner")
      .querySelectorAll<HTMLButtonElement>("[data-walk]")
      .forEach((b, i) => (b.onclick = () => run(samples[i][0], samples[i][1])));
  }
  return (from?: Point, to?: Point) => {
    ends[0] = from;
    ends[1] = to;
    current = false;
    render();
  };
}
