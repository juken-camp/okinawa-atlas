import { coordinateSearch } from "./coordinates.ts";
import { afterPress } from "./place-activation.ts";
import { addressInput, parseAddress } from "./address-search.ts";
import {
  findPlaces,
  placeDistrict,
  prepareSearch,
  type Point,
} from "./explore.ts";
import { includeCampuses } from "./drive/places.ts";

// The school planner, ordinary routes, and 3D player share one search.
// Never run remote geocoding. Layer in optional indexes as they arrive.
export function searchAt(
  input: HTMLInputElement,
  ref: Point | undefined,
  campuses: boolean,
  display: (places: Point[], note: string) => void,
) {
  let missing = false,
    loading = true;
  const showAfterPress = afterPress(input);
  let revision = 0,
    shown = "";
  function deliver(q: string, places: Point[], note: string) {
    const current = ++revision;
    showAfterPress(() => {
      if (
        current !== revision ||
        !input.isConnected ||
        q !== input.value.trim()
      )
        return;
      const state = JSON.stringify([
        q,
        note,
        places,
        places.map(placeDistrict),
      ]);
      if (state === shown) return;
      shown = state;
      display(places, note);
    });
  }
  const redraw = addressInput(input, ({ points, message, fallback }) => {
    const q = input.value.trim();
    // A coordinate is already a point. Do not promote an unrelated POI
    // while slow local address and district files finish loading.
    const pin = coordinateSearch(q);
    if (pin) return deliver(q, pin.points, pin.note);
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
    const matches = campuses ? includeCampuses(q, names) : names;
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
  });
  input.oninput = redraw;
  redraw();
  void prepareSearch(redraw).then((partial) => {
    loading = false;
    missing = partial;
    redraw();
  });
  input.focus();
}
