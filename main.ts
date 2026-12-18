import { streets } from "./streets";
import { nearby, prepare } from "./marks";
import * as T from "three";
import schools from "./schools.json";
import tiles from "./tiles.json";
const el = (id: string) => document.getElementById(id)!;
const path = (d: string) =>
  '<svg class="icon" viewBox="0 0 24 24"><path d="' + d + '"/></svg>';
const icons = [
  "M4 20v-6m7 6V4m7 16V9",
  "M8 5H5v16h14V5h-3M9 3h6v4H9zM8 14l3 3 5-6",
  "M3 18l7-8 4 4 7-9m-6 0h6v6",
  "M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0m0-17q7 4 0 8m1 3q5 1 5 6",
  "M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z",
];
el("reset").innerHTML = path(
  "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 1v5m0 12v5M1 12h5m12 0h5M12 11v2",
);
const metrics = ["偏差値", "内申点", "志願倍率", "募集定員", "特色選抜"];
const regions = ["沖縄本島", "久米島", "宮古島", "石垣島", "那覇周辺", "中部"];
const limits = [
  [35, 67],
  [60, 150],
  [0, 1.7],
  [0, 400],
  [20, 50],
];
const units = ["", "点", "倍", "人", "%"];
const colors = ["#3061df", "#0096bc", "#029974", "#f28a16", "#ed395f"];
const nav = document.querySelector("nav")!,
  dialog = document.querySelector("dialog")!;
const articles = [...document.querySelectorAll("article")];
const mobile = () => matchMedia("(max-width:850px),(max-height:620px)").matches;
let flatView = false;
let metric = 0,
  region = 0,
  selected = -1,
  fly = (idx: number) => {},
  redraw = () => {};
function value(i: number) {
  const vals = schools[i].courses
    .map((c) => c.v[metric])
    .filter((x): x is number => x != null);
  return vals.length
    ? metric === 3
      ? vals.reduce((a, b) => a + b, 0)
      : Math.max(...vals)
    : null;
}
const format = (v: number | null) =>
  v == null ? "—" : (metric === 2 ? v.toFixed(2) : v) + units[metric];
const fraction = (v: number | null) =>
  v == null
    ? 0
    : T.MathUtils.clamp(
        (v - limits[metric][0]) / (limits[metric][1] - limits[metric][0]),
        0,
        1,
      );
function color(v: number | null) {
  const f = fraction(v) * 4,
    k = Math.min(3, Math.floor(f));
  return v == null
    ? "#b4bfd0"
    : "#" +
        new T.Color(colors[k])
          .lerp(new T.Color(colors[k + 1]), f - k)
          .getHexString();
}
function buttons(
  node: HTMLElement,
  names: string[],
  active: number,
  click: (n: number) => void,
) {
  node.replaceChildren(
    ...names.map((name, i) => {
      const b = document.createElement("button");
      b.innerHTML = (node === nav ? "" : path(icons[i])) + name;
      b.setAttribute("aria-pressed", String(i === active));
      b.onclick = () => {
        [...node.children].forEach((c) =>
          c.setAttribute("aria-pressed", String(c === b)),
        );
        click(i);
      };
      return b;
    }),
  );
}
function change(n: number) {
  metric = n;
  el("legend").innerHTML =
    (n < 3 ? "2026" : "2027") +
    "年度 ・ " +
    [
      "校内最高値",
      "校内最高値",
      "一般選抜の最高値",
      "全学科合計",
      "募集割合の上限・最大",
    ][n] +
    '<div style="background:linear-gradient(90deg,' +
    colors.join(",") +
    ')"></div><span>' +
    limits[n].map((v) => "<b>" + format(v) + "</b>").join("") +
    "</span>";
  redraw();
}
buttons(el("metrics"), metrics, 0, change);
change(0);
buttons(nav, regions, 0, (n) => {
  region = n;
  selected = -1;
  stamp();
  fly(-1);
});
const area = (i: number) =>
  schools[i].lon > 127
    ? 0
    : schools[i].lon > 126
      ? 1
      : schools[i].lon > 125
        ? 2
        : 3;
