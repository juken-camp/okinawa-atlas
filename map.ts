import {parkingBounds,parkingColors,parkingOrder} from "./parking-legs.ts"
import { stopBounds, stopInk } from "./stopover-svg.ts";
import { reviewBounds, reviewFrame, parkingFrame, routePair, sameAccess } from "./route-access.ts";
import {siteOf,entries,outline} from "./sites.ts"
import { aerial, nahaTerrain, inNahaCore } from "./twin";
import { labelOrder } from "./regions.ts";
import { catalog as schools, numberLabel, rollup, safe } from "./catalog.ts";
import {
  colorsFor,
  limits,
  slopePalette,
  type MapState,
  type Events,
  type Action,
} from "./map-state.ts";
import { type Coord } from "./foot.ts";
import { type Point, points as allPoints, setCenter } from "./explore.ts";
import { district } from "./locality.ts";
import { places } from "./towns.ts";
import { motifs } from "./motifs.ts";
import { campusKit } from "./campus.ts";
import { streets } from "./streets.ts";
import { prepare, roadPoints } from "./marks.ts";
import * as T from "three";
import tiles from "./tiles.json" with { type: "json" };
const el = (id: string) => document.getElementById(id)!;
const districts = schools.map((s) => s.region);
// A rejected callout can be tried on the other side of a pin.
// Check both line crossings and lines passing through other labels.
type Leader=[number,number,number,number]
function crossed([ax,ay,bx,by]:Leader,[cx,cy,dx,dy]:Leader){
  const side=(x:number,y:number,u:number,v:number,p:number,q:number)=>(u-x)*(q-y)-(v-y)*(p-x)
  return side(ax,ay,bx,by,cx,cy)*side(ax,ay,bx,by,dx,dy)<0&&
    side(cx,cy,dx,dy,ax,ay)*side(cx,cy,dx,dy,bx,by)<0
}
function obstructed(line:Leader,[l,t,r,b]:number[]){
 if(Math.max(line[0],line[2])<l||Math.min(line[0],line[2])>r||Math.max(line[1],line[3])<t||Math.min(line[1],line[3])>b)return false
 return (line[0]>l&&line[0]<r&&line[1]>t&&line[1]<b)||crossed(line,[l,t,l,b])||crossed(line,[r,t,r,b])||crossed(line,[l,t,r,t])||crossed(line,[l,b,r,b])
}
import {project,makeIsland} from "./terrain.ts"

