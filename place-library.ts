import { safe } from "./catalog.ts";
import { icon } from "./ui.ts";
import { addressCaption } from "./address-search.ts";
import { placeDistrict, type Point } from "./explore.ts";
import {
  aliasLimit,
  canBookmark,
  findSaved,
  matchingPlaces,
  placeKey,
  placeLimit,
  type SavedPlace,
} from "./place-book.ts";

// Both search dialogs share the examples and the same input event path.
// Explicit place names work without a current location or saved origin.
export const searchGuide = `<p class="hint search-guide">
  <span>検索例</span>
  <button type="button">那覇市泉崎1-1-1</button>
  <button type="button">首里城周辺 カフェ</button>
  <button type="button" class="parking-example" data-query="近くの駐車場">
    <span>近くの駐車場</span>
    <span class="parking-anchor">地図の中心</span>
    <span class="parking-radius">半径2 km</span>
  </button>
  <small>英字住所・郵便番号・緯度経度にも対応。<span>番地は一部地域のみ。</span></small>
</p>`;

const label = ({ point, alias }: SavedPlace) => alias || point.name;

function location(p: Point) {
  const where =
    p.kind === "ピン"
      ? p.lat.toFixed(5) + " / " + p.lon.toFixed(5)
      : addressCaption(p.kind) || placeDistrict(p);
  return [p.kind, where, p.ref ? "2022年度資料" : ""]
    .filter(Boolean)
    .join(" · ");
}

function title(item: SavedPlace) {
  const { point, alias } = item;
  return `<span class="book-title"><b>${safe(label(item))}</b><small>${alias && alias !== point.name ? safe(point.name) + "<br>" : ""}${safe(location(point))}</small></span>`;
}

// Do not replace a result under a finger when the address/POI index
// arrives. Saved entries depend only on typing, never on a network redraw.
export function attachPlaces(
  input: HTMLInputElement,
  book: SavedPlace[],
  ride = false,
) {
  const guide = input.closest(".dialog-body")?.querySelector(".search-guide");
  guide?.querySelectorAll("button").forEach((example) => {
    example.onclick = () => {
      const keyboard = example.matches(":focus-visible");
      // The contextual caption is displayed only; do not paste a
      // selected address or endpoint name into a proximity query.
      input.value = example.dataset.query ?? example.textContent!.trim();
      input.dispatchEvent(new Event("input", { bubbles: true }));
      // Do not summon a soft keyboard over the results on a touch device.
      if (keyboard || matchMedia("(pointer: fine)").matches) input.focus();
      else input.blur();
    };
  });
  if (!book.length) return;
  const holder = document.createElement("div");
  holder.className = "my-places";
  const tools = ride
    ? input.closest(".dialog-body")?.querySelector(".ride-tools")
    : input.closest(".place-toolbar");
  if (!tools) return;
  tools.after(holder);
  const render = () => {
    const q = input.value.trim(),
      matching = matchingPlaces(book, q);
    holder.hidden = !matching.length;
    holder.innerHTML = matching.length
      ? `<details ${q ? "open" : ""}>
    <summary>${icon("bookmark", 16)}保存した場所（${matching.length}）${icon("down", 16)}</summary>
    ${matching.map((item) => `<button class="book-use" ${ride ? 'data-ride="bookmark"' : 'data-act="useBookmark"'} data-key="${placeKey(item.point)}">${title(item)}${icon("right", 16)}</button>`).join("")}
    </details>`
      : "";
  };
  input.addEventListener("input", render);
  render();
}

export function placeLibrary(book: SavedPlace[], a?: Point, b?: Point) {
  const candidates = (
    [
      ["出発地", a, "from"],
      ["目的地", b, "to"],
    ] as const
  )
    .map(([end, p, key]) =>
      canBookmark(p) && !findSaved(book, placeKey(p))
        ? `<button class="book-add" data-act="newBookmark" data-key="${key}">
    ${icon("plus", 19)}<span>${end}を保存<b>${safe(p.name)}</b></span>${icon("right", 16)}</button>`
        : "",
    )
    .join("");
  return `<div class="place-library">
   ${candidates ? `<div class="book-candidates">${candidates}</div>` : ""}
   ${
     book.length
       ? `<p class="book-hint">「ここから」で出発地、「ここへ」で目的地に設定できます。</p>`
       : `<p>ホテルやよく行くお店を保存すると、ルート検索や３Ｄドライブですぐに選べます。</p>
     ${candidates ? "" : `<button class="light" data-act="findToSave">${icon("search", 17)}目的地を探す</button>`}`
   }
   ${book
     .map((item) => {
       const key = placeKey(item.point);
       return `<div class="book-location">
       <div>${title(item)}<button class="icon-button" data-act="editBookmark" data-key="${key}" aria-label="${safe(label(item))}を編集・削除">${icon("edit", 18)}</button></div>
       <div class="book-trip"><button data-act="bookFrom" data-key="${key}">${icon("flag", 16)}ここから</button>
       <button data-act="bookTo" data-key="${key}">${icon("route", 16)}ここへ</button></div>
     </div>`;
     })
     .join("")}
   <p class="hint">${book.length} / ${placeLimit}件　このブラウザだけに保存します。現在地や自宅はここには保存しません。</p>
 </div>`;
}

export function bookmarkEditor(item: SavedPlace, edit: boolean) {
  return `<div class="place-library">
   <div class="book-target">${icon("pin", 20)}${title({ point: item.point, alias: "" })}</div>
   <label class="book-field">呼び名（任意）<input type="text" id="bookAlias" maxlength="${aliasLimit}" value="${safe(item.alias)}" autocomplete="off" placeholder="例　宿泊先、待ち合わせ"></label>
   <p class="hint">場所の名前・位置と呼び名をこのブラウザに保存します。共有リンクには含みません。共用端末での保存はお控えください。</p>
   <p id="bookError" role="alert"></p><div class="book-edit"><button class="light" data-act="book">戻る</button>
   <button class="primary" data-act="saveBookmark">${icon("bookmark", 17)}${edit ? "変更を保存" : "この場所を保存"}</button></div>
   ${edit ? `<button class="book-remove" data-act="forgetBookmark">${icon("delete", 16)}この場所を削除</button>` : ""}
 </div>`;
}

export function removeBookmark(item: SavedPlace) {
  return `<div class="place-library"><p>「${safe(label(item))}」をこのブラウザの保存場所から削除しますか？</p>
 <p id="bookError" role="alert"></p><div class="book-edit"><button class="light" data-act="editBookmark" data-key="${placeKey(item.point)}">キャンセル</button>
 <button class="danger" data-act="deleteBookmark">削除する</button></div></div>`;
}
