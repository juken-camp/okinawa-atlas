import * as T from "three";
import index from "./map-index.json";
import {streetDetail,type Vectors as Features} from "./street-detail.ts"
type Height = (x: number, z: number) => number;
const areas: Record<string, string> = {
  wood: "#aedfa7",
  grass: "#c5eaae",
  farmland: "#e4efc1",
  residential: "#f5f2eb",
  military: "#e0e9d1",
  industrial: "#eae9ef",
  commercial: "#ffebcd",
  retail: "#ffe2cd",
  school: "#ffe8bc",
  university: "#fde6bc",
  pitch: "#aaddb2",
  hospital: "#f9dcdf",
  sand: "#fff0c6",
  water: "#99e3f6",
};
const roads: [string, string, number, string?][] = [
  ["river", "#83d5ee", 2],
  ["runway", "#acbbc2", 6],
  ["lane", "#ffffff", 1.1],
  ["local", "#ffffff", 2.1, "#dedbd3"],
  ["minor", "#ffffff", 2.3, "#dedbd3"],
  ["tertiary", "#ffffff", 3.4, "#dbd4c2"],
  ["secondary", "#fff3b8", 4, "#e3c281"],
  ["primary", "#ffcb74", 5, "#e6ad58"],
  ["trunk", "#ffbb70", 5.4, "#ea9952"],
  ["motorway", "#ff976f", 5.8, "#ed8265"],
  ["rail", "#7f879f", 2.4],
  ["mono", "#736d9c", 2.8],
];

