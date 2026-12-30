import { safe } from "./catalog.ts";
import { meters, walkEstimate } from "./commute.ts";
import type { Trip } from "./transit.ts";
import { icon } from "./ui.ts";

// Both the school planner and an arbitrary pair of map points use the same
// directed stop order. Do not turn route length into a scheduled journey time.
export function busJourney(trip: Trip, pace: number) {
  if (trip.kind !== "bus") return "";
  const [first, ride, last] = trip.legs;
  const walk = (before: boolean) => {
    const length = before ? first.length : last.length;
    if (length < 0.5) return "";
    return `<div class="stop-walk">${icon("walk", 16)}<span>${before ? "乗り場まで" : "降車後"}　徒歩${walkEstimate(length, pace)}</span><small>${meters(length)}</small></div>`;
  };
  const stop = (name: string, board: boolean) =>
    `<div class="stop-end ${board ? "boarding" : "alighting"}"><span>${board ? "乗車" : "降車"}</span><strong>${safe(name)}</strong></div>`;
  const via = trip.stops
    .map((name, i) => {
      const progress = trip.stopProgress?.[i];
      const at =
        progress?.name === name &&
        Number.isFinite(progress.distance) &&
        progress.distance > 0 &&
        progress.distance < ride.length
          ? progress.distance
          : undefined;
      const rule = progress?.restriction === 1 ? "降車のみ" : progress?.restriction === 2 ? "乗車のみ" : "";
      return `<li><span>${safe(name)}${rule ? `<b class="stop-rule">${rule}</b>` : ""}</span>${at != null ? `<small>約${meters(at)}</small>` : ""}</li>`;
    })
    .join("");
  return `<div class="bus-journey">
    <div class="bus-line">${icon("bus", 19)}<b>${safe(trip.line)}</b></div>
    ${trip.service ? `<p class="bus-heading">終点　${safe(trip.service.heading)}</p>` : ""}
    ${trip.service?.caution ? `<p class="hint">${safe(trip.service.caution)}</p>` : ""}
    ${walk(true)}
    <div class="stop-list">
     ${stop(trip.board, true)}
     ${trip.service && trip.stops.length ? `<p class="stop-next">次の停留所　${safe(trip.stops[0])}</p>` : ""}
     ${
       via
         ? `<details class="stop-via"><summary>途中の停留所 <span>${trip.stops.length}か所</span>${icon("down", 16)}</summary>
       ${trip.stopProgress?.length ? "<small>乗車地点からの路線距離</small>" : ""}
       <ol>${via}</ol></details>`
         : ""
     }
     ${stop(trip.exit, false)}
    </div>
    ${walk(false)}
    <div class="stop-total">乗車区間　約${meters(ride.length)}</div>
   </div>`;
}
