import * as T from "three";

// Extract a local collision neighbourhood once, when stepping out of a trip.
// Coordinates are in map units (69 m). A 35 m radius keeps the loaded street
// blocks, street furniture and the return point in the same neighbourhood.
const radius = 35,
  metres = 69;
export function stroll(
  panel: HTMLElement,
  scene: T.Scene,
  cam: T.Camera,
  pause: () => void,
  refresh: () => void,
) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const open = document.createElement("button");
  open.id = "stroll";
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
    origin = new T.Vector3(),
    offset = new T.Vector2();
  const nearby: number[][] = [];
  let active = false,
    dist = 0;
  function release() {
    if (active) refresh();
    keys.clear();
    input.set(0, 0);
    stick.style.setProperty("--dx", "0px");
    stick.style.setProperty("--dy", "0px");
  }
  function leave() {
    active = false;
    release();
    panel.classList.remove("roaming");
    panel.querySelector<HTMLElement>("#pCredit")!.hidden=true;
    nearby.length = 0;
    offset.set(0, 0);
    refresh();
  }
  open.onclick = () => {
    pause();
    dist = 0;
    active = true;
    panel.dataset.roam = "0";
    panel.classList.add("roaming");
    panel.querySelector<HTMLElement>("#pCredit")!.hidden=false;
    origin.copy(cam.position);
    scene.traverseVisible((obj) => {
      const walls: number[] | undefined = obj.userData.walkWalls;
      if (!walls) return;
      for (let i = 0; i < walls.length; i += 4) {
        const x = (walls[i] - origin.x) * metres,
          z = (walls[i + 1] - origin.z) * metres,
          X = (walls[i + 2] - origin.x) * metres,
          Z = (walls[i + 3] - origin.z) * metres;
        if (
          Math.min(x, X) > radius + 1 ||
          Math.max(x, X) < -radius - 1 ||
          Math.min(z, Z) > radius + 1 ||
          Math.max(z, Z) < -radius - 1
        )
          continue;
        nearby.push([x, z, X - x, Z - z]);
      }
    });
  };
  tools.querySelector("button")!.onclick = leave;
  stick.onpointerdown = (e) => {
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
    refresh();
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
      refresh();
    }
  });
  window.addEventListener("keyup", (e) => {
    if (keys.delete(e.code)) refresh();
  });
  function blocked(a: number, b: number) {
    return nearby.some(([x, z, u, v]) => {
      const t = T.MathUtils.clamp(
        ((a - x) * u + (b - z) * v) / (u * u + v * v || 1),
        0,
        1,
      );
      return (a - x - t * u) ** 2 + (b - z - t * v) ** 2 < 0.45 ** 2;
    });
  }
  return {
    get metres() {
      return dist;
    },
    get moving() {
      return active && (keys.size > 0 || input.lengthSq() > 0.002);
    },
    get active() {
      return active;
    },
    leave,
    step(dt: number, heading: number, yAt: (p: T.Vector3) => number) {
      const move = input
        .clone()
        .add(
          new T.Vector2(
            +keys.has("KeyD") - +keys.has("KeyA"),
            +keys.has("KeyS") - +keys.has("KeyW"),
          ),
        )
        .clampLength(0, 1);
      let label = "";
      if (move.lengthSq() > 0.002) {
        move
          .rotateAround(new T.Vector2(), -heading)
          .multiplyScalar(Math.min(dt, 140) * 0.00235);
        const next = offset.clone().add(move);
        if (next.length() > radius) label = "散策範囲の端です";
        else if (blocked(next.x, next.y)) label = "建物の手前です";
        else {
          offset.copy(next);
          dist += move.length();
        }
        refresh();
      }
      const p = cam.position;
      p.x = origin.x + offset.x / metres;
      p.z = origin.z + offset.y / metres;
      p.y =
        yAt(p) +
        (1.61 + (reduced.matches ? 0 : 0.027 * Math.sin(dist * 8))) / metres;
      message.textContent =
        label ||
        "出発点から " + Math.round(offset.length()) + " m / " + radius + " m";
      panel.dataset.roam = offset.length().toFixed(2);
    },
  };
}