function paint({ data, build }: Features, size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fffcf3";
  c.fillRect(0, 0, size, size);
  const scale = size / 4096;
  function trace(lines: number[][], factor = 1, offset = 0) {
    c.beginPath();
    for (const line of lines) {
      c.moveTo(line[offset] * factor, line[offset + 1] * factor);
      for (let i = offset + 2; i < line.length; i += 2)
        c.lineTo(line[i] * factor, line[i + 1] * factor);
    }
  }
  c.scale(scale, scale);
  for (const [k, col] of Object.entries(areas)) {
    if (!data[k]) continue;
    c.fillStyle = col;
    trace(data[k]);
    c.fill();
  }
  if (size >= 768) {
    trace(build, 0.25, 1);
    c.fillStyle = "#dce2e3";
    c.fill();
  }
  c.lineJoin = c.lineCap = "round";
  for (const [k, col, width, edge] of roads) {
    if (
      !data[k] ||
      (k === "lane" && size < 1024) ||
      (k === "local" && size < 768)
    )
      continue;
    const w = (width * 1.55) / scale ** 0.68;
    trace(data[k], ["local", "lane", "mono"].includes(k) ? 0.25 : 1);
    if (edge) {
      c.lineWidth = w + 1.8 / scale;
      c.strokeStyle = edge;
      c.stroke();
    }
    c.lineWidth = w;
    c.strokeStyle = col;
    c.stroke();
    if (k === "mono" || k === "rail") {
      c.setLineDash([5 / scale, 4 / scale]);
      c.strokeStyle = "white";
      c.lineWidth = w * 0.52;
      c.stroke();
      c.setLineDash([]);
    }
  }
  return canvas;
}
function raster(features: Features, size: number) {
  const tex = new T.CanvasTexture(paint(features, size));
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Local Mercator scale, with each building anchored to its actual footprint.
// Height attributes include estimates. Avoid the old 4× exaggeration.
function city(build: number[][], left: number, top: number, height: Height) {
  const vertices: number[] = [],
    colors: number[] = [],
    index: number[] = [];
  const light = new T.Color("#fffcf3"),
    wall = new T.Color("#bed0da"),
    shade = new T.Color("#91adbe");
  const metre =
    (Math.cosh((1 - (868 + top / 256) / 1024) * Math.PI) * 524288) / 40075017;
  for (const row of build) {
    const contour: T.Vector2[] = [];
    for (let i = 1; i < row.length; i += 2)
      contour.push(new T.Vector2(row[i] / 128, row[i + 1] / 128));
    if (contour.length < 3) continue;
    const triangles = T.ShapeUtils.triangulateShape(contour, []);
    const floors = contour.map((p) => height(left + p.x, top + p.y));
    const high =
      floors.reduce((v, a) => v + a, 0) / floors.length +
      Math.max(2, Math.min(145, row[0])) * metre;
    const count = contour.length,
      base = vertices.length / 3;
    for (const [i, p] of contour.entries()) {
      vertices.push(
        p.x,
        high,
        p.y,
        p.x,
        high,
        p.y,
        p.x,
        Math.min(floors[i] - 0.005, high - 0.01),
        p.y,
      );
      colors.push(
        light.r,
        light.g,
        light.b,
        wall.r,
        wall.g,
        wall.b,
        shade.r,
        shade.g,
        shade.b,
      );
      const u = base + 3 * i + 1,
        v = base + 3 * ((i + 1) % count) + 1;
      index.push(u, v, u + 1, u + 1, v, v + 1);
    }
    for (const tri of triangles)
      index.push(base + tri[2] * 3, base + tri[1] * 3, base + tri[0] * 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return new T.Mesh(
    g,
    new T.MeshLambertMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      flatShading: true,
    }),
  );
}
function block(
  features: Features,
  left: number,
  top: number,
  size: number,
  height: Height,
) {
  const g = new T.PlaneGeometry(128, 128, 64, 64)
    .rotateX(-Math.PI / 2)
    .translate(64, 0, 64);
  const v = g.attributes.position;
  for (let i = 0; i < v.count; i++)
    v.setY(i, height(left + v.getX(i), top + v.getZ(i)));
  g.computeVertexNormals();

  const material = new T.MeshLambertMaterial({
    map: raster(features, size),
    transparent: true,
  });
  const surface = new T.Mesh(g, material);
  surface.position.set(left, 0, top);
  surface.renderOrder = -3;
  const buildings =
    features.build.length && size >= 1024
      ? city(features.build, left, top, height)
      : null;
  if (buildings) surface.add(buildings);
  return {
    surface,
    features,
    size,
    buildings,
    dispose() {
      surface.removeFromParent();
      surface.geometry.dispose();
      material.map?.dispose();
      material.dispose();
      buildings?.geometry.dispose();
      buildings?.material.dispose();
    },
  };
}
const source = new Map<string, Features>();
const waiting = new Map<string, Promise<void>>();
const failed = new Set<string>();
async function load(key: string) {
  try {
    const res = await fetch("./map/" + key + ".bin");
    if (!res.ok || !res.body) throw Error("map " + key);
    const stream = res.body.pipeThrough(new DecompressionStream("gzip"));
    source.set(key, await new Response(stream).json());
    if (source.size > 36) source.delete(source.keys().next().value!);
  } catch {
    failed.add(key);
  } finally {
    waiting.delete(key);
  }
}

export async function mapFeatures(key: string) {
  if (!source.has(key) && !failed.has(key)) {
    if (!waiting.has(key)) waiting.set(key, load(key));
    await waiting.get(key);
  }
  return source.get(key);
}

export function streets(scene: T.Scene, height: Height, redraw: () => void) {
  const loaded = new Map<string, ReturnType<typeof block>>();
  const detail=streetDetail({areas,roads},scene,redraw,(rows,x,z)=>city(rows,x,z,height))
  const cells = index.map((key) => {
    const [a, b] = key.split("-").map(Number);
    return { key, left: (a - 3504) * 128, top: (b - 1736) * 128 };
  });
  let refresh = false;
  function invalidate() {
    refresh = true;
    redraw();
  }
  let timer = 0,
    task = 0;
  const draw = (
    cam: T.Camera,
    px: number,
    flat: boolean,
    moving: boolean,
    canvas: HTMLCanvasElement,
    imagery = false,
    elevation = 0,
  ) => {
    if (refresh) {
      detail.clear();
      for (const b of loaded.values()) b.dispose();
      loaded.clear();
      refresh = false;
    }
    for (const b of loaded.values()) {
      b.surface.material.depthWrite = !imagery;
      if (b.buildings) b.buildings.visible = !flat;
    }
    const frustum = new T.Frustum().setFromProjectionMatrix(
      new T.Matrix4().multiplyMatrices(
        cam.projectionMatrix,
        cam.matrixWorldInverse,
      ),
    );
    const near = cells.filter(
      ({ left, top }) =>
        px < 0.79 &&
        frustum.intersectsBox(
          new T.Box3(
            new T.Vector3(left, 0, top),
            new T.Vector3(left + 128, 12, top + 128),
          ),
        ),
    );
    clearTimeout(timer);
    const ticket = ++task;
    const needed = new Set(near.map((t) => t.key));
    for (const [k, b] of loaded)
      if (!needed.has(k)) {
        b.dispose();
        loaded.delete(k);
      }
    const zoom =
      px < 0.119
        ? 2048
        : px < 0.21
          ? 1536
          : px < 0.36
            ? 1024
            : px < 0.55
              ? 768
              : 512;
    const cap =
      near.length > 24
        ? 512
        : near.length > 14
          ? 768
          : near.length > 8
            ? 1024
            : near.length > 4
              ? 1536
              : 2048;
    // At close range keep a light fallback while panning. The foreground
    // comes from a view-sized vector raster on the same terrain geometry.
    const size = Math.min(zoom,cap,px<.036?1280:2048);
    const mid = cam.getWorldDirection(new T.Vector3());
    mid.multiplyScalar(-cam.position.y / mid.y).add(cam.position);
    near.sort(
      (a, b) =>
        Math.hypot(a.left + 64 - mid.x, a.top + 64 - mid.z) -
        Math.hypot(b.left + 64 - mid.x, b.top + 64 - mid.z),
    );
    const updates = near.filter(
      (t) => loaded.get(t.key)?.size !== size && !failed.has(t.key),
    );
    canvas.dataset.mapErrors = String(failed.size);
    canvas.dataset.tiles = String(loaded.size);
    canvas.dataset.mapReady = String(!moving && !updates.length);
    canvas.dataset.buildings = String(
      !flat && Array.from(loaded.values()).some((b) => b.buildings),
    );
    const detailed=detail.draw(cam,px,elevation,Array.from(loaded.values()),canvas,moving||!!updates.length,imagery,flat)
    if(detailed)for(const b of loaded.values())if(b.buildings)b.buildings.visible=false
    if(canvas.dataset.streetState==="loading")canvas.dataset.mapReady="false"
    if (!updates.length || moving) return;
    timer = window.setTimeout(async () => {
      if (ticket !== task) return;
      for (let start = 0; start < updates.length; start += 5) {
        const batch = updates.slice(start, start + 5);
        await Promise.all(batch.map(({ key }) => mapFeatures(key)));
        if (task !== ticket) return;
        for (const { key, left, top } of batch) {
          const features = source.get(key);
          if (!features) continue;
          loaded.get(key)?.dispose();
          const b = block(features, left, top, size, height);
          if (b.buildings) b.buildings.visible = !flat;
          loaded.set(key, b);
          scene.add(b.surface);
          await new Promise((resolve) => window.setTimeout(resolve, 0));
          if (task !== ticket) return;
        }
      }
      redraw();
    }, 55);
  };
  return Object.assign(draw, { invalidate });
}
