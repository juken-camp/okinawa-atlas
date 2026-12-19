import { swatch, groundTexture } from "./materials";
import { points } from "./explore";
import { scenery } from "./scenery";
import { district } from "./locality";
import * as T from "three";
import type { Route } from "./foot";
import type { Trip } from "./transit";
import "./tour.css";

const el = (id: string) => document.getElementById(id)!;
const format = (seconds: number) =>
  Math.floor(seconds / 60) +
  ":" +
  String(Math.floor(seconds % 60)).padStart(2, "0");
export function tour(
  scene: T.Scene,
  project: (lon: number, lat: number) => T.Vector3,
  height: (x: number, z: number) => number,
  schedule: () => void,
) {
  const panel = document.createElement("section");
  panel.id = "tour";
  panel.hidden = true;
  panel.innerHTML = `<div id="look" tabindex="0" aria-label="ドラッグや矢印キーで見回す"></div>
 <div id="vehicle"><div class="wheel"></div><div class="busRail"></div></div>
 <div class="tripTop"><div><b id="stage"></b><div id="tripName"></div></div><button id="endTour">終了</button></div>
 <canvas id="mini" width="240" height="240" aria-label="経路と現在の位置"></canvas>
 <div id="landmark" hidden></div><div id="tripCompass"></div><button id="front">正面へ</button>
 <div class="cockpit"><div id="lookTip"></div><div><b id="remain"></b><span id="clock"></span></div>
 <input id="seek" type="range" aria-label="再生位置" min="0" max="10000" value="0">
 <div><button id="play"></button><label><span id="paceLabel">徒歩</span> <input id="pace" type="number" min="1" max="12" step=".1" value="4.8"> km/h</label>
 <select id="speed" aria-label="再生速度"><option value="1">等速</option><option value="2">2倍</option><option value="5" selected>5倍</option><option value="10">10倍</option><option value="30">30倍</option><option value="60">60倍</option><option value="0">全体を1分</option></select>
 <button id="view">高め</button></div>
 <div id="transfers" hidden><button id="board"></button><button id="alight"></button></div><div id="notice"></div><small>© OpenStreetMap contributors</small></div>`;
  document.querySelector("main")!.append(panel);
  const seek = el("seek") as HTMLInputElement,
    pace = el("pace") as HTMLInputElement,
    speed = el("speed") as HTMLSelectElement;
  const mini = (el("mini") as HTMLCanvasElement).getContext("2d")!;
  const cam = new T.PerspectiveCamera(68, 1, 0.002, 12);
  let active = false,
    playing = false,
    high = false,
    progress = 0,
    last = 0,
    leg = 0,
    fraction = 0;
  let trip: Trip | undefined,
    destination = "",
    legs: ReturnType<typeof prepare>[] = [];
  function prepare(route: Route) {
    const points = route.path.map((p) => project(p.lon, p.lat));
    const lengths = [0];
    for (let i = 1; i < points.length; i++)
      lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
    const size = lengths[lengths.length - 1];
    function at(t: number) {
      const d = T.MathUtils.clamp(t, 0, 1) * size;
      let lo = 0,
        hi = points.length - 1;
      while (hi - lo > 1) {
        const mid = (hi + lo) >> 1;
        if (lengths[mid] < d) lo = mid;
        else hi = mid;
      }
      return points[lo]
        .clone()
        .lerp(points[hi], (d - lengths[lo]) / (lengths[hi] - lengths[lo] || 1));
    }
    // Follow the actual polyline, sampling the terrain between junctions.
    const vertices: number[] = [],
      uv: number[] = [];
    const count = Math.min(30000, Math.max(2, Math.ceil(route.length / 3)));
    for (let i = 0; i <= count; i++) {
      const p = at(i / count),
        v = at((i + 1) / count)
          .sub(at((i - 1) / count))
          .normalize()
          .multiplyScalar(0.079);
      const y = height(p.x, p.z) + 0.002;
      uv.push(0, (i * route.length) / count, 1, (i * route.length) / count);
      vertices.push(p.x - v.z, y, p.z + v.x, p.x + v.z, y, p.z - v.x);
    }
    const g = new T.BufferGeometry(),
      idx: number[] = [];
    for (let i = 0; i < count * 2; i += 2)
      idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    g.setIndex(idx);
    g.setAttribute(
      "junction",
      new T.BufferAttribute(new Float32Array((count + 1) * 4), 2),
    );
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    const surface = new T.ShaderMaterial({
      uniforms: { terrainDetail: { value: groundTexture(schedule) } },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader: `attribute vec2 junction; varying vec2 gap; varying vec2 st; varying float depth;
 void main(){gap=junction;st=uv;vec4 eye=modelViewMatrix*vec4(position,1.);depth=-eye.z;gl_Position=projectionMatrix*eye;}`,
      fragmentShader:
        swatch +
        `varying vec2 gap; varying vec2 st; varying float depth;
 void main(){
 float x=abs(st.x-.5)*3.76;
 float grain=fract(sin(dot(floor(st*vec2(400.,40.)),vec2(12.9898,78.233)))*43758.5453);
 vec2 surfaceUV=st*vec2(2.725,.25);
 vec3 asphalt=swatch(surfaceUV,vec2(0.,1.));
 vec3 sidewalk=swatch(surfaceUV,vec2(1.,0.));
 vec3 grass=swatch(surfaceUV,vec2(1.,1.));
 vec3 road=mix(vec3(.40,.44,.48),asphalt,.65);
 vec3 lane=road; if(x>.86&&x<.90)road=vec3(.95);
 if(x>.94)road=vec3(.34,.37,.39);
 if(x>1.)road=vec3(.78,.77,.72)-.04*grain;
 if(x>1.085)road=sidewalk*.94;
 if(x>1.&&min(fract(st.y*.71),fract(1.-st.y*.71))<.009)road*=.75;
 if(x>1.69)road=mix(road,grass,smoothstep(1.69,1.83,x));
 if((st.x<.5?gap.x:gap.y)>.48 && x>.8)road=lane;
 if(x<.022&&mod(st.y,8.)<4.)road=vec3(.98);
 road*=.83+.17*smoothstep(0.,.45,abs(sin(st.y*.29+st.x*2.3)));
 if(abs(st.x-.625)<.009)road=vec3(.06,.53,.98);
 float arrow=fract(st.y/7.+abs(st.x-.625)*1.8);
 if(abs(st.x-.625)<.04 && arrow<.049)road=vec3(.98);
 gl_FragColor=vec4(mix(road,vec3(.85,.95,1.),smoothstep(.7,7.,depth)),.96);
 }`,
    });
    const ribbon = new T.Mesh(g, surface);
    ribbon.renderOrder = 10;
    scene.add(ribbon);
    return { at, size, points, ribbon, length: route.length };
  }
  let box = new T.Box3();
  let landmarks: { name: string; position: T.Vector3 }[] = [];
  const sign = el("landmark");
  function nearbySigns() {
    let best = Infinity;
    sign.hidden = true;
    for (const item of landmarks) {
      const d = cam.position.distanceTo(item.position);
      if (d > 2.4 || d < 0.15 || d >= best) continue;
      const v = item.position.clone().project(cam);
      if (
        v.z > 1 ||
        v.z < 0 ||
        Math.abs(v.x) > 0.59 ||
        v.y < -0.24 ||
        v.y > 0.68
      )
        continue;
      best = d;
      sign.hidden = false;
      sign.textContent = item.name;
      sign.style.left = 50 + v.x * 50 + "%";
      sign.style.top = Math.max(28, 47 - v.y * 50) + "%";
    }
  }

  let car = false,
    yaw = 0,
    tilt = 0,
    decor: ReturnType<typeof scenery> | undefined;
  const look = el("look");
  let drag: { x: number; y: number; id: number } | undefined;
  function faceForward() {
    yaw = tilt = 0;
    schedule();
  }
  el("front").onclick = faceForward;
  look.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    pause();
    look.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  look.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    yaw += (e.clientX - drag.x) * 0.008;
    tilt = T.MathUtils.clamp(tilt + (e.clientY - drag.y) * 0.006, -0.95, 1.1);
    drag.x = e.clientX;
    drag.y = e.clientY;
    schedule();
  };
  look.onpointerup = look.onpointercancel = () => {
    drag = undefined;
  };
  look.onkeydown = (e) => {
    if (e.key === " ") {
      e.preventDefault();
      el("play").click();
      return;
    }
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    pause();
    yaw += e.key === "ArrowLeft" ? 0.15 : e.key === "ArrowRight" ? -0.15 : 0;
    tilt = T.MathUtils.clamp(
      tilt + (e.key === "ArrowUp" ? 0.1 : e.key === "ArrowDown" ? -0.1 : 0),
      -0.95,
      1.1,
    );
  };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let walkSpeed = "4.8",
    carSpeed = "30",
    busSpeed = "24";

  const dome = new T.Mesh(
    new T.SphereGeometry(10, 64, 36),
    new T.MeshBasicMaterial({
      side: T.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  dome.renderOrder = -10;
  function stop() {
    if (!active) return;
    decor?.dispose();
    decor = undefined;
    drag = undefined;
    active = playing = false;
    panel.hidden = true;
    document.body.classList.remove("touring");
    scene.fog = null;
    dome.removeFromParent();
    scene.background = null;
    for (const l of legs) {
      l.ribbon.removeFromParent();
      l.ribbon.geometry.dispose();
      l.ribbon.material.dispose();
    }
    legs = [];
    schedule();
  }
  function start(r: Route, name: string, bus?: Trip, byCar = false) {
    stop();
    trip = bus;
    destination = name;
    car = byCar;
    faceForward();
    panel.dataset.mode = "";
    pace.value = car ? carSpeed : walkSpeed;
    pace.max = car ? "80" : "12";
    el("paceLabel").textContent = car ? "車" : "徒歩";
    decor = scenery(scene, height, schedule);
    legs = (bus?.legs || [r]).map(prepare);
    box = new T.Box3().setFromPoints(legs.flatMap((l) => l.points));
    landmarks = points
      .filter((p) =>
        [
          "駅",
          "バス停",
          "観光",
          "学校",
          "公園",
          "公共施設",
          "病院",
          "コンビニ",
        ].includes(p.kind),
      )
      .map((p) => ({
        name: p.name + (p.kind === "バス停" ? "（バス停）" : ""),
        position: project(p.lon, p.lat),
      }))
      .filter((p) => box.distanceToPoint(p.position) < 2.5);
    for (const { position: v } of landmarks) v.y = height(v.x, v.z) + 0.109;
    active = playing = true;
    progress = last = fraction = 0;
    leg = 0;
    el("transfers").hidden = !bus;
    if (bus) {
      el("board").textContent = "乗車 › " + bus.board;
      el("alight").textContent = "下車 › " + bus.exit;
    }
    panel.hidden = false;
    document.body.classList.add("touring");
    scene.fog = new T.Fog(0xd9f3ff, 1.1, 8);
    scene.background = new T.Color(0xc7eeff);
    if (!dome.material.map) {
      const texture = new T.TextureLoader().load("./trip-sky.webp", schedule);
      texture.wrapS = T.MirroredRepeatWrapping;
      texture.repeat.set(4, 3.4);
      texture.offset.set(0.3, -1.7);
      texture.colorSpace = T.SRGBColorSpace;
      dome.material.map = texture;
    }
    scene.add(dome);
    el("notice").textContent = car
      ? "信号・車は演出です。運転案内には使えません"
      : bus
        ? "バスは体験用・待ち時間を除く／運行は要確認"
        : "道路上の3Dイメージ・信号待ちや道路までの移動を除く";
    schedule();
  }
  el("endTour").onclick = stop;
  function pause() {
    playing = false;
    last = 0;
    schedule();
  }
  el("play").onclick = () => {
    if (progress >= 1) progress = 0;
    playing = !playing;
    if (playing) faceForward();
    last = 0;
    schedule();
  };
  el("view").onclick = () => {
    high = !high;
    el("view").textContent = high ? "目線" : "高め";
    schedule();
  };
  seek.oninput = () => {
    progress = Number(seek.value) / 10000;
    last = 0;
    schedule();
  };
  speed.onchange = () => {
    last = 0;
    schedule();
  };
  function durations() {
    return legs.map(
      (l, i) =>
        (l.length * 3.6) /
        (i === 1 ? Number(busSpeed) : Number(car ? carSpeed : walkSpeed)),
    );
  }
  function jump(i: number) {
    const d = durations();
    progress = Math.min(
      1,
      (d.slice(0, i).reduce((a, b) => a + b, 0) + 0.01) /
        d.reduce((a, b) => a + b, 0),
    );
    last = 0;
    schedule();
  }
  el("board").onclick = () => jump(1);
  el("alight").onclick = () => jump(2);
  pace.onchange = () => {
    pace.value = String(
      T.MathUtils.clamp(
        Number(pace.value) || (car ? 30 : leg === 1 ? 24 : 4.8),
        1,
        car || leg === 1 ? 80 : 12,
      ),
    );
    if (car) carSpeed = pace.value;
    else if (leg === 1) busSpeed = pace.value;
    else walkSpeed = pace.value;
    const d = durations();
    if (active)
      progress =
        (d.slice(0, leg).reduce((a, b) => a + b, 0) + fraction * d[leg]) /
        d.reduce((a, b) => a + b, 0);
    last = 0;
    schedule();
  };
  document.addEventListener("visibilitychange", () => {
    if (active && document.hidden) pause();
  });
  document.addEventListener("keydown", (e) => {
    if (active && e.key === "Escape") stop();
  });
  function frame(now: number, w: number, h: number, canvas: HTMLCanvasElement) {
    const times = durations(),
      total = times.reduce((a, b) => a + b, 0) || 1;
    const factor = Number(speed.value) || total / 60;
    if (last && playing && now >= last)
      progress = Math.min(
        1,
        progress + (Math.max(0, now - last) * factor) / 1000 / total,
      );
    let time = progress * total;
    leg = 0;
    while (leg < times.length - 1 && time >= times[leg]) time -= times[leg++];
    const l = legs[leg];
    fraction = Math.min(1, time / (times[leg] || 1));
    const p = l.at(fraction);
    const ahead = (high ? 0.38 : 0.15) / (l.size || 1);
    const dir = l
      .at(fraction + ahead)
      .sub(l.at(fraction - ahead * 0.55))
      .normalize();
    if (!dir.lengthSq()) dir.z = -1;
    const mode = car ? "car" : leg === 1 ? "bus" : "walk";
    if (panel.dataset.mode !== mode) {
      panel.dataset.mode = mode;
      pace.max = mode === "walk" ? "12" : "80";
      el("paceLabel").textContent = car ? "車" : leg === 1 ? "バス" : "徒歩";
      pace.value = car ? carSpeed : leg === 1 ? busSpeed : walkSpeed;
    }
    decor?.update(l.at, l.length, fraction, l.ribbon.geometry);
    const ground = height(p.x, p.z);
    const stride = fraction * l.length * 4.25;
    const sway =
      mode === "walk" && !high && !reduced.matches
        ? Math.min(1, 1.8 / factor)
        : 0;
    const side = high ? 0 : mode === "walk" ? 0.048 : 0.019;
    p.x += dir.z * (side + 0.00048 * Math.sin(stride) * sway);
    p.z -= dir.x * (side + 0.00048 * Math.sin(stride) * sway);
    cam.aspect = w / h;
    cam.fov = w < h ? 83 : 62;
    cam.position.copy(p);
    cam.position.y =
      ground +
      (high ? 0.31 : leg === 1 ? 0.043 : car ? 0.023 : 0.027) +
      0.00053 * Math.sin(stride * 2) * sway;
    const focus = p.clone().addScaledVector(dir, high ? 0.58 : 0.23);
    focus.y = height(focus.x, focus.z) - (high ? 0.12 : 0.012);
    dome.position.copy(cam.position);
    cam.lookAt(focus);
    cam.rotateOnWorldAxis(new T.Vector3(0, 1, 0), yaw);
    cam.rotateX(tilt);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    nearbySigns();
    legs.forEach((v, i) => (v.ribbon.visible = i === leg));
    const remaining =
      l.length * (1 - fraction) +
      legs.slice(leg + 1).reduce((s, v) => s + v.length, 0);
    const done = progress >= 1;
    if (done) playing = false;
    const facing = cam.getWorldDirection(new T.Vector3());
    const bearing =
      ((Math.atan2(facing.x, -facing.z) * 180) / Math.PI + 360) % 360;
    const location = district({
      lon: ((1752 + p.x / 256) / 2048) * 360 - 180,
      lat:
        (Math.atan(Math.sinh((1 - (868 + p.z / 256) / 1024) * Math.PI)) * 180) /
        Math.PI,
    });
    el("tripCompass").textContent =
      (location || "") +
      "　" +
      ["北", "北東", "東", "南東", "南", "南西", "西", "北西"][
        Math.round(bearing / 45) % 8
      ] +
      " " +
      Math.floor(bearing) +
      "°";
    el("front").hidden = !yaw && !tilt;
    el("lookTip").textContent = done
      ? "到着 ・ 再生で最初から"
      : playing
        ? "街をドラッグして見回す"
        : "一時停止中 ・ ドラッグで360°見回す";
    panel.classList.toggle("looking", !!yaw || !!tilt || high);
    el("stage").textContent = done
      ? "到着地点"
      : trip
        ? [
            "徒歩 → " + trip.board + " で乗車",
            "バス → " + trip.exit + " で下車",
            trip.exit + " で下車 → 徒歩",
          ][leg]
        : car
          ? "車で街を進む"
          : "徒歩で街を進む";
    el("tripName").textContent = leg === 1 ? trip!.line : destination;
    if (trip) {
      el("board").classList.toggle("current", leg === 1);
      el("alight").classList.toggle("current", leg === 2);
    }
    el("remain").textContent =
      "残り " +
      (remaining >= 1000
        ? (remaining / 1000).toFixed(2) + " km"
        : Math.round(remaining) + " m");
    el("clock").textContent =
      format(progress * total) +
      " / " +
      format(total) +
      "　" +
      Number(factor.toFixed(1)) +
      "倍";
    seek.value = String(Math.round(progress * 10000));
    el("play").textContent = done ? "再び" : playing ? "一時停止" : "再生";
    const center = box.getCenter(new T.Vector3()),
      size = box.getSize(new T.Vector3()),
      k = 194 / Math.max(size.x, size.z, 0.01);
    mini.clearRect(0, 0, 240, 240);
    const x = (v: T.Vector3) => 120 + (v.x - center.x) * k,
      y = (v: T.Vector3) => 120 + (v.z - center.z) * k;
    for (const [i, v] of legs.entries()) {
      mini.beginPath();
      mini.lineWidth = 7;
      mini.strokeStyle = i === 1 ? "#f78b22" : "#1976de";
      for (const pt of v.points) mini.lineTo(x(pt), y(pt));
      mini.stroke();
    }
    mini.fillStyle = "#f14949";
    mini.beginPath();
    mini.moveTo(x(p) + facing.x * 37, y(p) + facing.z * 37);
    mini.lineTo(x(p) - facing.z * 12, y(p) + facing.x * 12);
    mini.lineTo(x(p) + facing.z * 12, y(p) - facing.x * 12);
    mini.fill();
    mini.beginPath();
    mini.arc(x(p), y(p), 13, 0, Math.PI * 2);
    mini.fillStyle = "#e64052";
    mini.fill();
    mini.strokeStyle = "white";
    mini.lineWidth = 4;
    mini.stroke();
    last = now;
    if (playing) schedule();
    return cam;
  }
  return {
    start,
    stop,
    frame,
    get active() {
      return active;
    },
  };
}
