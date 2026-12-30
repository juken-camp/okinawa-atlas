import type { Location2 } from "./inset-view.ts";

// A short trip can be over before the user has even looked around. Give
// the first pass about 18 seconds where possible without using slow motion.
// A chosen speed always wins, including the one-minute option ("0").
export function openingRate(seconds: number) {
  if (seconds >= 5 * 18) return "5";
  if (seconds >= 2 * 18) return "2";
  return "1";
}

export function rateLabel(rate: number) {
  if (rate < 0.01) return "0.01倍未満";
  return Number(rate.toFixed(rate < 1 ? 2 : 1)) + "倍";
}

export type Track = {
  points: Location2[];
  lengths: number[];
  size: number;
};

// Project the pointer onto a *segment*, not the nearest recorded vertex.
// Work in the playback polyline's own units. The displayed distance is in
// metres but the Mercator path length varies with latitude. At a crossing,
// prefer the nearest pass in time only if the two lines coincide on screen.
export function tapStation(
  route: Track,
  pointer: Location2,
  pixelsPerUnit: number,
  fraction: number,
  tolerance: number,
) {
  const { points, lengths, size } = route;
  if (!(size > 0 && pixelsPerUnit > 0)) return;
  let station: number | undefined;
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const dx = b.x - a.x,
      dz = b.z - a.z;
    const x = pointer.x - a.x,
      z = pointer.z - a.z;
    const squared = dx * dx + dz * dz;
    if (!squared) continue;
    const t = Math.max(0, Math.min(1, (x * dx + z * dz) / squared));
    const distance = Math.hypot(x - t * dx, z - t * dz) * pixelsPerUnit;
    if (distance > tolerance || distance > best + 0.01) continue;
    const where = (lengths[i - 1] + (lengths[i] - lengths[i - 1]) * t) / size;
    if (
      station === undefined ||
      distance < best - 0.01 ||
      Math.abs(where - fraction) < Math.abs(station - fraction)
    ) {
      best = distance;
      station = where;
    }
  }
  return station;
}

export function routeDistance(metres: number) {
  return metres >= 1000
    ? (metres / 1000).toFixed(2) + " km"
    : Math.round(metres) + " m";
}

export function approachingEnd(gap: number) {
  return gap >= 5 ? "終点です" : "到着します";
}

// The road-network leg and the uncovered gap are distinct. The destination
// can be dozens of characters long. Put the part that matters before it,
// since the secondary line is ellipsised on narrow phones.
export function tripArrival(destination: string, gap: number, parking: boolean) {
  if (!(gap >= 5))
    return {
      title: parking ? "駐車場に到着" : "到着しました",
      line: "",
      heading: parking ? "経由地" : "到着",
    };
  return {
    title: parking ? "駐車場付近で終了" : "経路の終点です",
    line: "未計算 約" + routeDistance(gap) + (parking ? "" : " ・ " + destination),
    heading: parking ? "経由地" : "終点",
  };
}

// Keep native range dragging intact, including the thumb moving outside
// the input. A held arrow key can also produce many input events.
export function seekGesture(
  input: HTMLInputElement,
  mute: () => void,
  refresh: () => void,
) {
  let owner: number | string | undefined, pending = false;
  const hold = (key: number | string) => {
    if (owner !== undefined) return;
    owner = key;
    mute();
    refresh();
  };
  const release = (key?: number | string) => {
    if (owner === undefined || (key !== undefined && owner !== key)) return;
    owner = undefined;
    pending = true;
    refresh();
  };
  input.onpointerdown = (e) => {
    if (e.isPrimary && e.button === 0) hold(e.pointerId);
  };
  input.onkeydown = ({ key }) => {
    if (key.startsWith("Arrow") || ["Home", "End", "PageUp", "PageDown"].includes(key))
      hold(key);
  };
  window.addEventListener("pointerup", e => release(e.pointerId), true);
  window.addEventListener("pointercancel", e => release(e.pointerId), true);
  window.addEventListener("keyup", e => release(e.key), true);
  window.addEventListener("blur", () => release());
  return {
    get held() {
      return owner !== undefined;
    },
    changed() {
      pending = true;
    },
    // Render the exact destination before advancing, including keyboard
    // changes that have no corresponding pointer event.
    waiting() {
      const wait = pending || owner !== undefined;
      pending = false;
      return wait;
    },
    reset() {
      owner = undefined;
      pending = false;
    },
  };
}
