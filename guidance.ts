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
