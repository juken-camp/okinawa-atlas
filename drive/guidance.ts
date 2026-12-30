type Point = { x: number; z: number };
type Cue = { distance: number; action: string; icon: string };

// Measure signed heading changes over a short stretch, combining adjacent
// samples from the same bend. Map Z increases towards the south.
export function maneuvers(at: (t: number) => Point, length: number) {
  const turns: Cue[] = [];
  let peak = 0,
    center = 0;
  function finishBend() {
    if (Math.abs(peak) >= 40) {
      const right = peak > 0;
      const reverse = Math.abs(peak) > 150;
      turns.push({
        distance: center,
        action: reverse
          ? "折り返します"
          : right
            ? "右に曲がります"
            : "左に曲がります",
        icon: reverse ? "↶" : right ? "↱" : "↰",
      });
    }
    peak = 0;
  }
  for (let d = 3; d < length - 2; d += 2) {
    const a = at(Math.max(0, d - 9) / length);
    const b = at(d / length);
    const c = at(Math.min(1, (d + 9) / length));
    const x = b.x - a.x,
      z = b.z - a.z,
      u = c.x - b.x,
      v = c.z - b.z;
    const angle = (Math.atan2(x * v - z * u, x * u + z * v) * 180) / Math.PI;
    if (Math.abs(angle) < 19 || angle * peak < 0) finishBend();
    if (Math.abs(angle) > Math.abs(peak)) {
      peak = angle;
      center = d;
    }
  }
  finishBend();
  return turns;
}

export function distanceText(m: number) {
  if (m >= 1000) return (m / 1000).toFixed(1) + " km";
  return (
    Math.max(1, Math.round(m / (m > 50 ? 10 : 1)) * (m > 50 ? 10 : 1)) + " m"
  );
}

export function guidance(
  turns: Cue[],
  traveled: number,
  remaining: number,
  end: string,
) {
  const turn = turns.find((t) => t.distance > traveled);
  const distance = turn ? turn.distance - traveled : remaining;
  if (distance > 300)
    return {
      icon: "↑",
      text: "この道を約" + distanceText(distance) + "進みます",
    };
  const prefix =
    distance < 8 ? "まもなく" : "約" + distanceText(distance) + "先で";
  return { icon: turn?.icon ?? "◎", text: prefix + (turn?.action ?? end) };
}

// Cue shapes must also work in WebKit without a font that covers ↶ or
// ◎. Only trusted paths are used. The adjacent text conveys the action.
const strokes = new Map([
  ["↑", "M12 21V3M4.8 10.2 12 3l7.2 7.2"],
  ["↰", "M18 21V10Q18 7 15 7H4M9 2 4 7l5 5"],
  ["↱", "M6 21V10Q6 7 9 7H20M15 2l5 5-5 5"],
  ["↶", "M18.5 21V9a6.5 6.5 0 0 0-13 0v7M1.7 12l3.8 4L10 12"],
  [
    "◎",
    "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  ],
  ["✓", "M3.8 12.1 9.5 18 20.6 6"],
]);
export function cueGraphic(icon: string) {
  const d = strokes.get(icon);
  return d
    ? `<svg width="27" height="27" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.3" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>`
    : "";
}
