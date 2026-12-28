import { addressInput, parseAddress } from "./address-search.ts";
import {
  findPlaces,
  loadPlaces,
  loadDestinations,
  loadStopIndex,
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
  let missing = false;
  const redraw = addressInput(input, ({ points, message, fallback }) => {
    const q = input.value.trim();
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
    display(
      places,
      message ??
        (none
          ? "町名・丁目までの候補です。番地は地図で確認してください。"
          : missing
            ? "一部の施設情報を取得できませんでした。"
            : ""),
    );
  });
  input.oninput = redraw;
  redraw();
  const fallback = () => {
    missing = true;
    redraw();
  };
  void loadPlaces()
    .then(() => {
      redraw();
      void loadStopIndex().then(redraw).catch(fallback);
    })
    .catch(fallback);
  void loadDestinations().then(redraw).catch(fallback);
  input.focus();
}
