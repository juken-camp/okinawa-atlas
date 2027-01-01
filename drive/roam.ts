import * as T from "three";
import {
  localBarriers,
  radius,
  walkStep,
  type Barrier,
} from "./walking-space.ts";

// Refresh local collision edges as new parts of the neighbourhood arrive.
// Coordinates are in map units (69 m). A 35 m radius keeps the loaded street
// blocks, street furniture and the return point in the same neighbourhood.
const metres = 69;
type Level = number | { floor: number; eye: number };
const eyeLevel = (level: Level) => typeof level === "number" ? level : level.eye;
const ground = (level: Level) => typeof level === "number" ? level : level.floor;
export function stroll(
  panel: HTMLElement,
  scene: T.Scene,
  cam: T.Camera,
  pause: () => void,
  refresh: () => void,
  grounded = () => true,
) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const open = document.createElement("button");
  open.id = "stroll";
  open.ariaLive = "polite";
  open.textContent = "周辺を歩く";
  const tools = document.createElement("div");
  tools.id = "onFoot";
  tools.innerHTML =
    '<div><strong>周辺を散策</strong><small></small><button>経路に戻る</button></div><button id="stick" aria-label="ドラッグで移動、キーボードはW A S D"><i></i></button><span>試験版 ・ 左の丸で移動 ・ ドラッグで見回す</span>';
  panel.append(open, tools);
  const stick = tools.querySelector<HTMLButtonElement>("#stick")!,
    message = tools.querySelector("small")!;
  const keys = new Set<string>(),
    input = new T.Vector2(),
    direction = new T.Vector2(),
    origin = new T.Vector3(),
    offset = new T.Vector2();
  let nearby: Barrier[] = [],
    lastScan = -Infinity,
    lastMove = 0,
    startedAt = 0,
    floor = 0;
  let active = false,
    pending = false,
    entryEye = 0,
    entryBank = 0,
    dist = 0;
  function cancelPending() {
    if (!pending) return;
    pending = false;
    open.ariaDisabled = null;
    open.textContent = "周辺を歩く";
  }
  const moving = () => direction.lengthSq() > 0.002;
  function inputChanged() {
    const idle = !moving();
    direction
      .set(
        +keys.has("KeyD") - +keys.has("KeyA"),
        +keys.has("KeyS") - +keys.has("KeyW"),
      )
      .add(input)
      .clampLength(0, 1);
    // Changing direction and key repeats do not restart a step.
    if (idle && moving()) startedAt = performance.now();
    refresh();
  }
  function release() {
    if (active) refresh();
    keys.clear();
    input.set(0, 0);
    direction.set(0, 0);
    stick.style.setProperty("--dx", "0px");
    stick.style.setProperty("--dy", "0px");
  }
  function leave() {
    active = false;
    lastMove = 0;
    release();
    panel.classList.remove("roaming");
    panel.querySelector<HTMLElement>("#pCredit")!.hidden = true;
    nearby.length = 0;
    offset.set(0, 0);
    open.focus({ preventScroll: true });
    refresh();
  }
  function enter() {
    cancelPending();
    entryEye = 0;
    entryBank = cam.rotation.z;
    dist = 0;
    active = true;
    panel.dataset.roam = "0";
    panel.classList.add("roaming");
    panel.querySelector<HTMLElement>("#pCredit")!.hidden = false;
    lastScan = -Infinity;
    lastMove = 0;
    origin.copy(cam.position);
    panel.querySelector<HTMLElement>("#onFoot strong")!.textContent =
      panel.querySelector("#guideAddress")?.textContent || "周辺を散策";
    tools.querySelector("button")!.focus({ preventScroll: true });
    refresh();
  }
  open.onclick = () => {
    if (active || pending) return;
    pause();
    // Finish the descent before sampling the local terrain or moving
    // the listener. Show the request while the camera is still in flight.
    if (grounded()) enter();
    else {
      pending = true;
      // Keep focus and contrast while the label announces the wait.
      // The guard above also rejects keyboard activation and double taps.
      open.ariaDisabled = "true";
      open.textContent = "散策準備中";
      refresh();
    }
  };
  tools.querySelector("button")!.onclick = leave;
  stick.onpointerdown = (e) => {
    if (!active) return;
    stick.setPointerCapture(e.pointerId);
    steer(e);
  };
  function steer(e: PointerEvent) {
    const r = stick.getBoundingClientRect();
    input
      .set(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2)
      .divideScalar(r.width * 0.31)
      .clampLength(0, 1);
    stick.style.setProperty("--dx", input.x * r.width * 0.31 + "px");
    stick.style.setProperty("--dy", input.y * r.width * 0.31 + "px");
    inputChanged();
  }
  stick.onpointermove = (e) => {
    if (stick.hasPointerCapture(e.pointerId)) steer(e);
  };
  stick.onpointerup =
    stick.onpointercancel =
    stick.onlostpointercapture =
      release;
  window.addEventListener("blur", release);
  document.addEventListener("visibilitychange", release);
  window.addEventListener("keydown", (e) => {
    if (!active || e.ctrlKey || e.altKey || e.metaKey) return;
    if (["KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) {
      keys.add(e.code);
      inputChanged();
    }
  });
  window.addEventListener("keyup", (e) => {
    if (keys.delete(e.code)) inputChanged();
  });
  return {
    get metres() {
      return dist;
    },
    get moving() {
      return active && moving();
    },
    get active() {
      return active;
    },
    get floor() {
      return floor;
    },
    get velocity() {
      return lastMove;
    },
    leave,
    cancelPending,
    land() {
      if (pending && grounded()) enter();
    },
    step(
      dt: number,
      heading: number,
      pace: number,
      yAt: (p: T.Vector3) => Level,
      frameTime?: number,
    ) {
      let label = "";
      let seconds = 0;
      lastMove = 0;
      if (moving()) {
        // Walking keeps its own real-time pace. Driving and fast-forward
        // multipliers do not leak into free movement.
        // An on-demand frame can include seconds spent standing still.
        // Only count time since the first key or stick movement. An rAF
        // stamp can even predate the input processed just before it.
        const since = frameTime === undefined ? dt : frameTime - startedAt;
        const elapsed = Math.max(0, Math.min(dt, 140, since));
        const clock = performance.now();
        if (clock - lastScan > 550) {
          nearby = localBarriers(scene, origin.x, origin.z);
          lastScan = clock;
        }
        const move = direction.clone()
          .rotateAround(new T.Vector2(), -heading)
          .multiplyScalar((elapsed * pace) / 3600);
        const next = walkStep(nearby, offset.x, offset.y, move.x, move.y);
        if (next.edge) label = "散策範囲の端です";
        else if (next.blocked && elapsed) label = "障害物の手前です";
        offset.set(next.x, next.z);
        dist += next.path;
        lastMove = elapsed > 0 ? (3600 * next.path) / elapsed : 0;
        if (lastMove > 0.05) seconds = elapsed / 1000;
        refresh();
      }
      const p = cam.position;
      p.x = origin.x + offset.x / metres;
      p.z = origin.z + offset.y / metres;
      const startFloor = !entryEye && dist ? yAt(origin) : undefined;
      const level = yAt(p);
      floor = ground(level);
      // At rest retain the exact seat/eye height and roll. Hand over
      // to the walker's gait before the first audible footfall (0.59 m).
      if (!entryEye) {
        const initial = startFloor ?? level;
        const eye = (origin.y - ground(initial)) * metres;
        entryEye = (eye > 0.85 && eye < 2.4 ? eye : 1.61)
          + (ground(initial) - eyeLevel(initial)) * metres;
      }
      const walk = T.MathUtils.smootherstep(dist, 0, 0.55);
      const bob = reduced.matches ? 0 : 0.027 * Math.sin(dist * 8);
      p.y = eyeLevel(level) + (T.MathUtils.lerp(entryEye, 1.61, walk) + bob) / metres;
      cam.rotation.z = reduced.matches ? 0 : entryBank * (1 - walk);
      message.textContent =
        label ||
        "出発点から " + Math.round(offset.length()) + " m / " + radius + " m";
      panel.dataset.roam = offset.length().toFixed(2);
      return seconds;
    },
  };
}