function show(html: string) {
  el("content").innerHTML = html;
  dialog.showModal();
  dialog.scrollTop = 0;
}
const key = "atlas.saved.v1";
let saved = new Set<string>();
try {
  const data = JSON.parse(localStorage.getItem(key) || "[]");
  saved = new Set(
    schools
      .map((s) => s.name)
      .filter((n) => Array.isArray(data) && data.includes(n)),
  );
} catch {}
function counter() {
  const b = el("saved").querySelector("b")!;
  b.hidden = !saved.size;
  b.textContent = String(saved.size);
}
counter();
function stamp() {
  el("islandStamp").className = "area" + (region < 4 ? region : 0);
  el("islandStamp").querySelector("strong")!.textContent = regions[region];
}
let started = false;
function enterMap(n: number, i = -1) {
  const opening = document.body.classList.contains("welcome");
  if (location.hash !== "#map") history.pushState(null, "", "#map");
  document.body.classList.remove("welcome");
  window.scrollTo(0, 0);
  region = n;
  selected = i;
  stamp();
  [...nav.children].forEach((c, j) =>
    c.setAttribute("aria-pressed", String(region === j)),
  );
  if (!started) {
    started = true;
    init().catch((e) => {
      console.error(e);
      el("loading").textContent =
        "3Dを表示できません。高校一覧から検索できます。";
    });
  } else if (opening) {
    if (flatView) el("mode").click();
    window.dispatchEvent(new Event("resize"));
  } else fly(i);
}
el("explore").onclick = el("begin").onclick = () => enterMap(0);
el("islandStamp").onclick = () => (location.hash = "home");
document
  .querySelectorAll<HTMLButtonElement>("[data-island]")
  .forEach((b) => (b.onclick = () => enterMap(Number(b.dataset.island))));
window.addEventListener("hashchange", () => {
  dialog.close();
  if (location.hash === "#map") enterMap(region, selected);
  else {
    document.body.classList.add("welcome");
    window.scrollTo(0, 0);
  }
});
function detail(i: number, fromSaved = false) {
  enterMap(area(i), i);
  const article = articles[i].cloneNode(true) as HTMLElement;
  const h = article.querySelector("h2")!,
    p = article.querySelector("p")!;
  h.outerHTML =
    '<div class="spot area' +
    region +
    '"><span class="painting"></span><small>' +
    regions[region] +
    "</small>" +
    h.outerHTML +
    "</div>";
  p.outerHTML =
    '<div class="placeLine">' +
    p.outerHTML +
    '<button id="star"></button></div>' +
    nearby(schools[i].lon, schools[i].lat);
  show(
    article.outerHTML +
      '<button class="back">' +
      (fromSaved ? "気になる高校" : "高校一覧") +
      "に戻る</button>",
  );
  const star = el("star"),
    name = schools[i].name;
  function refresh() {
    const active = saved.has(name);
    star.setAttribute("aria-pressed", String(active));
    star.innerHTML =
      el("saved").querySelector("svg")!.outerHTML +
      (active ? "保存済み" : "保存");
    counter();
  }
  refresh();
  star.onclick = () => {
    if (saved.has(name)) saved.delete(name);
    else saved.add(name);
    refresh();
    try {
      localStorage.setItem(key, JSON.stringify([...saved]));
    } catch {
      star.insertAdjacentText("beforeend", "（今回のみ）");
    }
  };
  dialog.querySelector<HTMLButtonElement>(".back")!.onclick = () =>
    list(false, fromSaved);
}
function list(focus = true, onlySaved = false) {
  show(
    "<h2>" +
      (onlySaved ? "気になる高校" : "高校一覧") +
      '</h2><input type="search" aria-label="高校名・学科・住所" placeholder="高校名・学科・住所を入力"><p id="count"></p><div id="rows"></div>',
  );
  const q = dialog.querySelector("input")!;
  function filter() {
    let count = 0;
    el("rows").replaceChildren();
    schools.forEach((s, i) => {
      if (onlySaved && !saved.has(s.name)) return;
      if (
        !(
          s.name +
          "高校 " +
          s.address +
          " " +
          s.courses.map((c) => c.dept).join(" ")
        ).includes(q.value.trim())
      )
        return;
      const b = document.createElement("button");
      b.className = "row";
      const city =
        s.address.replace(/^沖縄県(?:.*?郡)?/, "").match(/^.+?[市町村]/)?.[0] ??
        regions[area(i)];
      const v = value(i);
      b.innerHTML = `<strong>${s.name}高校<span>${city}　·　${s.courses.length}課程</span></strong><b>${format(v)}<i style="--level:${fraction(v) * 100}%;--tone:${color(v)}"></i></b> ›`;
      b.onclick = () => detail(i, onlySaved);
      el("rows").append(b);
      count++;
    });
    el("count").textContent =
      count +
      " 校　／　" +
      metrics[metric] +
      " ・ " +
      (metric === 3 ? "合計" : "校内最高値");
  }
  if (onlySaved) {
    q.insertAdjacentHTML(
      "beforebegin",
      "<p>学校の詳細で♡を押すと、このブラウザに保存できます。</p>",
    );
    q.hidden = !saved.size;
  }
  q.oninput = filter;
  filter();
  if (focus) q.focus();
}
el("list").onclick = () => list(false);
el("search").onclick = () => list();
el("saved").onclick = () => list(false, true);
el("about").onclick =
  el("help").onclick =
  el("credit").onclick =
    () => show(el("guide").innerHTML);
