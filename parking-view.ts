import { meters } from "./commute.ts";
import { safe } from "./catalog.ts";
import { areaOf } from "./map-state.ts";
import { routeLocation, walkingPoint, type Point } from "./explore.ts";
import { loadParks, parkingCandidates } from "./parking-search.ts";
import {
  carDeparture,
  orderParks,
  rankParks,
  type Option,
} from "./parking-legs.ts";
import { icon } from "./ui.ts";
import { request } from "./session.ts";

type Trip = {
  from: Point;
  to: Point;
  speed: number;
  pace: number;
  noSteps: boolean;
};

const caution = "空車・現在の料金・利用条件は現地でご確認ください。";
const details = `<details class="park-source"><summary>選び方と出典</summary>
<p>目的地から半径2 km以内で記録のある駐車場を近い順に最大16件調べます。車と徒歩の両方の経路が見つかり、計算地点のずれが大きすぎない場合に表示します。ずれが25 m以上の候補は後ろに並べます。</p>
<p>登録入口には出口も含まれるため、進入方向は道路の情報から推定します。推定位置は敷地と進入路の交点です。代表点は実際の入口と異なることがあります。「付近」や目印の施設は周囲150 mの地図から選んでおり、その施設の専用駐車場という意味ではありません。</p>
<p>駐車や待ち時間、敷地内の移動、渋滞や未収録の規制は含みません。歩行経路のバリアフリー対応は未確認です。下見用の目安で、実際の運転案内には使えません。</p>
<a href="./parking.txt" target="_blank" rel="noopener noreferrer">沖縄県・沖縄市・OpenStreetMapの資料を見る ${icon("external", 15)}</a></details>`;

function resultRows(rows: Option[], all: Option[]) {
  return rows
    .map((r) => {
      const {
        site,
        driving,
        walking,
        total,
        car,
        walk,
        offsets: [a, b, c, d],
      } = r;
      const duplicate = all.some(
        (x) =>
          x.site !== site &&
          x.site.label === site.label &&
          x.site.area === site.area,
      );
      const feature = [site.use, site.fee, site.info]
        .filter(Boolean)
        .join(" ・ ");
      const gaps = Math.max(a, b, c, d) >= 5;
      return `<button type="button" class="park-option" data-lot="${all.indexOf(r)}">
      <span class="lot-heading"><span><small>${safe(site.area)}　${safe(site.origin)}</small><b>${safe(site.label)}</b></span>
       <span class="lot-total">約 <strong>${total}</strong> 分</span></span>
      <span class="lot-metrics"><span>${icon("car", 17)}車 ${driving}分<small>${meters(car.length)}</small></span>${icon("right", 15)}<span>${icon("walk", 17)}徒歩 ${walking}分<small>${meters(walk.length)}</small></span></span>
      <span class="lot-fee">${safe(feature)}</span>
      ${gaps ? `<small class="lot-gap${r.important ? " substantial" : ""}">計算外のずれ（出発側・到着側）<br>車 ${a} m・${b} m　徒歩 ${c} m・${d} m</small>` : ""}
      <span class="lot-more"><small>${safe(site.pin)}${duplicate ? `　${site.point.lat.toFixed(5)}, ${site.point.lon.toFixed(5)}` : ""}</small><span>区間を確認 ${icon("right", 15)}</span></span>
    </button>`;
    })
    .join("");
}

export async function showParking(
  panel: HTMLElement,
  trip: Trip,
  choose: (via: Point) => void,
) {
  const { from, to, speed, pace, noSteps } = trip;
  const dialog = panel.closest("dialog");
  const present = () =>
    panel.isConnected &&
    dialog?.open &&
    panel === dialog.querySelector("#parkingResults");
  const busy = (msg: string) => {
    panel.innerHTML = `<div class="busy" role="status"><span class="loading-spinner"></span>${msg}</div>`;
  };
  const none = (message: string, retry = false) => {
    panel.innerHTML = `<p role="status">${message}</p>${retry ? `<button type="button" class="light full" data-act="parking">${icon("refresh", 16)}再試行</button>` : ""}
    <button type="button" data-act="close" class="primary full">ルートに戻る</button>${details}`;
  };
  try {
    busy("目的地の周辺を確認しています");
    const index = await loadParks();
    if (!present()) return;
    const sites = parkingCandidates(index, from, to);
    if (!sites.length)
      return index.partial
        ? none("駐車場の情報を取得できませんでした。", true)
        : none(
            "目的地から2 km以内に、条件の合う駐車場の記録がありません。駐車場をご存じなら、地図で位置を指定できます。",
          );
    const area = areaOf(to);
    const targets = sites.map((s) => routeLocation(s.point));
    async function routes(motor: boolean) {
      busy(
        motor
          ? "駐車場までの車道を確認しています"
          : "駐車場からの歩き方を確認しています",
      );
      // Reuse the single graph worker. Both requests are scoped to the
      // open comparison and the walking request starts at each parking lot.
      const reply = await request({
        mode: "nearby",
        from: routeLocation(motor ? carDeparture(from) : walkingPoint(to)),
        targets,
        area,
        noSteps,
        pace,
        motor,
        reverse: !motor,
      });
      if (!reply.nearby || reply.nearby.length !== targets.length)
        throw Error("Parking route estimates unavailable");
      return reply.nearby;
    }
    const cars = await routes(true);
    if (!present()) return;
    const walks = await routes(false);
    if (!present()) return;
    const options = rankParks(sites, cars, walks, speed, pace);
    if (!options.length)
      return none(
        "車と徒歩の両方を確認できる駐車場が見つかりませんでした。出発地や目的地を入口近くに調整してみてください。",
        index.partial,
      );
    panel.innerHTML = `
     <div class="park-lead"><span>${icon("parking", 23)}</span><div><b>${safe(to.name)}まで</b>
     <small>${safe(from.name)}から ・ 車 ${speed} km/h＋徒歩 分速${pace} m${noSteps ? "・階段を回避" : ""}</small></div></div>
     <p class="park-alert">敷地内の移動・駐車時間を除く目安です。${caution}</p>
     ${index.partial ? '<p class="warn">一部の駐車場資料を取得できませんでした。</p>' : ""}
     <div class="park-sort"><b role="status"></b>
     <label>並び順 <select aria-label="駐車場の並び順"><option value="total">合計が短い順</option><option value="walk">徒歩が短い順</option></select></label></div>
     <div class="park-list"></div>
     ${details}`;
    const order = panel.querySelector("select")!;
    const status = panel.querySelector<HTMLElement>(".park-sort b")!;
    const results = panel.querySelector<HTMLElement>(".park-list")!;
    const render = () => {
      const items = orderParks(options, order.value === "walk");
      status.textContent = items.length + "件の候補";
      results.innerHTML = resultRows(items, options);
    };
    order.onchange = render;
    results.onclick = (event) => {
      const target = event.target;
      const button =
        target instanceof Element &&
        target.closest<HTMLButtonElement>("button[data-lot]");
      if (!button || !present()) return;
      const item = options[Number(button.dataset.lot)];
      if (item) choose(item.site.point);
    };
    render();
  } catch {
    if (present())
      none("駐車場と経路を読み込めませんでした。接続をご確認ください。", true);
  }
}
