import { mapCentre, type Point } from "./explore.ts";
import { selectedCaption } from "./selected-place.ts";

// The point across from the field being edited is the natural place to
// start a replacement search. A user can explicitly keep the old end.
type End = 0 | 1;
export type TripScope = {
  ends: readonly [Point | undefined, Point | undefined];
  changing: End;
  status: HTMLElement;
};

function endpoints(ends: TripScope["ends"]) {
  const order: End[] = [0, 1];
  return order.flatMap(index => {
    const point = ends[index];
    if (!point) return [];
    const name = point.name;
    const side = index ? "目的地" : "出発地";
    const sameName = ends[0]?.name === ends[1]?.name;
    const differentKinds = ends[0]?.kind !== ends[1]?.kind;
    const extra = sameName
      ? selectedCaption(point) || (differentKinds ? point.kind : "")
      : "";
    const title = extra ? name + "　" + extra : name;
    return [{ index, side, title, point, label: side + "「" + title + "」" }];
  });
}

// A named endpoint is never the other end, even when one is missing.
// Keep both labels when distinct ends happen to share a coordinate.
export function explicitFocus(name: string, ends?: TripScope["ends"]) {
  const word = name.replace(/\s/gu, "");
  if (/^(?:地図|マップ)の?(?:中心|中央)(?:点)?$/u.test(word))
    return { point: mapCentre(), label: "地図の中心" };
  const side = /^(?:出発地|出発点|出発地点)$/u.test(word) ? "出発地" :
    /^(?:目的地|到着地|到着点|到着地点)$/u.test(word) ? "目的地" : "";
  if (!side) return;
  const item = ends && endpoints(ends).find(option => option.side === side);
  return item ?? { point: undefined, label: side };
}

export function focusOptions(ends: TripScope["ends"], changing: End) {
  const choices = endpoints(ends);
  const selected = choices.find(item => item.index !== changing) ?? choices[0];
  const [a, b] = ends;
  const single = a && b && a.lon === b.lon && a.lat === b.lat;
  return { choices: single ? [selected] : choices, selected };
}

// One control per open picker. Its state never changes the user's actual
// itinerary, survives async index refreshes and never enters storage.
export function aroundFocus({ ends, changing, status }: TripScope, refresh: () => void) {
  const { choices, selected } = focusOptions(ends, changing);
  let active = selected;
  if (choices.length < 2) return (use: boolean) => use ? active : undefined;
  const group = document.createElement("div");
  group.className = "search-focus";
  group.hidden = true;
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "どちらの周辺を探すか");
  const buttons = choices.map(item => {
    const button = document.createElement("button");
    button.type = "button";
    const title = document.createElement("span");
    title.textContent = item.side + "の周辺";
    const text = document.createElement("strong");
    text.textContent = item.title;
    button.append(title, text);
    button.setAttribute("aria-pressed", String(item === selected));
    button.onclick = () => {
      if (active === item || group.hidden) return;
      active = item;
      buttons.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
      refresh();
    };
    return button;
  });
  group.append(...buttons);
  status.before(group);
  return (use: boolean) => {
    group.hidden = !use;
    return use ? active : undefined;
  };
}
