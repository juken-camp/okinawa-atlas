import "./stage.css";
import * as T from "three";
import { readSky } from "./environment.ts";
import { instanceView } from "./instance-view.ts";
import { streets } from "./streets.ts";
import { tour } from "./tour.ts";
import { makeIsland, project, type Elevation } from "../terrain.ts";
import { loadDistricts } from "../locality.ts";
import { validateRide, type Ride, type Signal } from "./state.ts";

const parent = window.parent;
const inform = (event: Signal) =>
  parent.postMessage({ player: event }, location.origin);

// Each visit has its own lifetime. Destroying the frame releases street
// texture caches, Web Workers and input handlers without reloading the map.
async function run(ride: Ride) {
  const root = document.getElementById("world")!;
  const renderer = new T.WebGLRenderer({ alpha: false, antialias: true });
  // Software-only WebGL and phones have much less headroom than a desktop GPU.
  // Limit the framebuffer *before* the first draw as well as during playback.
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const software =
    info &&
    /swiftshader|llvmpipe|software raster/i.test(
      String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)),
    );
  const compact = matchMedia("(pointer:coarse)").matches;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 1.08;
  const canvas = renderer.domElement;
  root.append(canvas);
  let pending = 0,
    ended = false,
    painted = false,
    playing = false,
    awaitingStart = false;
  function stop(signal: Signal) {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(pending);
    inform(signal);
  }
  canvas.addEventListener("webglcontextlost", () => stop("error"));
  window.addEventListener(
    "pagehide",
    () => {
      ended = true;
      cancelAnimationFrame(pending);
      renderer.dispose();
      renderer.forceContextLoss();
    },
    { once: true },
  );
  const scene = new T.Scene();
  const sun = new T.DirectionalLight(0xffffff, 1.3);
  sun.position.set(-5, 7, -4);
  scene.add(new T.AmbientLight(0xffffff, 2.15), sun);
  const clip = instanceView();
  scene.onBeforeRender = (_, root, cam) => clip.start(root, cam, sun);
  const samples: Elevation[] = [];
  function height(x: number, z: number) {
    for (const at of samples) {
      const elevation = at(x, z);
      if (elevation !== undefined) return elevation;
    }
    return 0;
  }
  // Wait for the matching island, never the full prefecture.
  void readSky().catch(() => {});
  const districts = loadDistricts().catch(() => {});
  const terrain = await makeIsland(ride.area, scene, samples);
  if (ended) return;
  inform("terrain");
  const backdrop: HTMLImageElement[] = [];
  backdrop[ride.area] = terrain.material.map!.image as HTMLImageElement;
  const drawStreets = streets(scene, height, schedule);
  const route = ride.route;
  const goal = () => ({
    area: ride.area,
    to: { ...ride.to, campus: !!ride.to.campus },
    noSteps: ride.noSteps,
  });
  const player = tour(
    scene,
    project,
    height,
    schedule,
    backdrop,
    goal,
    ride.walkPace,
  );
  let w = 0,
    h = 0,
    previous = 0,
    slow = 0,
    scale = 1;
  function schedule() {
    if (playing && !ended && !pending && !awaitingStart)
      pending = requestAnimationFrame(render);
  }
  function render(now: number) {
    pending = 0;
    if (!player.active) {
      stop("ended");
      return;
    }
    if (document.hidden) return;
    try {
      const W = root.clientWidth,
        H = root.clientHeight;
      if (!W || !H) return;
      const moving = player.moving;
      if (moving && previous) {
        const dt = now - previous;
        slow = dt > 65 ? slow + 1 : 0;
        if (slow >= 4) {
          scale = Math.max(0.62, scale * 0.8);
          slow = 0;
        }
      }
      previous = moving ? now : 0;
      const budget = software
        ? moving
          ? 212000
          : 550000
        : compact
          ? moving
            ? 810000
            : 1320000
          : moving
            ? 1250000
            : 2450000;
      const ratio =
        Math.min(devicePixelRatio, 2, Math.sqrt(budget / (W * H))) *
        (moving ? scale : 1);
      if (w !== W || h !== H || ratio !== renderer.getPixelRatio()) {
        // Update size and ratio in one allocation, particularly on rotation.
        renderer.setDrawingBufferSize(W, H, ratio);
        w = W;
        h = H;
      }
      const eye = player.frame(now, W, H, canvas);
      if (!player.city) drawStreets(eye, 0.01, false, false, canvas, true);
      if (!player.readyForPaint(canvas)) return;
      if (!painted) inform("rendering");
      terrain.visible = !player.city && !Number(canvas.dataset.tiles);
      try {
        renderer.render(scene, eye);
      } finally {
        clip.restore();
      }
      canvas.dataset.environment =
        scene.environment?.mapping === T.CubeUVReflectionMapping
          ? "cubeuv"
          : "ambient";
      if (player.city) player.city.report(canvas);
      else drawStreets.report(canvas);
      if (!painted) {
        // Do not enqueue several expensive frames behind a slow first paint.
        // The first frame is stationary until the cover has really gone.
        painted = true;
        awaitingStart = true;
        if (pending) cancelAnimationFrame(pending);
        pending = 0;
        player.painted();
        const begin = (e: MessageEvent) => {
          if (
            e.source !== parent ||
            e.origin !== location.origin ||
            e.data?.action !== "play"
          )
            return;
          window.removeEventListener("message", begin);
          awaitingStart = false;
          schedule();
        };
        window.addEventListener("message", begin);
        requestAnimationFrame(() => {
          if (!ended) inform("painted");
        });
      } else player.painted();
    } catch (error) {
      console.error(error);
      stop("error");
    }
  }
  new ResizeObserver(schedule).observe(root);
  document.addEventListener("visibilitychange", schedule);
  districts.then(schedule);
  const city = ride.pilot
    ? await (await import("./kokusai.ts")).districtScene()
    : undefined;
  if (ended) {
    city?.dispose();
    return;
  }
  player.start(route, ride.name, ride.bus, ride.mode === "car", city);
  playing = true;
  schedule();
}

if (parent !== window && window.frameElement?.id === "rideFrame") {
  const start = (e: MessageEvent) => {
    if (e.source !== parent || e.origin !== location.origin || !e.data?.ride)
      return;
    window.removeEventListener("message", start);
    if (!validateRide(e.data.ride)) {
      inform("error");
      return;
    }
    run(e.data.ride).catch((error) => {
      console.error(error);
      inform("error");
    });
  };
  window.addEventListener("message", start);
  inform("ready");
}
