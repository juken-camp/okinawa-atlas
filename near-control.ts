import type { Point } from "./explore.ts";
import { selectedCaption } from "./selected-place.ts";

// The point across from the field being edited is the natural place to
// start a replacement search. A user can explicitly keep the old end.
type End = 0 | 1;
export type TripScope = {
  ends: readonly [Point | undefined, Point | undefined];
  changing: End;
  status: HTMLElement;
};

export function focusOptions(ends: TripScope["ends"], changing: End) {
  const order: End[] = [0, 1];
  const choices = order.flatMap(index => {
    const point = ends[index];
    if (!point) return [];
    const name = point.name;
    const side = index ? "目的地" : "出発地";
    const extra = ends[0]?.name === ends[1]?.name ? selectedCaption(point) : "";
    const title = extra ? name + "　" + extra : name;
    return [{ index, side, title, point, label: side + "「" + title + "」" }];
  });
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