export function createMap(view: MapState, events: Events) {
  let { region, metric, selected, target } = view;
  let values = new Map<number, number | null>();
  const mobile = () => W < 690;
  const field = el("world"),
    pin = el("targetPin");
  const detail = (i: number) => {
    if (!view.picking && schools[i]) events.school(i);
  };
  const value = (i: number) => values.get(i) ?? null;
  const matches = (i: number) => i === selected || values.has(i);
  const format = (v: number | null) => numberLabel(v, metric);
  const fraction = (v: number | null) =>
    v == null
      ? 0
      : T.MathUtils.clamp(
          (v - limits[metric][0]) / (limits[metric][1] - limits[metric][0]),
          0,
          1,
        );
  function color(v: number | null) {
    if (v == null) return "#8494a8";
    const f = fraction(v) * 4,
      k = Math.min(3, Math.floor(f)),
      stops = colorsFor(metric);
    return (
      "#" +
      new T.Color(stops[k])
        .lerp(new T.Color(stops[k + 1]), f - k)
        .getHexString()
    );
  }
  let shown = false;
  const scene = new T.Scene();
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 1, 20000),
    perspective = new T.PerspectiveCamera();
  let cam: T.PerspectiveCamera | T.OrthographicCamera = ortho;
  const samples: ((x: number, z: number) => number | undefined)[] = [];
  function height(x: number, z: number) {
    for (const sample of samples) {
      const result = sample(x, z);
      if (result !== undefined) return result;
    }
    return 0;
  }
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });

  let redraw = () => schedule();
  const canvas = renderer.domElement;
  canvas.addEventListener("webglcontextlost", () => {
    el("loading").hidden = false;
    el("loading").textContent =
      "3D描画を再開しています。高校一覧も利用できます。";
  });
  canvas.addEventListener("webglcontextrestored", () => {
    el("loading").hidden = true;
    redraw();
  });
  el("world").append(canvas);

  let demStarted = false;
  const terrain = new Map<number, Awaited<ReturnType<typeof makeTile>>>();
  const started = new Set<number>();
  const makeTile=(i:number)=>makeIsland(i,scene,samples)
  const failed = new Set<number>();
  function requestTile(i: number) {
    if (started.has(i)) return;
    started.add(i);
    makeTile(i)
      .then((m) => {
        terrain.set(i, m);
        drawStreets.invalidate();
        schedule();
      })
      .catch(() => {
        failed.add(i);
        schedule();
      });
  }
  const photo = aerial(scene, height, schedule);
  let imagery = false;
  el("imagery").onclick = () => {
    imagery = !imagery;
    el("imagery").setAttribute("aria-pressed", String(imagery));
    el("imagery").title = imagery ? "地図に戻す" : "航空写真";
    el("imagery").querySelector("span")!.textContent = imagery
      ? "地図"
      : "航空";
    if (imagery && !view.journey && !view.picking && !view.campus && !view.reach) {
      const core = inNahaCore(state.x, state.z);
      animate({
        ...state,
        extent: Math.max(
          12,
          Math.min(state.extent, (core ? 19 : 36) * Math.min(1, H / W)),
        ),
        pitch: core ? 0.76 : 1.18,
      });
    } else schedule();
  };
  scene.add(new T.AmbientLight(0xffffff, 2.15));
  const sun = new T.DirectionalLight(0xffffff, 1.3);
  sun.position.set(-5, 7, -4);
  scene.add(sun);
  const overlay = new T.Scene();
  let layer:ReturnType<typeof import("./reach-layer.ts")["reachLayer"]>|undefined
  let loadingLayer=false
  function showReach(meters:number){
    if(view.reach?.area&&!layer&&!loadingLayer){
      loadingLayer=true
      import("./reach-layer.ts").then(({reachLayer})=>{
        layer=reachLayer(overlay,project,height)
        schedule()
      }).catch(()=>{
        loadingLayer=false
        if(view.reach)events.reachError()
      })
    }
    const count=layer?.update(view.reach,samples.length,meters)??0
    if(view.reach)canvas.dataset.reach=String(count)
    else if(canvas.hasAttribute("data-reach"))delete canvas.dataset.reach
  }
  overlay.add(new T.AmbientLight(0xffffff, 1.92));
  const keyLight = new T.DirectionalLight(0xfff7e9, 2.14);
  keyLight.position.set(-4, 8, 5);
  overlay.add(keyLight);
  const makeSchool = campusKit();
  const focusRing = new T.Mesh(
    new T.RingGeometry(5.7, 6.15, 64).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xffffff }),
  );
  const focusWash = new T.Mesh(
    new T.RingGeometry(5.25, 7, 64).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  focusRing.add(focusWash);
  overlay.add(focusRing);

  let chart = false;
  const modes = el("display").querySelectorAll("button");
  modes.forEach(
    (button, j) =>
      (button.onclick = () => {
        chart = j === 1;
        if (chart && (motion ?? state).pitch > 1.1)
          animate({ ...(motion ?? state), pitch: 0.62 });
        modes.forEach((b, k) =>
          b.setAttribute("aria-pressed", String(j === k)),
        );
        schedule();
      }),
  );
  const scale = document.createElement("div");
  scale.id = "scale";
  const scaleBar=document.createElement("span")
  const key=document.createElement("button")
  key.dataset.act="streetKey"
  key.setAttribute("aria-label","周辺の道路と建物の凡例")
  key.textContent="凡例"
  key.hidden=true
  scale.append(key,scaleBar)
  el("world").append(scale);
  const drawStreets = streets(scene, height, schedule);
  const drawMarks = prepare(project, height, schedule);
  const bars = schools.map((s, i) => {
    const pos = project(s.lon, s.lat);
    const kit = makeSchool(motifs[i]);
    overlay.add(kit.model, kit.pin, kit.column);
    return { ...kit, pos, x: 0, y: 0, r: 0 };
  });
  let W = 0,
    H = 0,
    pending = 0;
  const views = [
    [127.949, 26.47, 1080],
    [126.755, 26.34, 370],
    [125.288, 24.821, 555],
    [124.19, 24.423, 560],
    [127.706, 26.212, 202],
    [127.81, 26.338, 365],
    [128.004, 26.603, 640],
    [127.708, 26.151, 335],
  ];
  function preset(i: number) {
    const focus = target;
    if (focus) {
      const { x, z } = project(focus.lon, focus.lat);
      return {
        x,
        z,
        extent:view.picking&&target?.school!=null? focus.kind==="入口"?Math.max(3.6,2.2*H/W):Math.max(6.4,4.7*H/W) : focus.kind === "地名" ? 150 : Math.max(21, (16 * H) / W),
        pitch:view.picking ? Math.PI/2 : 0.79,
        yaw:view.picking ? 0 : -0.32,
      };
    }
    const [lon, lat, size] = views[region],
      portrait = W / H < 1;
    const center = i < 0 ? project(lon, lat) : bars[i].pos.clone();
    const overview = region === 0 && i < 0;
    const yaw = overview
      ? portrait
        ? -0.52
        : 0.3
      : region === 6 && i < 0
        ? -0.08
        : -0.42;
    const extent =
      i >= 0
        ? Math.max(35, (26 * H) / W)
        : overview
          ? portrait
            ? Math.max(2090, (800 * H) / W)
            : Math.max(size, (1700 * H) / W)
          : region >= 4
            ? Math.max(size, ((region === 4 ? 146 : size * 0.84) * H) / W)
            : Math.max(size, (size * 1.25 * H) / W);
    return {
      x: center.x,
      z: center.z,
      yaw,
      pitch: overview ? (portrait ? 0.89 : 0.68) : i >= 0 ? 0.85 : 0.64,
      extent,
    };
  }

  W = field.clientWidth || 800;
  H = field.clientHeight || 600;
  let state = preset(-1),
    motion: ReturnType<typeof preset> | null = null,
    last = 0;
  function schedule() {
    if (!pending) pending = requestAnimationFrame(render);
  }
  function animate(to: typeof state) {
    if (
      Math.hypot(to.x - state.x, to.z - state.z) >
      Math.max(1100, state.extent * 2.5)
    ) {
      state = { ...to, extent: to.extent * 1.2 };
    }
    motion = to;
    canvas.dataset.moving = "true";
    last = performance.now();
    schedule();
  }

  function fit(coords: Coord[], ground = false) {
    if (!coords.length) return;
    const box = new T.Box3();
    for (const p of coords) box.expandByPoint(project(p.lon, p.lat));
    const size = box.getSize(new T.Vector3()),
      middle = box.getCenter(new T.Vector3());
    const blankX = mobile() ? 111 : 168,
      blankY = mobile() ? (ground&&el("mapGrade") ? Math.min(278,H*.51) : 177) : 217;
    animate({
      x: middle.x,
      z: middle.z,
      yaw: 0,
      pitch: ground ? 1.26 : 0.94,
      extent: Math.min(
        3600,
        Math.max(
          ground ? 7 : 55,
          (1.2 * size.x * H) / Math.max(110, W - blankX),
          (1.18 * size.z * H) / Math.max(100, H - blankY),
        ),
      ),
    });
  }
  let reviewCenter = 0.5, parkCenter = 0.5, parkOffset = 0;
  const besidePark = matchMedia("(max-height: 475px) and (min-width: 540px)");
  function frameRoute() {
    const journey = view.journey;
    if (journey?.preview !== undefined && !view.picking) {
      const box = new T.Box3();
      for(const p of reviewBounds(journey, journey.preview)) box.expandByPoint(project(p.lon,p.lat));
      const size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3());
      const { center, extent } = reviewFrame(W,H,el("rideReview")?.offsetTop,size.x,size.z);
      reviewCenter = center;
      animate({x:mid.x,z:mid.z,extent,pitch:Math.PI/2,yaw:0});
      return;
    }
    if (journey?.parking || journey?.stopover) {
      const box = new T.Box3();
      for (const p of journey.stopover ? stopBounds(journey) : parkingBounds(journey))
        box.expandByPoint(project(p.lon, p.lat));
      const size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3());
      const frame = parkingFrame(W, H, el("mapCard"), besidePark.matches, size.x, size.z);
      parkCenter = frame.center;
      parkOffset = frame.offset;
      animate({ x: mid.x, z: mid.z, extent: frame.extent, pitch: journey.stopover ? Math.PI / 2 : 1.26, yaw: 0 });
      return;
    }
    if (journey)
      fit(
        [journey.from, ...journey.legs.flatMap((l) => l.path), journey.to],
        true,
      );
  }
  let sectionCenter=0.4
  let lastAction: Action = "region";
  let manual = false;
  function move(action: Action) {
    if (action === "keep") return;
    manual = false;
    const lastActionBefore=lastAction
    lastAction = action;
    if(action==="reach"&&view.reach){
      const r=view.reach
      const origin=r.area?.anchor??r.endpoint
      const {x,z}=project(origin.lon,origin.lat)
      const radius=r.pace*r.minutes/(76.437*Math.cos(origin.lat*Math.PI/180))
      // Leave room above the time legend and to the left of the zoom tools.
      const roomX=Math.max(W-94,W*.65),roomY=H<350?Math.max(92,H-136):Math.max(H-220,H*.46)
      const extent=Math.max(8,radius*2.12*H/Math.min(roomX,roomY))
      const pitch=lastActionBefore==="reach"?state.pitch:1.21
      const yaw=lastActionBefore==="reach"?state.yaw:0
      animate({x,z,extent,pitch,yaw})
      return
    }
    if (action === "campus" && schools[selected]) {
      const school=schools[selected],site=siteOf(school)
      const box=new T.Box3()
      for(const p of site?outline(site):[school])box.expandByPoint(project(p.lon,p.lat))
      const size=box.getSize(new T.Vector3()),mid=box.getCenter(new T.Vector3())
      // Fit the outline in the space between the site note and the lower
      // card. Short portrait phones lose nearly a third of the map to it.
      const free=el("mapCard").offsetTop||H
      const top=Math.min(el("siteInfo").offsetHeight+24,free*.36)
      const roomX=Math.max(W-118,168),roomY=Math.max(104,free-top-20)
      const extent=Math.max(6, (site?size.x:5.6)*H/roomX,(site?size.z:5.6)*H/roomY)
      const shift=(H-free-top)/2
      animate({x:mid.x+extent*21/H,z:mid.z+extent*shift/H,yaw:0,pitch:Math.PI/2,extent})
      return
    }
    if(action==="section"&&view.journey?.section){
      const box=new T.Box3()
      for(const point of view.journey.section.path)box.expandByPoint(project(point.lon,point.lat))
      const size=box.getSize(new T.Vector3()),mid=box.getCenter(new T.Vector3())
      // Fit between header and controls. On landscape phones the review
      // controls occupy a single row, while long names can wrap on portrait.
      const panel=el("mapCard")
      const free=panel.offsetTop>0?Math.min(H,panel.offsetTop):H*.75
      sectionCenter=Math.max(.2,free/2/H)
      const width=Math.max(W-116,W*.62),height=Math.max(60,free-38)
      const extent=Math.max(3.8,1.14*size.x*H/width,1.14*size.z*H/height)
      animate({x:mid.x,z:mid.z,extent,pitch:1.12,yaw:0})
      return
    }
    if (action === "journey") {
      frameRoute();
      return;
    }
    if (action === "focus" && view.journey?.focus) {
      const { x, z } = project(view.journey.focus.lon, view.journey.focus.lat);
      animate({ ...state, x, z, extent: Math.min(14, state.extent),pitch:0.94 });
      return;
    }
    if (action === "pick" && view.journey?.preview !== undefined && target) {
      const part = view.journey.preview;
      const gap = part === "all" ? 0 : routePair(view.journey, part).gap;
      // Keep the road and the tip of the edit pin in view together.
      const extent = Math.max(3.6, 2.9 * (gap + 30) / 67 * Math.max(H / Math.max(120, W-90), 1.5));
      animate({ ...preset(-1), extent });
      return;
    }
    if (action === "pick" && !target && selected < 0) {
      animate({...state,pitch:Math.PI/2});
      return;
    }
    if (
      action === "results" &&
      view.results.length &&
      new Set(view.results.map((m) => m.school.island)).size === 1
    ) {
      const items = view.results.map((m) => m.school);
      if (items.length < 22) {
        fit(items);
        return;
      }
    }
    animate(preset(selected));
  }
  function resize() {
    if (!field.clientWidth || !field.clientHeight) return;
    W = field.clientWidth;
    H = field.clientHeight;
    renderer.setPixelRatio(
      Math.min(devicePixelRatio, 2, Math.sqrt(2900000 / (W * H))),
    );
    renderer.setSize(W, H);
    if (!manual) move(lastAction);
    schedule();
  }
  new ResizeObserver(resize).observe(field);
  new ResizeObserver(() => {
    if ((view.journey?.parking || view.journey?.stopover) && !manual && W && H && !view.picking) frameRoute();
  }).observe(el("mapCard"));
  resize();
  const order = labelOrder(districts);
  const labelCanvas=document.createElement("canvas").getContext("2d")
  const font=getComputedStyle(field).fontFamily
  const widths=new Map<string,number>()
  function labelWidth(i:number,small:boolean){
    const name=schools[i].name
    const badge=schools[i].isPrivate && (metric!==5||value(i)==null) ? "私立" : format(value(i))
    const id=name+"_"+badge+small
    const cached=widths.get(id)
    if(cached)return cached
    const size=small?12:13
    let w=size*name.length+size*badge.length+(small?29:38)
    if(labelCanvas){
      labelCanvas.font=`700 ${size}px ${font}`
      const text=labelCanvas.measureText(name).width
      labelCanvas.font=`700 ${size}px system-ui,sans-serif`
      w=text+Math.max(small?23:25,labelCanvas.measureText(badge).width+(small?10:12))+(small?21:30)
    }
    widths.set(id,Math.ceil(w))
    return Math.ceil(w)
  }
  document.fonts.ready.then(()=>{widths.clear();schedule()})
  const tags = bars.map((_, i) => {
    const b = document.createElement("button");
    b.className = "tag";
    b.onclick = () => detail(i);
    b.hidden = true;
    el("labels").append(b);
    return b;
  });

  function update(next: MapState, action: Action) {
    view = next;
    region = view.region;
    metric = view.metric;
    selected = view.selected;
    target = view.target;
    values = new Map(
      view.results.map(({ school, courses, time }) => [
        school.index,
        metric === 5 ? (time ?? null) : rollup(courses, metric),
      ]),
    );
    if (selected >= 0 && !values.has(selected))
      values.set(
        selected,
        metric === 5 ? null : rollup(schools[selected].courses, metric),
      );
    bars.forEach(({ tint, pin }, i) => {
      const v = value(i),
        priv = schools[i].isPrivate && (metric !== 5 || v == null);
      const col = priv ? "#8656bb" : color(v);
      tint.color.set(col);
      pin.material.color.set(col);
      const name = safe(schools[i].name);
      const labelKey=[name,col,priv,format(v)].join("|")
      if(tags[i].dataset.label!==labelKey){
      tags[i].dataset.label=labelKey
      tags[i].innerHTML =
        "<span>" +
        name +
        '</span><b style="background:' +
        new T.Color(col).multiplyScalar(0.51).getStyle() +
        '">' +
        (priv ? "私立" : format(v)) +
        "</b>";
      }
      tags[i].classList.toggle("saved", view.saved.has(schools[i].short));
    });
    pin.hidden = !target || view.picking;
    if (target) pin.textContent = target.name;
    el("pickPin").hidden = !view.picking;
    field.classList.toggle("choosing", view.picking);
    field.classList.toggle("has-way", !!view.journey);
    canvas.dataset.metrics = metric + "";
    canvas.dataset.matches = String(values.size);
    move(action);
    schedule();
  }
  function render(now: number) {
    pending = 0;
    if (!field.clientWidth || !field.clientHeight) return;
    if (motion) {
      const t = matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 1
        : 1 - Math.exp(-Math.max(8, now - last) / 120);
      last = now;
      let error = 0;
      for (const k of Object.keys(state) as (keyof typeof state)[]) {
        const diff = motion[k] - state[k];
        state[k] += diff * t;
        error += Math.abs(diff);
      }
      if (error < 0.015 || t === 1) {
        state = motion;
        motion = null;
      } else schedule();
    }
    const { x, z, pitch, yaw, extent } = state,
      px = extent / H,
      c = Math.cos(yaw),
      s = Math.sin(yaw),
      cp = Math.cos(pitch);
    const lon = ((1752 + x / 256) / 2048) * 360 - 180,
      lat =
        (Math.atan(Math.sinh((1 - (868 + z / 256) / 1024) * Math.PI)) * 180) /
        Math.PI;
    setCenter(lon, lat);
    const place = el("locality"),
      area = district({ lon, lat });
    place.hidden = !area || (!target && px > 0.19);
    place.textContent = area || "地図の中心";
    const overhead = cp < 0.01;
    canvas.dataset.tilt = String(Math.round(90 - (pitch * 180) / Math.PI));

    const reading = selected >= 0;
    // Reserve the right-hand controls when fitting an entire route.
    const checking = view.journey?.preview !== undefined;
    const overview = view.journey?.parking || view.journey?.stopover;
    const off = view.picking ? 0 : overview ? parkOffset : mobile() && (view.reach || view.journey) ? -22 : 0;
    const centerY = view.picking ? 0.5 : checking ? reviewCenter : overview ? parkCenter : view.journey?.section ? sectionCenter : view.reach ? (H<350?.38:Math.max(.35,.5-75/H)) :
      view.journey && mobile() && el("mapGrade") ? (H<400?.47:.39) : view.journey || reading
        ? 0.5
        : mobile() && H > W
          ? 0.52
          : 0.49;
    const currentTilt = Math.round(90 - (pitch * 180) / Math.PI);
    el("tilt").title = currentTilt <= 6 ? "斜めから見る" : "真上から見る";
    el("tilt").setAttribute("aria-label", el("tilt").title);
    el("tilt").textContent = currentTilt <= 6 ? "立体" : "真上";
    const distance =
      (extent * (1.86 + 1.54 * T.MathUtils.smoothstep(px, 0.42, 1.2))) /
      Math.max(cp, 0.001);
    if (overhead) {
      cam = ortho;
      cam.left = (-W / 2 - off) * px;
      cam.right = (W / 2 - off) * px;
      cam.top = extent * centerY;
      cam.bottom = cam.top - extent;
    } else {
      cam = perspective;
      cam.fov = (2 * Math.atan(extent / (2 * distance)) * 180) / Math.PI;
      cam.aspect = W / H;
      cam.near = distance * 0.08;
      cam.far = distance * 6 + 200;
    }
    const range = cam === ortho ? 9000 : distance;

    const elevation = height(x, z);
    cam.position.set(
      x + range * s * cp,
      range * Math.sin(pitch) + elevation,
      z + range * c * cp,
    );

    cam.up.set(-s * Math.sin(pitch), cp, -c * Math.sin(pitch));
    cam.lookAt(x, elevation, z);
    cam.updateProjectionMatrix();
    if (cam === perspective) {
      cam.projectionMatrix.elements[8] = (-2 * off) / W;
      cam.projectionMatrix.elements[9] = 2 * centerY - 1;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
    cam.updateMatrixWorld();

    if (view.picking) {
      const pos = new T.Vector3(x, elevation, z).project(cam);
      el("pickPin").style.left = ((pos.x + 1) * W) / 2 + "px";
      el("pickPin").style.top = ((1 - pos.y) * H) / 2 + "px";

      events.center({
        lon,
        lat,
        kind: "ピン",
        name: district({ lon, lat }) || "地図で指定した地点",
      });
      (el("pickDone") as HTMLButtonElement).disabled = !!motion;
    }
    const photoSpan = extent * Math.max(W / H, 1);
    const usePhoto = imagery && photoSpan <= 128;
    const navigating=!!motion||pointers.size>0
    drawStreets(cam, px, overhead || usePhoto, navigating, canvas, usePhoto, elevation);
    photo(imagery, x, z, photoSpan, navigating,cam,samples.length);
    const meters =
      (40075017 / 524288 / Math.cosh((1 - (868 + z / 256) / 1024) * Math.PI)) *
      px;
    const len =
      [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000]
        .filter((m) => m / meters < 96)
        .pop() || 10;
    key.hidden=canvas.dataset.streetState!=="ready"&&canvas.dataset.streetState!=="fallback"
    scaleBar.style.width = len / meters + "px";
    scaleBar.textContent = len >= 1000 ? len / 1000 + " km" : len + " m";
    el("north").style.transform = "rotate(" + yaw + "rad)";
    if (canvas.parentElement!.hasAttribute("data-detail") !== px < 0.79)
      canvas.parentElement!.toggleAttribute("data-detail", px < 0.79);

    if (
      !demStarted &&
      px < 0.075 &&
      Math.abs(x + 410) < 76 &&
      Math.abs(z - 350) < 80 &&
      !motion
    ) {
      demStarted = true;
      nahaTerrain()
        .then((dem) => {
          samples.unshift(dem);
          canvas.dataset.nahaDem = "true";
          drawStreets.invalidate();
        })
        .catch(() => {
          canvas.dataset.nahaDem = "false";
        });
    }
    for (const [i, [tx, ty, w, h]] of tiles.entries()) {
      const near =
        Math.abs((tx - 1752) * 256 + w / 2 - x) < w * 0.5 + W * px * 0.62 &&
        Math.abs((ty - 868) * 256 + h / 2 - z) < h * 0.5 + extent;
      if (near && (!motion || !shown)) requestTile(i);
      const m = terrain.get(i);
      if (!m) continue;
      m.material.alphaTest = px < 0.79 ? 0.975 : 0.02;
      m.visible = near;
    }
    const active = view.region <= 3 ? view.region : 0;
    if (!shown) requestTile(active);
    if (!shown && (terrain.size || failed.has(active))) {
      shown = true;
      el("loading").hidden = true;
      events.ready();
    }
    if (failed.has(active)) {
      el("loading").textContent =
        "背景地図を取得できませんでした。再読み込みしてください。";
      el("loading").hidden = false;
    } else if (shown) el("loading").hidden = true;
    const small = mobile();
    const points: { i: number; x: number; y: number }[] = [];

    const graph = chart && !reading && !view.journey && !view.picking;
    focusRing.visible = false;
    canvas.dataset.selectedWidth = "0";
    const eye = new T.Vector3();
    bars.forEach((o, i) => {
      const { pos, column, model, pin } = o;
      const ground = height(pos.x, pos.z);
      const h =
        graph && value(i) != null
          ? (21 + fraction(value(i)) * 86) * (small ? 0.72 : 1) * px
          : 0;
      column.visible = model.visible = pin.visible = false;
      column.position.set(pos.x, ground + h / 2, pos.z);
      column.scale.set(12 * px, h, 12 * px);
      model.position.set(pos.x, ground, pos.z);
      pin.position.copy(model.position);
      const p = eye.set(pos.x, ground + h, pos.z).project(cam);
      o.x = o.y = -1e6;
      o.r = 0;

      if (
        view.reach || !matches(i) ||
        Math.abs(p.z) > 1 ||
        view.picking ||
        (view.journey && i !== selected)
      )
        return;
      o.x = ((p.x + 1) * W) / 2;
      o.y = ((1 - p.y) * H) / 2;
      if (o.x > 0 && o.x < W && o.y > 0 && o.y < H)
        points.push({ i, x: o.x, y: o.y });
    });
    for (const { i, x: sx, y: sy } of points) {
      const o = bars[i];
      let gap = Infinity;
      for (const q of points)
        if (i !== q.i) gap = Math.min(gap, Math.hypot(sx - q.x, sy - q.y));
      const focus = i === selected;
      const base =
        (small ? 58 : 71) -
        (small ? 27 : 32) * T.MathUtils.smoothstep(px, 0.14, 1.36);
      const width =
        focus && reading
          ? small
            ? Math.min(78, W * 0.2, H * 0.118)
            : 96
          : Math.min(base * (focus ? 1.14 : 1), gap * (focus ? 0.74 : 0.87));
      o.column.visible = graph && value(i) != null;

      o.model.visible =
        !graph &&
        !view.journey &&
        !imagery &&
        !view.campus &&
        width >= (px > 1 ? 25 : 30) &&
        (focus || (sy > 48 && sy < H - 52 && sx < W - 55));
      o.pin.visible = !o.column.visible && !o.model.visible;
      const diameter = focus
        ? T.MathUtils.clamp(gap * 0.72, 13, 22)
        : T.MathUtils.clamp(gap * 0.6, 10, overhead ? (small ? 19 : 24) : 18);
      o.pin.scale.setScalar(diameter * px);
      const depth = -eye
        .copy(o.model.position)
        .applyMatrix4(cam.matrixWorldInverse).z;
      const perspectiveScale = overhead ? 1 : depth / distance;
      o.model.scale.setScalar((width * px * perspectiveScale) / 10.7);
      o.pin.scale.multiplyScalar(perspectiveScale);
      if (focus && o.model.visible) {
        focusRing.visible = true;
        focusRing.position.copy(o.model.position);
        focusRing.scale.copy(o.model.scale);
        focusWash.material.color.copy(o.tint.color);
      }
      if (focus)
        canvas.dataset.selectedWidth = String(
          Math.round(o.model.visible ? width : diameter),
        );
      o.r = o.column.visible
        ? 9
        : o.model.visible
          ? width * 0.51
          : diameter * 0.5;
    }
    canvas.dataset.campuses = String(
      bars.filter((o) => o.model.visible).length,
    );
    canvas.dataset.chart = String(graph);
    showReach(meters)
    renderer.autoClear = true;
    renderer.render(scene, cam);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(overlay, cam);

    const bounds = field.getBoundingClientRect();
    const rects: number[][] = [];
    for (const control of [
      scale,
      ...field.querySelectorAll<HTMLElement>("[data-shield]"),
    ]) {
      const r = control.getBoundingClientRect();
      if (r.width && r.height)
        rects.push([
          r.left - bounds.left,
          r.top - bounds.top,
          r.right - bounds.left,
          r.bottom - bounds.top,
        ]);
    }
    const controls = rects.length;
    if (target && !view.picking) {
      const pos = project(target.lon, target.lat);
      pos.y = height(pos.x, pos.z);
      pos.project(cam);
      const x = ((pos.x + 1) * W) / 2,
        y = ((1 - pos.y) * H) / 2;
      pin.hidden = Math.abs(pos.z) > 1 || x < 0 || x > W || y < 0 || y > H;
      pin.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-100%)`;
      rects.push([x - 90, y - 72, x + 90, y + 15]);
    }
    if(view.picking){
      const r=el("pickPin").getBoundingClientRect()
      rects.push([r.left-bounds.left-4,r.top-bounds.top-4,r.right-bounds.left+4,r.bottom-bounds.top+5])
    }
    let lines = "";
      const pathPoint = (pt: Coord) => {
        const p = project(pt.lon, pt.lat);
        p.y = height(p.x, p.z);
        p.project(cam);
        return {
          x: Math.round((1 + p.x) * W * 0.5),
          y: Math.round((1 - p.y) * H * 0.5),
          visible: Math.abs(p.z) <= 1,
        };
      };
    const site = view.picking ? siteOf(schools[target?.school??-1]) : siteOf(schools[selected])
    if(site && (view.campus||view.picking||view.journey||view.reach) && meters < 5){
      const ring=outline(site).map(pathPoint)
      if(ring.length && ring.every(p=>p.visible)){
        const d="M"+ring.map(({x,y})=>x+" "+y).join("L")+"Z"
        lines+=`<g id="site-boundary" data-way="${site.way}" stroke-linejoin="round"><path d="${d}" fill="#00ab93" fill-opacity=".13" stroke="#ffffff" stroke-opacity=".94" stroke-width="5"/><path d="${d}" fill="none" stroke="#007569" stroke-width="2.5"/></g>`
        if(!view.journey)for(const [i,gate] of entries(site).entries()){
          const {x,y}=pathPoint(gate)
          if(x<0||x>W||y<0||y>H)continue
          const touching=view.picking&&Math.hypot(x-W/2,y-H/2)<28
          const cy=touching?y+22:y
          lines+=`<g class="gate" data-node="${gate.node}" data-act="gate" data-id="${i}"><circle cx="${x}" cy="${cy}" r="17" fill="transparent"/>${touching?`<path d="M${x} ${y}V${cy}" stroke="#9b411a" stroke-width="2.5"/>`:""}<circle cx="${x}" cy="${cy}" r="11" fill="#a44315" stroke="white" stroke-width="2.5"/><text x="${x}" y="${cy+4}" class="end" text-anchor="middle">${gate.code}</text></g>`
          rects.push([x-14,cy-14,x+14,cy+14])
        }
      }
    }

    if(view.picking&&target?.school!=null){
      const school=schools[target.school]
      const point=project(school.lon,school.lat)
      point.y=height(point.x,point.z)
      point.project(cam)
      const sx=Math.round((1+point.x)*W/2),sy=Math.round((1-point.y)*H/2)
      if(sx>=0&&sx<=W&&sy>=0&&sy<=H&&Math.abs(point.z)<=1){
        const label=school.name+"（代表点）"
        const w=Math.min(W-16,label.length*13+22)
        const left=w/2+6,right=W-6-w/2
        const clear=(cx:number,cy:number)=>cy>2&&cy+26<H-2&&!rects.some(([l,t,r,b])=>cx+w/2+3>l&&cx-w/2-3<r&&cy+28>t&&cy-3<b)
        const candidates=[sx,sx-45,sx+45,sx-92,sx+92].map(x=>Math.max(left,Math.min(right,x)))
        lines+=`<g id="school-anchor"><circle cx="${sx}" cy="${sy}" r="8" fill="#047875" stroke="#fff" stroke-width="3"/>`
        for(const y of [sy+26,sy-58,sy+58,sy-92]){
          const cx=candidates.find(x=>clear(x,y))
          if(cx==null)continue
          lines+=`<path stroke="#06736e" stroke-width="1.6" d="M${sx} ${sy} L${cx} ${y+12}"/>
          <rect x="${cx-w/2}" y="${y}" rx="10" width="${w}" height="26" fill="#f9ffff" stroke="#238984"/>
          <text text-anchor="middle" x="${cx}" y="${y+18}" style="font-size:12px;stroke:none;fill:#006561">${safe(label)}</text>`
          rects.push([cx-w/2,y-3,cx+w/2,y+30])
          break
        }
        lines+="</g>"
        rects.push([sx-10,sy-10,sx+10,sy+10])
      }
    }
    if(view.reach){
      const r=view.reach
      const location=pathPoint(r.endpoint)
      const end=r.area&&pathPoint(r.area.anchor)
      const mark=(p:ReturnType<typeof pathPoint>,name:string,label:string,color:string,size:number)=>{
         if(!p.visible)return
         lines+=`<g id="${name}" transform="translate(${p.x} ${p.y})"><circle r="${size+3}" fill="#102e5326"/><circle r="${size}" fill="${color}" stroke="white" stroke-width="2.5"/>${label?`<text class="end" text-anchor="middle" y="4">${label}</text>`:""}</g>`
         rects.push([p.x-size-4,p.y-size-4,p.x+size+4,p.y+size+4])
      }
      const apart=end&&Math.hypot(end.x-location.x,end.y-location.y)>22
      if(apart)mark(location,"reach-school",r.adjusted?"点":"校","#123c54",11)
      mark(end??location,"reach-anchor",apart?"":"着","#083e54",apart?6:13)
      if(r.spot)mark(pathPoint(r.spot),"reach-spot","発","#bc284b",13)
    }
    const trip = view.journey;
    if (trip?.stopover) {
      lines += stopInk(trip, pathPoint, rects, W, H);
    } else if (trip) {
      const endpoints: string[] = [];
      const circles = (pt: Coord, label: string, color: string, r: number, lift = 0) => {
        const { x, y:base, visible } = pathPoint(pt);
        if (visible) {
          const y=base-lift;
          if(lift) endpoints.push(`<path d="M${x} ${base}V${y}" stroke="white" stroke-width="4"/><path d="M${x} ${base}V${y}" stroke="${color}" stroke-width="2"/>`)
          endpoints.push(
            `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="white" stroke-width="2.5"/><text x="${x}" y="${y + 4}" text-anchor="middle" class="end">${label}</text>`,
          );
          rects.push([x - 12, y - 12, x + 12, y + 12]);
        }
      };
      lines +=
        '<g id="footpath" fill="none" stroke-linejoin="round" stroke-linecap="round">';
      const shared = checking && trip.legs.length===1 && sameAccess(trip.legs[0]);
      const parkModes = parkingOrder(trip.parking?.back);
      for (const [j, leg] of trip.legs.entries()) {
        if(shared)continue;
        if (leg.path.length < 2) continue;
        const dash = trip.parking && parkModes[j]==="walk" ? ' stroke-dasharray="9 6"' : "";
        const path = leg.path.map(pathPoint);
        let d = "",
          outline = "",
          current = "",
          strokes = "";
        const flush = () => {
          if (d)
            strokes += `<path d="${d}" stroke="${current}" stroke-width="5"${dash}/>`;
          d = "";
        };
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i];
          if (!a.visible || !b.visible) {
            flush();
            continue;
          }
          const col =
            trip.parking ? parkingColors[parkModes[j]] :
            trip.legs.length === 3 && j === 1
              ? slopePalette.transit
              : (trip.colors?.[i - 1] ?? slopePalette.flat);
          const p = "M" + a.x + " " + a.y,
            q = "L" + b.x + " " + b.y;
          if (col !== current) flush();
          current = col;
          if (!d) {
            outline += p;
            d = p;
          }
          d += q;
          outline += q;
        }
        flush();
        lines +=
          `<path d="${outline}" stroke="white" stroke-width="9"/>` + strokes;
        if (!trip.parking && j === 1) {
          circles(leg.path[0], "乗", slopePalette.transit, 11);
          circles(leg.path.at(-1)!, "降", slopePalette.transit, 11);
        }
      }
      lines += "</g>";
      const start = trip.legs[0].path[0], end = trip.legs.at(-1)!.path.at(-1)!;
      const ink = ["#00586a","#c33250"];
      const isClose = (a:Coord, b:Coord, r:number) => {
        const s=pathPoint(a),t=pathPoint(b);
        return Math.hypot(s.x-t.x,s.y-t.y)<r;
      };
      const crowded = checking && isClose(start,end,26);
      if(shared){
        circles(start,"道","#173d5c",12);
      }else if(crowded && trip.preview === "all"){
        circles(start,"発着","#173d5c",16);
      } else {
        if((!crowded||trip.preview===0)&&(trip.legs.length===1||trip.legs[0].length>.5))circles(start, "発", ink[0], 12);
        if((!crowded||trip.preview===1)&&(trip.legs.length===1||trip.legs.at(-1)!.length>.5))circles(end, "着", ink[1], 12);
      }
      if (trip.parking) {
        const via=trip.parking.point;
        const busy=isClose(via,end,30)||isClose(via,start,30);
        const nearTop=pathPoint(via).y<58;
        circles(via,"P","#14446d",13,busy?(nearTop?-37:37):0);
        // Retain actual end points of the two networks if separated.
        for(const [i,pt] of [trip.legs[0].path.at(-1)!, trip.legs[1].path[0]].entries()){
          if(!isClose(pt,via,18)&&!isClose(pt,end,16)&&!isClose(pt,start,16))
            circles(pt,"",parkingColors[parkModes[i]],5);
        }
      }
      // Hollow circles are the requested positions. Never imply that the
      // gap to the route is traversable. Distinguish this from a path edge.
      if(checking && !view.picking) for(const side of [0,1] as const) {
        if(trip.preview!=="all" && trip.preview!==side)continue;
        const { wanted, reached, gap } = routePair(trip,side);
        const { x, y, visible }=pathPoint(wanted);
        if(shared){
          if(!visible||isClose(wanted,reached,25))continue;
          if(trip.preview==="all" && isClose(trip.from,trip.to,26)){
            if(!side)circles(wanted,"両点","#006e79",16);
          }else circles(wanted,side?"着":"発",ink[side],12);
          continue;
        }
        if(!visible||gap<5||isClose(wanted,reached,trip.preview==="all"?25:18))continue;
        const r=isClose(wanted,reached,24)?4:8;
        endpoints.push(`<g class="requested-point" data-end="${side}"><circle cx="${x}" cy="${y}" r="${r}" fill="white" stroke="white" stroke-width="7"/><circle cx="${x}" cy="${y}" r="${r}" fill="white" stroke="${ink[side]}" stroke-width="3.5"/></g>`);
        rects.push([x-12,y-12,x+12,y+12]);
      }
      if(trip.section){
        const points=trip.section.path.map(pathPoint)
        let path="",connected=false
        for(const p of points){
          if(!p.visible){connected=false;continue}
          path+=(connected?"L":"M")+p.x+" "+p.y
          connected=true
        }
        const color=trip.section.color
        lines+=`<g id="walk-section" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="${path}" stroke="#132f4a" stroke-width="13"/><path d="${path}" stroke="white" stroke-width="10"/><path d="${path}" stroke="${color}" stroke-width="6"/>`
        for(const p of [points[0],points.at(-1)!])if(p.visible){
          lines+=`<circle cx="${p.x}" cy="${p.y}" r="7" stroke="white" stroke-width="3" fill="${color}"/>`
          rects.push([p.x-11,p.y-11,p.x+11,p.y+11])
        }
        lines+="</g>"
      }
      if (trip.focus) {
        const m=pathPoint(trip.focus)
        if(m.visible){
          endpoints.push(`<circle id="route-focus" cx="${m.x}" cy="${m.y}" r="10" fill="#ffad10" stroke="#0b384f" stroke-width="2"/><circle cx="${m.x}" cy="${m.y}" r="5" fill="white"/>`)
          rects.push([m.x-13,m.y-13,m.x+13,m.y+13])
        }
      }
      lines += endpoints.join("");
    }
    tags.forEach((t) => (t.hidden = true));
    const leaders:Leader[]=[]
    const mobileTags=matchMedia("(max-width:840px)").matches
    for (const i of [
      ...new Set([
        selected,

        ...order.filter((i) => view.saved.has(schools[i].short)),
        ...order.filter((i) => region >= 4 && districts[i] === region),
        ...order.filter((i) => region !== 0 && px < 1 && bars[i].model.visible),
        ...order,
      ]),
    ]) {
      if (reading && i !== selected) continue;
      const p = points.find((p) => p.i === i);
      if (!p) continue;

      if (rects.length - controls >= (small ? 7 : 13) && points.length > 12)
        break;
      const w=Math.min(W-24,labelWidth(i,mobileTags)),
        h = mobileTags ? 29 : 33;
      const sign = p.x > W * 0.57 ? 1 : -1;
      const radius = bars[i].r;
      if (i === selected && bars[i].pin.visible) {
        lines += `<circle cx="${p.x}" cy="${p.y}" r="${radius + 2}" fill="none" stroke="white" stroke-width="5"/><circle cx="${p.x}" cy="${p.y}" r="${radius + 2}" fill="none" stroke="#093c54" stroke-width="2.5"/>`;
      }
      const above = radius * (bars[i].model.visible ? 1.62 : 1) + h / 2 + 6;
      for (const [dx, dy, extra = 0] of [
        [0, -above],
        [0, radius + h / 2 + 6],
        [sign, -34],
        [-sign, -38],
        [sign, 32],
        [-sign, 36],
        [sign, -76],
        [-sign, -86],
        [sign, 74],
        [-sign, 80],
        ...(i === selected
          ? [54, -54, 102, -102, 134, -134, 165, -165].flatMap((d) => [
              [sign, d, 24],
              [-sign, d, 24],
              [sign, d],
              [-sign, d],
            ])
          : []),
      ]) {
        const X = Math.round(
            p.x +
              (dx === 0
                ? -w / 2
                : dx > 0
                  ? radius + 9 + extra
                  : -radius - 9 - w - extra),
          ),
          Y = Math.round(p.y + dy - h / 2);
        if (X < 8 || Y < 9 || X + w > W - 8 || Y + h > H - 18) continue;
        if (
          rects.some(
            ([l, t, r, b]) =>
              X < r + 10 && X + w > l - 10 && Y < b + 10 && Y + h > t - 10,
          ) ||
          points.some(
            (q) =>
              q.x > X - bars[q.i].r &&
              q.x < X + w + bars[q.i].r &&
              q.y > Y - bars[q.i].r &&
              q.y < Y + h + bars[q.i].r * 1.4,
          )
        )
          continue;
        const rect=[X,Y,X+w,Y+h]
        if(leaders.some(lead=>obstructed(lead,rect)))continue
        if(dx){
          const lead:Leader=[p.x,p.y,X+(dx>0?0:w),Y+h/2]
          if(leaders.some(l=>crossed(l,lead))||rects.slice(controls).some(rect=>obstructed(lead,rect)))continue
          leaders.push(lead)
        }
        rects.push(rect);
        const tag = tags[i];
        tag.hidden = false;
        tag.style.left = X + "px";
        tag.style.top = Y + "px";
        tag.style.width = w + "px";
        tag.classList.toggle("focus", i === selected);
        tag.dataset.anchor = [Math.round(p.x), Math.round(p.y)].join(",");
        tag.dataset.align = dx ? "side" : dy < 0 ? "above" : "below";
        if (dx) {
          const tx = X + (dx > 0 ? 0 : w),
            ty = Y + h / 2;
          const f = radius / Math.hypot(tx - p.x, ty - p.y);
          lines += `<path stroke="#184560a8" stroke-width="1.4" fill="none" d="M${p.x + (tx - p.x) * f} ${p.y + (ty - p.y) * f} L${tx} ${ty}"/>`;
        }
        break;
      }
    }
    for(const [ax,ay,bx,by] of leaders){
       rects.push([Math.min(ax,bx),Math.min(ay,by),Math.max(ax,bx),Math.max(ay,by)])
    }
    for (const p of points) {
      const r = bars[p.i].r;
      rects.push([p.x - r, p.y - r * 1.38, p.x + r, p.y + r]);
    }
    lines += drawMarks(
      cam,
      px,
      W,
      H,
      small,
      rects,
      graph ? points : [],
      overhead,
      x,
      z,
      target,
      !!view.reach,
      schools[selected]?.name,
    );
    for (const [name, lon, lat] of places) {
      const screen = project(lon, lat).project(cam);
      if (Math.abs(screen.z) > 1 || name === "那覇空港") continue;
      const cx = ((screen.x + 1) * W) / 2,
        cy = ((1 - screen.y) * H) / 2;
      const half = name.length * (small ? 6 : 8);
      if (cx < half + 10 || cx > W - half - 10 || cy < 17 || cy > H - 22)
        continue;
      if (
        rects.some(
          ([l, t, r, b]) =>
            cx + half + 6 > l &&
            cx - half - 6 < r &&
            cy + 14 > t &&
            cy - 14 < b,
        ) ||
        points.some(
          (q) =>
            Math.abs(cx - q.x) < half + 5 &&
            cy > q.y - 12 &&
            cy < q.y + (graph ? 54 : 13),
        )
      )
        continue;
      rects.push([cx - half, cy - 10, cx + half, cy + 10]);
      lines +=
        '<text text-anchor="middle" x="' +
        cx +
        '" y="' +
        (cy + 5) +
        '">' +
        name +
        "</text>";
    }
    el("lines").innerHTML = lines;
    canvas.dataset.visible = points.map((p) => p.i).join(",");
    canvas.dataset.moving = String(!!motion);
  }

  // About 210 m vertically at school latitudes. Use the same limit
  // for pinch, button and wheel navigation.
  const minExtent=3.1
  function zoom(f: number) {
    manual = true;
    const base = motion ?? state;
    animate({ ...base, extent: T.MathUtils.clamp(base.extent * f, minExtent, 3600) });
  }
  el("reset").onclick = () =>
    move(
      view.picking?"pick":view.journey?.section?"section":view.journey
        ? "journey"
        : view.reach ? "reach" : view.campus ? "campus" : selected >= 0
          ? "school"
          : target
            ? "target"
            : "region",
    );
  el("tilt").onclick = () => {
    manual = true;
    const base = motion ?? state;
    const pitch = base.pitch > 1.46 ? 0.68 : Math.PI / 2;
    animate({ ...base, pitch });
  };
  el("lines").onclick = (e) => {
    const node = (e.target as Element).closest<SVGGElement>("[data-poi]");
    if (!node || view.picking) return;
    const id = Number(node.dataset.poi);
    const p = id < 0 ? roadPoints[-1 - id] : allPoints[id];
    if (p) events.point(p);
  };
  el("plus").onclick = () => zoom(0.65);
  el("minus").onclick = () => zoom(1.5);

  const setPitch = (angle: number) =>
    T.MathUtils.clamp(angle, 0.43, Math.PI / 2);
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-label",
    "高校地図。上下で傾き、左右で回転、プラスとマイナスで拡大縮小",
  );
  canvas.onkeydown = (e) => {
    if (e.key === "+" || e.key === "-") zoom(e.key === "+" ? 0.65 : 1.5);
    else if (e.key === "ArrowUp" || e.key === "ArrowDown")
      animate({
        ...(motion ?? state),
        pitch: setPitch(
          (motion ?? state).pitch + (e.key === "ArrowUp" ? 0.23 : -0.23),
        ),
      });
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
      animate({
        ...(motion ?? state),
        yaw: (motion ?? state).yaw + (e.key === "ArrowLeft" ? 0.23 : -0.23),
      });
    else return;
    e.preventDefault();
  };
  el("north").onclick = () => animate({ ...state, yaw: 0 });

  function moveBy(dx: number, dy: number) {
    const f = state.extent / H,
      u = dy / Math.sin(state.pitch),
      c = Math.cos(state.yaw),
      s = Math.sin(state.yaw);
    state.x -= f * (dx * c + u * s);
    state.z -= f * (u * c - dx * s);
  }
  function zoomAbout(clientX: number, clientY: number, next: number) {
    const b = canvas.getBoundingClientRect();
    const f = next / state.extent;
    moveBy(
      (clientX - b.left - W / 2) * (f - 1),
      (clientY - b.top - H / 2) * (f - 1),
    );
    state.extent = next;
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    motion = null;
    manual = true;
    zoomAbout(
      e.clientX,
      e.clientY,
      T.MathUtils.clamp(state.extent * Math.exp(e.deltaY * 0.0017), minExtent, 3600),
    );
    schedule();
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  const pointers = new Map<number, PointerEvent>();
  let moved = 0;
  canvas.onpointerdown = (e) => {
    motion = null;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
    moved = pointers.size > 1 ? 20 : 0;
  };
  canvas.onpointermove = (e) => {
    const old = pointers.get(e.pointerId);
    if (!old) return;
    const dx = e.clientX - old.clientX,
      dy = e.clientY - old.clientY;
    moved += Math.hypot(dx, dy);
    const other = [...pointers.values()].find(
      (p) => p.pointerId !== e.pointerId,
    );

    manual = true;
    if (other) {
      const angle = (p: PointerEvent) =>
        Math.atan2(p.clientY - other.clientY, p.clientX - other.clientX);
      const rot = angle(e) - angle(old);
      state.yaw += Math.atan2(Math.sin(rot), Math.cos(rot));
      const dist = (p: PointerEvent) =>
        Math.max(
          4,
          Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY),
        );
      zoomAbout(
        (e.clientX + other.clientX) / 2,
        (e.clientY + other.clientY) / 2,
        T.MathUtils.clamp((state.extent * dist(old)) / dist(e), minExtent, 3600),
      );
      moveBy(dx / 2, dy / 2);
    } else if (e.buttons === 2 || e.shiftKey) {
      state.yaw -= dx * 0.006;
      state.pitch = setPitch(state.pitch + dy * 0.006);
    } else moveBy(dx, dy);
    pointers.set(e.pointerId, e);
    schedule();
  };
  canvas.onpointercancel = (e) => {pointers.delete(e.pointerId);schedule()};
  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId);
    schedule();
    if (moved > 6 || e.button !== 0) return;

    const b = canvas.getBoundingClientRect(),
      px = e.clientX - b.left,
      py = e.clientY - b.top;
    if (view.picking) {
      const ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2((px / W) * 2 - 1, 1 - (py / H) * 2), cam);
      const v = new T.Vector3();
      if (ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), v)) {
        if (state.extent < 45)
          ray.ray.intersectPlane(
            new T.Plane(new T.Vector3(0, 1, 0), -height(v.x, v.z)),
            v,
          );
        animate({
          ...state,
          x: v.x,
          z: v.z,
          extent: Math.max(
            6,
            Math.min(state.extent, Math.max(7, state.extent * 0.38)),
          ),
        });
      }
      return;
    }
    if(view.journey?.preview!==undefined||view.journey?.stopover)return;
    if(view.reach){
      if(!motion&&layer&&view.reach.area){
        const hit=layer.pick(px,py,W,H,cam,e.pointerType==="touch"?15:10)
        if(hit)events.road(hit)
      }
      return
    }
    const d = (o: (typeof bars)[number]) => Math.hypot(o.x - px, o.y - py);
    const closest = bars.slice().sort((a, b) => d(a) - d(b))[0];
    if (d(closest) < Math.max(17, closest.r)) detail(bars.indexOf(closest));
    else {
      const ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2((px / W) * 2 - 1, 1 - (py / H) * 2), cam);
      const hit = ray.intersectObjects(
        bars.flatMap((o) =>
          o.column.visible ? [o.column] : o.model.visible ? [o.model] : [],
        ),
      )[0];
      if (hit)
        detail(
          bars.findIndex(
            (o) =>
              o.column === hit.object ||
              o.model === hit.object ||
              o.model === hit.object.parent,
          ),
        );
    }
  };

  update(
    view,
    view.picking
      ? "pick"
      : view.journey?.section ? "section" : view.journey
        ? "journey"
        : view.reach ? "reach" : view.campus ? "campus" : selected >= 0
          ? "school"
          : target
            ? "target"
            : "region",
  );
  function highlight(){
    if(lastAction==="focus"&&!manual)move("focus")
    else schedule()
  }
  return { update, resize, move, highlight };
}
