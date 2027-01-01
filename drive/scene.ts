import { gain, night, wet } from "./light.ts";
import { daylightMeter } from "./sky-meter.ts";
import { skipLampShadow, streetKey } from "./emitters";
import "./stage.css";
import { cabinView, cabinReady } from "./cabin.ts";
import { streetHorizon } from "./middle-distance.ts";
import { landscape } from "./distant-terrain.ts";
import { frameBudget, frameQueue } from "./frame-budget.ts";
import { shadowBudget, shadowResolution } from "./shadow-budget.ts";
import * as T from "three";
import { readSky } from "./environment.ts";
import { instanceView } from "./instance-view.ts";
import { prepareArrival, streets } from "./streets.ts";
import { tour } from "./tour.ts";
import { switchGoal } from "./ride-access.ts";
import { makeIsland, project, type Elevation } from "../terrain.ts";
import { loadDistricts } from "../locality.ts";
import { nextParkingMode, validateRide, type Ride, type Signal } from "./state.ts";

const parent = window.parent;
const inform = (event: Signal) =>
  parent.postMessage({ player: event }, location.origin);

// Each visit has its own lifetime. Destroying the frame releases street
// texture caches, Web Workers and input handlers without reloading the map.
async function run(ride: Ride) {
  const root = document.getElementById("world")!;
  // r180 requests an RGBA canvas even for {alpha:false} (which sets the
  // clear colour's alpha). Leaves use alpha-to-coverage to soften the edges:
  // a partially covered pixel must not reveal the page behind the sky.
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: true });
  if (!gl) throw new Error("WebGL 2 を利用できません");
  const renderer = new T.WebGLRenderer({ canvas, context: gl });
  // Software-only WebGL and phones have much less headroom than a desktop GPU.
  // Limit the framebuffer *before* the first draw as well as during playback.
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const software =
    info &&
    /swiftshader|llvmpipe|software raster/i.test(
      String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)),
    );
  const queue = frameQueue("fenceSync" in gl ? gl : undefined, !!software);
  const compact = matchMedia("(pointer:coarse)").matches;
  const budget = frameBudget(Boolean(software), compact);
  const shadows = shadowBudget(compact || matchMedia("(max-width:850px)").matches);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.NeutralToneMapping;
  const meter = daylightMeter();
  root.append(canvas);
  let pending = 0,
    ended = false,
    painted = false,
    announced = false,
    sharedInset = false,
    playing = false,
    awaitingStart = false;
  function stop(signal: Signal) {
    if (ended) return;
    ended = true;
    queue.release();
    cancelAnimationFrame(pending);
    inform(signal);
  }
  canvas.addEventListener("webglcontextlost", () => stop("error"));
  window.addEventListener(
    "pagehide",
    () => {
      ended = true;
      queue.release();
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
  scene.onBeforeRender = (_, root, cam) =>
    clip.start(root, cam, streetKey(scene) ?? sun, canvas.height);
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
  const island = makeIsland(ride.area, scene, samples);
  // The pilot has a separate, fixed city. Ordinary trips can request
  // their departure map behind the island images and before extra art.
  const first = ride.route.path[0];
  const arrival = ride.pilot
    ? undefined
    : prepareArrival(project(first.lon, first.lat), schedule);
  const terrain = await island;
  if (ended) return;
  inform("terrain");
  const backdrop: HTMLImageElement[] = [];
  backdrop[ride.area] = terrain.material.map!.image as HTMLImageElement;
  const distant = ride.pilot
    ? undefined
    : landscape(scene, ride.area, height, sun, schedule);
  const fringe = distant ? streetHorizon(scene, height, schedule) : undefined;
  const drawStreets = streets(scene, height, schedule, !!distant, arrival);
  const route = ride.route;
  const next = nextParkingMode(ride);
  const player = tour(
    scene,
    project,
    height,
    schedule,
    backdrop,
    (byCar) => switchGoal(ride, byCar),
    ride.walkPace,
    // Only a paused seek with outstanding data can spend this window.
    // CPU rasterisers take longer to stream geometry than to process
    // input. One complete frame commonly costs more than this entire
    // allowance. Play, look around and GPU-backed devices stay responsive.
    software ? 2800 : 96,
    ride.carKph,
    next ? { next, open: () => stop("parked") } : undefined,
  );
  let w = 0,
    h = 0;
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
      // A slow compositor can leave multiple complete city scenes queued.
      // Do not block the main thread or wait on a readback. Keep only the
      // newest position and let the browser handle input in between.
      if (!queue.available(performance.now())) {
        schedule();
        return;
      }
      const ratio = budget.ratio(now, W, H, devicePixelRatio, moving);
      // Update the light-space grid before the camera snaps it to texels.
      const texels=shadows(now,painted,moving,budget.level);
      if (sun.castShadow) shadowResolution(sun,texels);
      const eye = player.frame(now, W, H, canvas);
      // The island overview and the real route are already on the 2D
      // inset. Give the parent this first look while street work continues.
      if (!sharedInset) {
        sharedInset = true;
        inform("inset");
      }
      if (moving && (software || budget.level > 0)) skipLampShadow(scene);
      distant?.(eye, canvas);
      if (!player.city) drawStreets(eye, 0.01, false, false, canvas, true);
      fringe?.(eye, canvas, drawStreets.skyline, sun);
      if (!player.readyForPaint(canvas, !!pending)) return;
      // Resizing clears WebGL even before render. Keep the old buffer
      // intact until we are actually ready to replace it.
      if (w !== W || h !== H || ratio !== renderer.getPixelRatio()) {
        // Update size and ratio in one allocation, particularly on rotation.
        renderer.setDrawingBufferSize(W, H, ratio);
        w = W;
        h = H;
      }
      // Publish the actual departure map and let the parent paint the
      // last loading step before the first WebGL material compilation.
      // Keep the frame stationary, inert and covered until it is ready.
      if (!announced) {
        announced = true;
        inform("rendering");
        schedule();
        return;
      }
      terrain.visible = !player.city && !Number(canvas.dataset.tiles);
      try {
        cabinView.drivers = cabinView.parked = 0;
        renderer.toneMappingExposure = meter(
          gain.value, now, moving && !wet.value && night.value < 1,
        );
        if (!moving) canvas.dataset.iris = renderer.toneMappingExposure.toFixed(3);
        renderer.render(scene, eye);
        const cabins = cabinReady.value
          ? `${cabinView.drivers}/${cabinView.parked}`
          : "off";
        if (canvas.dataset.cabins !== cabins) canvas.dataset.cabins = cabins;
      } finally {
        clip.restore();
      }
      queue.submitted(performance.now(), moving && painted && budget.level >= 1);
      const lampWidth = String(streetKey(scene)?.shadow.map?.width ?? 0);
      if (canvas.dataset.spotShadow !== lampWidth) canvas.dataset.spotShadow = lampWidth;
      const shadowWidth=String(sun.castShadow ? sun.shadow.map?.width || 0 : 0);
      if(canvas.dataset.shadowWidth!==shadowWidth)canvas.dataset.shadowWidth=shadowWidth;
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
  document.addEventListener("visibilitychange", () => {
    budget.reset();
    schedule();
  });
  districts.then(schedule);
  const city = ride.pilot
    ? await (await import("./kokusai.ts")).districtScene(false, schedule)
    : undefined;
  if (ended) {
    city?.dispose();
    return;
  }
  player.start(route, ride.name, ride.mode === "car", city);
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