el("close").onclick = () => dialog.close();
dialog.onclick = (e) => {
  if (
    e.target === dialog &&
    !(
      e.clientX >= dialog.offsetLeft &&
      e.clientX <= dialog.offsetLeft + dialog.offsetWidth &&
      e.clientY >= dialog.offsetTop &&
      e.clientY <= dialog.offsetTop + dialog.offsetHeight
    )
  )
    dialog.close();
};
el("directory").hidden = true;
const project = (lon: number, lat: number) =>
  new T.Vector3(
    (((180 + lon) / 360) * 2048 - 1752) * 256,
    0,
    ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 1024 - 868) *
      256,
  );
async function init() {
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
  const loader = new T.TextureLoader();
  const terrain = await Promise.all(
    tiles.map(async ([x, y, w, h], i) => {
      const img = new Image();
      img.src = "./" + i + ".png";
      const [texture] = await Promise.all([
        loader.loadAsync("./" + i + ".webp"),
        img.decode(),
      ]);
      texture.colorSpace = T.SRGBColorSpace;
      texture.anisotropy = 2;
      const c = document.createElement("canvas"),
        a = (c.width = img.width),
        b = (c.height = img.height),
        ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, a, b).data;
      const g = new T.PlaneGeometry(w, h, a - 1, b - 1);
      g.rotateX(-Math.PI / 2);
      for (let n = 0; n < a * b; n++)
        g.attributes.position.setY(n, (data[4 * n] / 11) ** 2 * 0.019);
      // Merge contiguous sea cells into two triangles per run.
      const indices: number[] = [];
      for (let row = 0; row < b - 1; row++) {
        for (let col = 0; col < a - 1;) {
          const left = row * a + col;
          function flat(n: number) {
            return !data[n * 4] && !data[(n + a) * 4];
          }
          if (flat(left))
            while (
              col < a - 2 &&
              flat(row * a + col + 1) &&
              flat(row * a + col + 2)
            )
              col++;
          const right = row * a + ++col;
          indices.push(left, left + a, right, left + a, right + a, right);
        }
      }
      g.setIndex(indices);
      g.computeVertexNormals();
      const m = new T.Mesh(
        g,
        new T.MeshLambertMaterial({
          map: texture,
          transparent: true,
          side: T.FrontSide,
          alphaTest: 0.02,
        }),
      );
      m.position.set((x - 1752) * 256 + w / 2, 0, (y - 868) * 256 + h / 2);
      m.renderOrder = -5;
      m.material.depthWrite = false;
      samples.push((wx, wz) => {
        const u = ((wx - m.position.x) / w + 0.5) * (a - 1),
          v = ((wz - m.position.z) / h + 0.5) * (b - 1);
        if (u < 0 || v < 0 || u >= a - 1 || v >= b - 1) return;
        const ix = Math.floor(u),
          iy = Math.floor(v),
          index = iy * a + ix;
        const row = (k: number) =>
          T.MathUtils.lerp(
            g.attributes.position.getY(k),
            g.attributes.position.getY(k + 1),
            u - ix,
          );
        return T.MathUtils.lerp(row(index), row(index + a), v - iy);
      });
      scene.add(m);
      return m;
    }),
  );
  scene.add(new T.AmbientLight(0xffffff, 2.15));
  const sun = new T.DirectionalLight(0xffffff, 1.3);
  sun.position.set(-5, 7, -4);
  scene.add(sun);
  const halo = document.createElement("canvas");
  halo.width = halo.height = 64;
  const ctx = halo.getContext("2d")!,
    gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "white");
  gradient.addColorStop(0.68, "#fff");
  gradient.addColorStop(0.74, "#fff0");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const glow = new T.CanvasTexture(halo);
  const scale = document.createElement("div");
  scale.id = "scale";
  el("world").append(scale);
  const drawStreets = streets(scene, height, schedule);
  const drawMarks = prepare(project, height);
  const bars = schools.map((s) => {
    const pos = project(s.lon, s.lat);
    const bar = new T.Mesh(
      new T.BoxGeometry(1.8, 1, 1.8),
      new T.MeshLambertMaterial({ transparent: true }),
    );
    const dot = new T.Mesh(
      new T.SphereGeometry(1, 12, 8),
      new T.MeshBasicMaterial(),
    );
    const light = new T.Sprite(
      new T.SpriteMaterial({
        map: glow,
        blending: T.NormalBlending,
        depthWrite: false,
      }),
    );
    bar.rotation.y = 0.55;
    bar.renderOrder = 2;
    light.renderOrder = 4;
    dot.renderOrder = 3;
    dot.material.transparent = true;
    scene.add(bar, dot, light);
    return { bar, dot, light, pos, x: 0, y: 0 };
  });
  let W = 0,
    H = 0,
    pending = 0;
  const views = [
    [127.949, 26.47, 1080],
    [126.755, 26.34, 370],
    [125.295, 24.797, 605],
    [124.19, 24.423, 560],
    [127.706, 26.212, 202],
    [127.768, 26.286, 125],
  ];
  function preset(i: number) {
    const [lon, lat, size] = views[region],
      portrait = W / H < 1;
    const center = i < 0 ? project(lon, lat) : bars[i].pos.clone();
    const yaw = flatView
      ? 0
      : region === 0 && i < 0
        ? portrait
          ? -0.52
          : 0.3
        : -0.3;
    const extent =
      i >= 0
        ? Math.max(86, (96 * H) / W)
        : region === 0
          ? portrait
            ? flatView
              ? Math.max(2150, (1240 * H) / W)
              : Math.max(2090, (800 * H) / W)
            : flatView
              ? Math.max(1670, (1620 * H) / W)
              : Math.max(size, (1860 * H) / W)
          : region >= 4
            ? Math.max(size, ((region === 5 ? 91 : 146) * H) / W)
            : Math.max(size, (size * 1.25 * H) / W);
    return {
      x: center.x,
      z: center.z,
      yaw,
      pitch: flatView
        ? Math.PI / 2
        : region === 0 && i < 0
          ? portrait
            ? 0.89
            : 0.68
          : 0.6,
      extent,
    };
  }
  W = innerWidth;
  H = innerHeight;
  let state = preset(-1),
    motion: ReturnType<typeof preset> | null = null,
    last = 0;
  function schedule() {
    if (!pending) pending = requestAnimationFrame(render);
  }
  function animate(to: typeof state) {
    motion = to;
    last = performance.now();
    schedule();
  }
  fly = (i) => animate(preset(i));
  function resize() {
    if (document.body.classList.contains("welcome")) return;
    W = el("world").clientWidth;
    H = el("world").clientHeight;
    renderer.setPixelRatio(
      Math.min(devicePixelRatio, 2, Math.sqrt(3400000 / (W * H))),
    );
    renderer.setSize(W, H);
    state = preset(selected);
    motion = null;
    schedule();
  }
  window.addEventListener("resize", resize);
  resize();
  const places: [string, number, number][] = [
    ["那覇市", 127.68, 26.212],
    ["名護市", 127.978, 26.592],
    ["沖縄市", 127.805, 26.335],
    ["うるま市", 127.86, 26.38],
    ["糸満市", 127.674, 26.125],
    ["国頭村", 128.226, 26.75],
    ["東村", 128.16, 26.636],
    ["恩納村", 127.876, 26.497],
    ["本部町", 127.9, 26.66],
    ["宜野湾市", 127.757, 26.274],
    ["浦添市", 127.722, 26.246],
    ["南城市", 127.79, 26.146],
    ["金武町", 127.927, 26.456],
    ["読谷村", 127.74, 26.402],
    ["南風原町", 127.728, 26.192],
    ["豊見城市", 127.67, 26.17],
    ["首里", 127.717, 26.218],
    ["那覇空港", 127.646, 26.205],
    ["久米島町", 126.77, 26.355],
    ["宮古島市", 125.32, 24.775],
    ["石垣市", 124.205, 24.388],
    ["伊良部島", 125.18, 24.825],
    ["竹富島", 124.087, 24.326],
    ["伊江島", 127.8, 26.72],
    ["古宇利島", 128.015, 26.705],
    ["伊平屋島", 127.97, 27.04],
    ["伊是名島", 127.936, 26.93],
    ["西表島", 123.82, 24.33],
  ];
  const priority = [
    "開邦",
    "名護",
    "球陽",
    "辺土名",
    "向陽",
    "北山",
    "読谷",
    "那覇国際",
    "宜野座",
    "具志川",
    "本部",
    "糸満",
    "前原",
    "普天間",
    "与勝",
    "コザ",
    "那覇",
  ];
  const order = bars
    .map((_, i) => i)
    .sort(
      (a, b) =>
        (priority.indexOf(schools[a].name) + 1 || 100) -
        (priority.indexOf(schools[b].name) + 1 || 100),
    );
  const tags = bars.map((_, i) => {
    const b = document.createElement("button");
    b.className = "tag";
    b.onclick = () => detail(i);
    b.hidden = true;
    el("labels").append(b);
    return b;
  });
  function update() {
    bars.forEach(({ bar, light }, i) => {
      const v = value(i),
        col = color(v);
      bar.material.color.set(col);
      light.material.color.set(col);
      tags[i].innerHTML =
        schools[i].name +
        '高校<b style="background:' +
        new T.Color(col).multiplyScalar(0.52).getStyle() +
        '">' +
        format(v) +
        "</b>";
    });
    schedule();
  }
  redraw = update;
  update();
  function render(now: number) {
    pending = 0;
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
    const off = mobile() ? 0 : 90;
    const centerY = mobile() && H > W ? (selected >= 0 ? 0.42 : 0.55) : 0.5;
    const distance =
      (extent * (1.86 + 1.54 * T.MathUtils.smoothstep(px, 0.42, 1.2))) /
      Math.max(cp, 0.001);
    if (cp < 0.01) {
      cam = ortho;
      cam.left = (-W / 2 - off) * px;
      cam.right = (W / 2 - off) * px;
      cam.top =
        extent * (mobile() && H > W ? (selected >= 0 ? 0.42 : 0.55) : 0.5);
      cam.bottom = cam.top - extent;
    } else {
      cam = perspective;
      cam.fov = (2 * Math.atan(extent / (2 * distance)) * 180) / Math.PI;
      cam.aspect = W / H;
      cam.near = distance * 0.08;
      cam.far = distance * 6 + 200;
    }
    const range = cam === ortho ? 9000 : distance;
    cam.position.set(
      x + range * s * cp,
      range * Math.sin(pitch),
      z + range * c * cp,
    );

    cam.lookAt(x, 0, z);
    cam.updateProjectionMatrix();
    if (cam === perspective) {
      cam.projectionMatrix.elements[8] = (-2 * off) / W;
      cam.projectionMatrix.elements[9] = 2 * centerY - 1;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
    cam.updateMatrixWorld();
    drawStreets(cam, px, flatView, !!motion, canvas);
    const meters =
      (40075017 / 524288 / Math.cosh((1 - (868 + z / 256) / 1024) * Math.PI)) *
      px;
    const len =
      [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000]
        .filter((m) => m / meters < 96)
        .pop() || 10;
    scale.style.width = len / meters + "px";
    scale.textContent = len >= 1000 ? len / 1000 + " km" : len + " m";
    el("north").style.transform = "rotate(" + yaw + "rad)";
    if (canvas.parentElement!.hasAttribute("data-detail") !== px < 0.79)
      canvas.parentElement!.toggleAttribute("data-detail", px < 0.79);
    terrain.forEach((m, i) => {
      m.material.alphaTest = px < 0.79 ? 0.975 : 0.02;
      m.visible =
        Math.abs(m.position.x - x) < tiles[i][2] * 0.6 + W * px &&
        Math.abs(m.position.z - z) < tiles[i][3] * 0.6 + extent * 2;
    });
    const towardsCamera = cam.position
      .clone()
      .sub(new T.Vector3(x, 0, z))
      .normalize();
    const points: { i: number; x: number; y: number }[] = [];
    bars.forEach((o, i) => {
      const { pos, bar, dot, light } = o;
      const size =
          (mobile() ? 3.1 : 4.4) *
          (flatView ? 1 : 1.48 - 0.42 * T.MathUtils.smoothstep(px, 0.42, 1.2)),
        h = (35 + fraction(value(i)) * 99) * (mobile() ? 0.68 : 1) * px;
      const y = height(pos.x, pos.z) + h + Math.min(2, px * 8);
      bar.visible = !flatView;
      bar.position.set(pos.x, y / 2, pos.z);
      bar.scale.set(size * px, y, size * px);
      dot.position.set(pos.x, y, pos.z);
      dot.scale.setScalar(size * px * (flatView ? 2.5 : 1.7));
      light.position
        .copy(dot.position)
        .addScaledVector(towardsCamera, size * px * 2.6);
      light.scale.setScalar(size * px * (flatView ? 5 : 3));
      const p = dot.position.clone().project(cam);
      if (Math.abs(p.z) > 1) {
        o.x = -1e6;
        o.y = -1e6;
        return;
      }
      o.x = ((p.x + 1) * W) / 2;
      o.y = ((1 - p.y) * H) / 2;
      if (o.x > 0 && o.x < W && o.y > 0 && o.y < H)
        points.push({ i, x: o.x, y: o.y });
    });
    renderer.render(scene, cam);
    const panel = document.querySelector("aside")!.getBoundingClientRect();
    const small = mobile(),
      rects: number[][] = [];
    let lines = "";
    tags.forEach((t) => (t.hidden = true));
    for (const i of [...new Set([selected, ...order])]) {
      const p = points.find((p) => p.i === i);
      if (!p) continue;
      if (rects.length >= (small ? 6 : 11) && points.length > 12) break;
      const w =
          (schools[i].name.length + 2) * (small ? 11 : 13) +
          format(value(i)).length * 9 +
          (small ? 34 : 45),
        h = small ? 28 : 32;
      const sign = p.x > W * 0.57 ? 1 : -1;
      for (const [dx, dy] of [
        [sign, -34],
        [-sign, -38],
        [sign, 32],
        [-sign, 36],
        [sign, -76],
        [-sign, -86],
        [sign, 74],
        [-sign, 80],
      ]) {
        const X = Math.round(p.x + (dx > 0 ? 24 : -24 - w)),
          Y = Math.round(p.y + dy - h / 2);
        if (
          X < 8 ||
          Y < (small ? (H < 500 ? 66 : 188) : 94) ||
          X + w > W - 8 ||
          Y + h > H - 103 ||
          (!small &&
            X < panel.right + 10 &&
            Y < panel.bottom + 10 &&
            Y + h > panel.top - 10) ||
          (X + w > W - 80 && Y > H - 370)
        )
          continue;
        if (
          rects.some(
            ([l, t, r, b]) =>
              X < r + 10 && X + w > l - 10 && Y < b + 10 && Y + h > t - 10,
          ) ||
          points.some(
            (q) =>
              q.x > X - 6 && q.x < X + w + 6 && q.y > Y - 6 && q.y < Y + h + 6,
          )
        )
          continue;
        rects.push([X, Y, X + w, Y + h]);
        const tag = tags[i];
        tag.hidden = false;
        tag.style.left = X + "px";
        tag.style.top = Y + "px";
        tag.style.width = w + "px";
        lines +=
          '<path stroke="#265376b3" fill="none" d="M' +
          p.x +
          " " +
          p.y +
          " L" +
          (X + (dx > 0 ? 0 : w)) +
          " " +
          (Y + h / 2) +
          '"/>';
        break;
      }
    }
    if (H > 500)
      rects.push([
        0,
        H - (small ? 128 : 90),
        W * 0.03 + len / meters + 4,
        H - (small ? 103 : 66),
      ]);
    lines += drawMarks(cam, px, W, H, small, rects, points, flatView);
    for (const [name, lon, lat] of places) {
      const screen = project(lon, lat).project(cam);
      if (Math.abs(screen.z) > 1 || name === "那覇空港") continue;
      const cx = ((screen.x + 1) * W) / 2,
        cy = ((1 - screen.y) * H) / 2;
      const half = name.length * (small ? 6 : 8);
      if (
        cx < half + 10 ||
        cx > W - half - 10 ||
        cy < (small ? 188 : 110) ||
        cy > H - 110 ||
        (!small &&
          cx < panel.right + 45 &&
          cy > panel.top - 20 &&
          cy < panel.bottom + 20) ||
        (cx > W - 85 && cy > H - 370)
      )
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
            cy < q.y + (flatView ? 13 : 54),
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
  function zoom(f: number) {
    animate({
      ...state,
      extent: T.MathUtils.clamp(state.extent * f, 40, 3600),
    });
  }
  el("plus").onclick = () => zoom(0.65);
  el("minus").onclick = () => zoom(1.5);
  el("reset").onclick = () => {
    selected = -1;
    fly(-1);
  };
  el("mode").onclick = () => {
    flatView = !flatView;
    el("mode").textContent = flatView ? "3D" : "2D";
    el("mode").setAttribute("aria-pressed", String(flatView));
    el("mode").setAttribute(
      "aria-label",
      flatView ? "立体で見る" : "真上から見る",
    );
    const to = preset(selected);
    if (
      state.extent < 600 ||
      selected >= 0 ||
      region > 0 ||
      Math.hypot(to.x - state.x, to.z - state.z) > 1
    ) {
      to.x = state.x;
      to.z = state.z;
      to.extent = state.extent;
    }
    animate(to);
  };
  el("north").onclick = () => animate({ ...state, yaw: 0 });
  canvas.onwheel = (e) => {
    e.preventDefault();
    motion = null;
    state.extent = T.MathUtils.clamp(
      state.extent * Math.exp(e.deltaY * 0.0013),
      40,
      3600,
    );
    schedule();
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  const pointers = new Map<number, PointerEvent>();
  let moved = 0;
  canvas.onpointerdown = (e) => {
    if (flatView) {
      state.pitch = Math.PI / 2;
      state.yaw = 0;
    }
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
    if (flatView || other || e.buttons === 2 || e.shiftKey) {
      if (other) {
        const dist = (p: PointerEvent) =>
          Math.max(
            1,
            Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY),
          );
        state.extent = T.MathUtils.clamp(
          (state.extent * dist(old)) / dist(e),
          40,
          3600,
        );
      }
      const f = state.extent / H / (other ? 2 : 1),
        u = dy / Math.sin(state.pitch),
        c = Math.cos(state.yaw),
        s = Math.sin(state.yaw);
      state.x -= f * (dx * c + u * s);
      state.z -= f * (u * c - dx * s);
    } else {
      state.yaw -= dx * 0.006;
      state.pitch = T.MathUtils.clamp(state.pitch + dy * 0.005, 0.28, 1.48);
    }
    pointers.set(e.pointerId, e);
    schedule();
  };
  canvas.onpointercancel = (e) => pointers.delete(e.pointerId);
  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId);
    if (moved > 6 || e.button !== 0) return;
    const d = (o: (typeof bars)[number]) =>
      Math.hypot(o.x - e.clientX, o.y - e.clientY);
    const closest = bars.slice().sort((a, b) => d(a) - d(b))[0];
    if (d(closest) < 17) detail(bars.indexOf(closest));
    else {
      const ray = new T.Raycaster();
      ray.setFromCamera(
        new T.Vector2((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2),
        cam,
      );
      const hit = ray.intersectObjects(bars.map((o) => o.bar))[0];
      if (hit) detail(bars.findIndex((o) => o.bar === hit.object));
    }
  };
  el("loading").hidden = true;
}
if (location.hash === "#map") enterMap(0);
