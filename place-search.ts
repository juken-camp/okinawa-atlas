import { branchCaption, branchQuery } from "./branch-search.ts";
import { pairedFacility } from "./paired-facility.ts";
import { campusAddress } from "./campus-address.ts";
import {
  amenityQuery,
  findAmenities,
  loadAmenities,
  type Amenities,
} from "./amenity-search.ts";
import {
  namedParks,
  parkAnchor,
  parkingQuery,
  findParks,
  loadParks,
  type ParkIndex,
  type ParkSuggestion,
} from "./parking-search.ts";
import { coordinateSearch } from "./coordinates.ts";
import { afterPress } from "./place-activation.ts";
import {
  aroundQuery,
  findAround,
  findParkingAround,
  parkingAroundQuery,
} from "./around-search.ts";
import { aroundFocus, explicitFocus, focusOptions, type TripScope } from "./near-control.ts";
import { placeHints } from "./place-hints.ts";
import type { Coord } from "./foot.ts";
import { addressInput, parseAddress } from "./address-search.ts";
import {
  exactDestination,
  findPlaces,
  mapCentre,
  placeDistrict,
  prepareSearch,
  uniquePlace,
  type Point,
} from "./explore.ts";
import { includeCampuses } from "./drive/places.ts";

// The school planner, ordinary routes, and 3D player share one search.
// Never run remote geocoding. Layer in optional indexes as they arrive.
export function searchAt(
  input: HTMLInputElement,
  ref: Point | undefined,
  campuses: boolean,
  display: (places: Point[], note: string, hints: readonly string[]) => void,
  scope?: TripScope,
) {
  let missing = false,
    loading = true;
  let catalog: Amenities | undefined,
    requested = false;
  let pair: ReturnType<typeof pairedFacility>;
  let campus: ReturnType<typeof campusAddress>;
  let parks: ParkIndex | undefined,
    loadingParks = false;
  const origin = ref ?? mapCentre();
  const showAfterPress = afterPress(input);
  let revision = 0,
    shown = "";
  let followUp: HTMLButtonElement | undefined;
  let pendingCentre: ParkSuggestion["wider"], cityCentre: ParkSuggestion["wider"];
  function deliver(q: string, places: Point[], note: string, at?: Coord, next?: ParkSuggestion) {
    const current = ++revision;
    showAfterPress(() => {
      if (
        current !== revision ||
        !input.isConnected ||
        q !== input.value.trim()
      )
        return;
      const districts = places.map(placeDistrict);
      // The named centre of a surrounding search can be on a different
      // island from the selected trip endpoint. Its label is in the note.
      const hints = placeHints(
        places,
        districts,
        at ?? origin,
        at ? "" : ref ? "選択地点" : "地図の中心",
        q,
      );
      const state = JSON.stringify([q, note, places, districts, hints, next]);
      if (state === shown) return;
      shown = state;
      followUp?.remove();
      followUp = undefined;
      display(places, next && !scope ? note + next.hint : note, hints);
      // A wider search is a deliberate action, never a distant result
      // mixed into an empty neighbourhood. Keep it outside role=status.
      if (next && scope) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "light";
        button.textContent = next.title;
        button.onclick = (event) => {
          if (!button.isConnected || !input.isConnected || input.value.trim() !== q) return;
          pendingCentre = next.wider;
          input.value = next.query;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          if (!event.detail) input.focus({ preventScroll: true });
        };
        scope.status.after(button);
        followUp = button;
      }
    });
  }
  function getAmenities() {
    if (!requested) {
      requested = true;
      void loadAmenities()
        .then(
          (data) => {
            catalog = data;
          },
          () => {
            catalog = { items: [], missing: true };
          },
        )
        .then(() => {
          if (input.isConnected) redraw();
        });
    }
  }
  function getParks() {
    if (!loadingParks) {
      loadingParks = true;
      void loadParks()
        .then(
          (data) => {
            parks = data;
          },
          () => {
            parks = { sites: [], partial: true };
          },
        )
        .then(() => {
          if (input.isConnected) redraw();
        });
    }
  }
  let parking: ReturnType<typeof parkingQuery>;
  let nearParking: ReturnType<typeof parkingAroundQuery>;
  let around: ReturnType<typeof aroundQuery>;
  let fixed: ReturnType<typeof explicitFocus>;
  const focus = scope && aroundFocus(scope, () => redraw());
  const shortcut = input.closest(".dialog-body")?.querySelector<HTMLElement>(
    ".search-guide .parking-anchor",
  );
  let caption = scope && focusOptions(scope.ends, scope.changing).selected?.label;
  const redraw = addressInput(input, (result) => {
    const { points, message, fallback, exclusive } = result;
    const q = input.value.trim();
    const area = nearParking ?? around;
    const active = focus?.(!!area && !area.name);
    // The next generic query uses the last manual switch. A fixed
    // landmark or a one-off explicit endpoint never replaces that choice.
    if (active) caption = active.label;
    if (!q && shortcut)
      shortcut.textContent = caption ?? (ref ? "選択地点「" + ref.name + "」" : "地図の中心");
    if (fixed && !fixed.point)
      return deliver(q, [], fixed.label + "が未設定です。先に地点を選ぶか、施設名や番地を入力してください。");
    const choice = fixed ?? active;
    if (nearParking) {
      getParks();
      if (loading || !parks || message?.endsWith("確認中…"))
        return deliver(q, [], "周辺を確認中…");
      const nearby = findParkingAround(
        fixed ? { ...nearParking, name: "", keyword: nearParking.name } : nearParking,
        choice?.point ?? origin, result, parks, missing, choice?.label,
      );
      return deliver(q, nearby.places, nearby.note, nearby.at, nearby.next);
    }
    if (around) {
      if (around.service) getAmenities();
      if (loading || message?.endsWith("確認中…") || (around.service && !catalog))
        return deliver(q, [], "周辺を確認中…");
      const nearby = findAround(
        fixed ? { ...around, name: "" } : around,
        choice?.point ?? origin, result, catalog, missing, choice?.label,
      );
      return deliver(q, nearby.places, nearby.note, nearby.at);
    }
    // A coordinate is already a point. Do not promote an unrelated POI
    // while slow local address and district files finish loading.
    const pin = coordinateSearch(q);
    if (pin) return deliver(q, pin.points, pin.note);
    if (campus !== undefined) {
      if (!campus)
        return deliver(q, [], "学校名と住所が一致しません。学校名か住所だけでお試しください。");
      return deliver(q, [campus],
        "学校名と掲載住所が一致しました。学校の代表点です。校門の位置は地図でご確認ください。");
    }
    if (pair !== undefined) {
      if (!pair)
        return deliver(q, [],
          "施設名と住所の組み合わせを確認できません。施設名か住所だけでお試しください。");
      // Resolve the actual record, not the coordinates in the alias table.
      // A pasted address never acquires a public sharing identity.
      const p = findPlaces(pair.name, ref, 1)[0];
      if (!p || p.name !== pair.name || p.kind !== pair.kind ||
          p.lon !== pair.lon || p.lat !== pair.lat)
        return deliver(q, [], loading ? "施設を確認中…" :
          "施設の位置を確認できません。地図で位置を指定できます。");
      return deliver(q, [{ ...p, byAddress: true as const }],
        pair.unverifiedLevel
          ? "施設名と公表住所が一致しました。施設の代表点です。階や入口は確認できません。"
          : "施設名と公表住所が一致しました。施設の代表点です。入口は地図でご確認ください。");
    }
    if (result.facility) {
      const { name, kind, city } = result.facility;
      const matches = findPlaces(name, ref).filter(
        (p) =>
          p.name === name &&
          p.kind === kind &&
          placeDistrict(p).split(" ")[0] === city,
      );
      if (matches.length !== 1)
        return deliver(q, points, loading ? "施設を確認中…" :
          "番地と施設の位置を確認できません。地図で位置を指定できます。");
      // Keep existing neighbourhood alternatives. A pasted address must
      // never acquire the sharing identity of the matching public landmark.
      const nearby = fallback ? findPlaces(fallback, ref).filter(
        (p) =>
          !(p.name === name && p.kind === kind) &&
          !(p.kind === "住所" && points.some((t) => p.name === t.name)),
      ) : [];
      return deliver(q, [{ ...matches[0], byAddress: true as const }, ...points, ...nearby].slice(0, 24),
        "番地の位置は未収録です。公式住所が一致した施設の代表点を先頭に表示しています。");
    }
    // A postal code or pasted international address must not fuzzy-match
    // unrelated POIs, even before the address index has arrived.
    if (exclusive) {
      const exact =
        points.length === 1 && ["住居表示", "地番"].includes(points[0].kind);
      const places =
        campuses && exact ? includeCampuses(points[0].name, points) : points;
      return deliver(q, places.slice(0, 24), message ?? "");
    }
    if (parking && !points.length && !message) {
      getParks();
      if (!parks) return deliver(q, [], "駐車場を確認中…");
      const centre = parking.city ? cityCentre : undefined;
      const exact = findParks(parks, parking, centre ?? origin);
      const nameNote =
        "名称の検索結果です。利用制限や開放時間は施設にご確認ください。";
      const filtered =
        parking.free ||
        parking.paid ||
        parking.mobility ||
        parking.electric ||
        parking.allDay ||
        parking.publicOnly;
      if (
        parking.terms.length &&
        !parking.city &&
        (parking.around || !exact.places.length)
      ) {
        const search = parking.terms.join(" ");
        // Use an exact, unambiguous branch only for an explicit vicinity.
        // An unqualified parking name keeps the existing lot search.
        const branch = parking.around && branchQuery(search);
        if (branch && loading) return deliver(q, [], "周辺を確認中…");
        const anchor = branch
          ? (missing ? undefined : uniquePlace(search))
          : parkAnchor(parking, findPlaces(search, ref, 12));
        if (branch && !anchor)
          return deliver(q, [], missing ? "一部の施設情報を取得できませんでした。" :
            "店舗を特定できません。店名と支店名を入力するか、別の目印を指定してください。");
        if (anchor) {
          const label = branch && branchCaption(anchor);
          const centre = label ? { ...anchor, name: anchor.name + " " + label } : anchor;
          const nearby = findParks(parks, parking, origin, centre);
          // “X駐車場” can itself be a registered name. A new result
          // for X must not replace that lot with an unrelated one nearby.
          if (nearby.places.length && !parking.around && !filtered) {
            const named = namedParks(q, findPlaces(q, ref));
            if (named.length) return deliver(q, named, nameNote);
          }
          if (nearby.places.length || parking.around)
            return deliver(q, nearby.places, nearby.note);
        }
        if (loading && !exact.places.length)
          return deliver(q, [], "周辺を確認中…");
      }
      const { places, note } = exact;
      if (centre)
        return deliver(q, places, centre.name + "からの直線距離を参考に表示。" + note, centre);
      if (places.length || parking.city || !parking.terms.length || filtered)
        return deliver(q, places, note);
      // Keep exact named facilities searchable even if they have no access
      // information. Never rank such records in the parking comparison.
      const direct = findPlaces(q, ref);
      if (direct.length) return deliver(q, direct, nameNote);
      if (!loading) return deliver(q, [], note);
    }
    // An optional catalogue, shared by the address, route and 3D dialogs.
    // Only the two fixed files are requested, never a location or a query.
    const service = amenityQuery(q);
    if (service && !points.length && !message) {
      getAmenities();
      if (!catalog) return deliver(q, [], "周辺の設備を読み込み中…");
      const result = findAmenities(catalog, service, origin, placeDistrict);
      if (!result.places.length && service.terms.length && loading)
        return deliver(q, [], "地域を確認中…");
      if (
        result.places.length ||
        service.flags ||
        !service.terms.length ||
        catalog.missing
      )
        return deliver(q, result.places, result.note);
      if (!findPlaces(q, ref).length) return deliver(q, [], result.note);
    }
    let names = findPlaces(fallback ?? q, ref);
    // A pending house number must not look like an exact result. If that
    // town has no numbered data, offer its labelled representative instead.
    if (message === "番地を確認中…")
      names = names.filter((p) => p.kind !== "住所");
    if (!names.length && !message && !points.length) {
      const parsed = parseAddress(q);
      if (parsed)
        names = findPlaces(parsed.key, ref).filter((p) => p.kind === "住所");
    }
    const matches = campuses ? includeCampuses(result.campusAddress ?? q, names) : names;
    if (matches !== names && names.length && exactDestination(q)) {
      // Preserve both port choices before a partial campus reading. A full
      // school name and a numbered address keep the normal campus priority.
      matches.sort((a, b) => Number(a.school != null) - Number(b.school != null));
    }
    const places = [
      ...points,
      ...matches.filter((p) => !points.length || p.kind !== "住所"),
    ].slice(0, 24);
    const none =
      !points.length &&
      places.some((p) => p.kind === "住所") &&
      /[0-9０-９]/.test(q) &&
      !/(丁目|ちょうめ)$/.test(q);
    const note =
      message ??
      (none
        ? "町名・丁目までの候補です。番地は地図で確認してください。"
        : loading && !places.length
          ? "施設を読み込み中…"
          : missing
            ? "一部の施設情報を取得できませんでした。"
            : "");
    deliver(q, places, note);
  }, (text) => {
    parking = parkingQuery(text);
    nearParking = parking ? parkingAroundQuery(text) : undefined;
    around = parking ? undefined : aroundQuery(text);
    const target = nearParking ?? around;
    fixed = target?.name ? explicitFocus(target.name, scope?.ends) : undefined;
    campus = campuses && !target ? campusAddress(text) : undefined;
    pair = target || campus !== undefined ? undefined : pairedFacility(text, true);
    return pair !== undefined || campus !== undefined || fixed ? "" : target?.name ?? text;
  });
  input.oninput = () => {
    // Keep the original centre for one deliberate city-wide retry and
    // its late redraws. A typed query uses the usual trip reference.
    cityCentre = pendingCentre;
    pendingCentre = undefined;
    // Retry only after another intentional input, never as part of the
    // async address and district redraws.
    if (parks?.partial) {
      parks = undefined;
      loadingParks = false;
    }
    if (catalog?.missing) {
      catalog = undefined;
      requested = false;
    }
    redraw();
  };
  redraw();
  void prepareSearch(redraw).then((partial) => {
    loading = false;
    missing = partial;
    redraw();
  });
  input.focus();
}
