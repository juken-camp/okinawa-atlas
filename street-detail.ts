import * as T from "three";
import { appendGsi, streetGsi } from "./street-gsi.ts";
import { streetCache, streetRecords, type StreetSet } from "./street-source.ts";
import {
  drawLots,
  drawStreetLines,
  streetBuildings,
} from "./street-symbols.ts";

// A vector tile covers roughly 9 km. At gate scale even a 3072 px texture
// has a texel every 2.8 m. Rasterise just the view in the ground plane, then
// sample that single atlas on the existing terrain, independent of tile edges.
export type Vectors = { data: Record<string, number[][]>; build: number[][] };
export type StreetSource = {
  features: Vectors;
  surface: T.Mesh<T.PlaneGeometry, T.MeshLambertMaterial>;
};
export type StreetStyle = {
  areas: Record<string, string>;
  roads: [string, string, number, string?][];
};
export type LocalView = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  density: number;
};
type Layer = {
  surface: StreetSource["surface"];
  layer: T.Mesh<T.PlaneGeometry, T.MeshLambertMaterial>;
};

export function streetWindow(
  cam: T.Camera,
  pixel: number,
  elevation: number,
  display: { width: number; height: number },
): LocalView | undefined {
  const ray = new T.Raycaster();
  const ground = new T.Plane(new T.Vector3(0, 1, 0), -elevation);
  const box = new T.Box3();
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      ray.setFromCamera(new T.Vector2(x, y), cam);
      const pos = ray.ray.intersectPlane(ground, new T.Vector3());
      if (!pos || !Number.isFinite(pos.x + pos.z)) return;
      box.expandByPoint(pos);
    }
  const dx = box.max.x - box.min.x,
    dz = box.max.z - box.min.z;
  if (!(dx > 0 && dz > 0 && pixel > 0)) return;
  // Space for view changes over hills and short pans. Reduce pixel density
  // in a wide/oblique view instead of allocating a full-resolution prefecture.
  const padding = Math.max(0.38, Math.min(dx, dz) * 0.16);
  const width = dx + 2 * padding,
    height = dz + 2 * padding;
  const budget = Math.min(
    2_600_000,
    Math.max(650_000, display.width * display.height * 2.1),
  );
  const density = Math.min(
    2 / pixel,
    Math.sqrt(budget / width / height),
    3000 / Math.max(width, height),
  );
  if (density < 12) return;
  return {
    left: box.min.x - padding,
    top: box.min.z - padding,
    right: box.max.x + padding,
    bottom: box.max.z + padding,
    density,
  };
}
export function containsView(cached: LocalView, next: LocalView) {
  const room = Math.min(next.right - next.left, next.bottom - next.top) * 0.07;
  return (
    cached.left <= next.left + room &&
    cached.right >= next.right - room &&
    cached.top <= next.top + room &&
    cached.bottom >= next.bottom - room &&
    cached.density >= next.density * 0.9 &&
    cached.density <= next.density * 1.3
  );
}

// Bounding boxes in source units, shared until the decoded tile is evicted.
const cache = new WeakMap<number[][], Float32Array>();
function bounds(lines: number[][], offset: number) {
  let packed = cache.get(lines);
  if (packed) return packed;
  packed = new Float32Array(lines.length * 4);
  for (let j = 0; j < lines.length; j++) {
    const a = lines[j];
    let loX = Infinity,
      loY = Infinity,
      hiX = -Infinity,
      hiY = -Infinity;
    for (let i = offset; i + 1 < a.length; i += 2) {
      loX = Math.min(loX, a[i]);
      loY = Math.min(loY, a[i + 1]);
      hiX = Math.max(hiX, a[i]);
      hiY = Math.max(hiY, a[i + 1]);
    }
    packed[j * 4] = loX;
    packed[j * 4 + 1] = loY;
    packed[j * 4 + 2] = hiX;
    packed[j * 4 + 3] = hiY;
  }
  cache.set(lines, packed);
  return packed;
}

// These are cartographic stroke weights, not surveyed road widths. At high
// zoom narrow the outlines to keep a footpath legible beside a major road.
const strokes: Record<string, number> = {
  lane: 1.15,
  local: 2.1,
  minor: 2.7,
  tertiary: 3.9,
  secondary: 4.8,
  primary: 5.5,
  trunk: 6.5,
  motorway: 7,
  rail: 2.1,
  mono: 2.3,
  river: 2.2,
  runway: 15,
};
export function streetCanvas(
  box: LocalView,
  cells: StreetSource[],
  style: StreetStyle,
  pixel: number,
  blocks?: StreetSet,
) {
  const canvas = document.createElement("canvas");
  const { left, top, right, bottom, density } = box;
  canvas.width = Math.ceil((right - left) * density) + 4;
  canvas.height = Math.ceil((bottom - top) * density) + 4;
  const c = canvas.getContext("2d");
  if (!c) return;
  c.fillStyle = "#fffcf3";
  c.fillRect(2, 2, canvas.width - 4, canvas.height - 4);
  // One unit in this canvas space represents 1/4096 of a z12 tile.
  const scale = density / 32;
  c.setTransform(scale, 0, 0, scale, 2, 2);
  const bleed = 16;
  function trace(kind: string, factor = 1, offset = 0) {
    c!.beginPath();
    for (const cell of cells) {
      const lines = offset ? cell.features.build : cell.features.data[kind];
      if (!lines?.length) continue;
      const dx = (cell.surface.position.x - left) * 32,
        dz = (cell.surface.position.z - top) * 32;
      const x0 = (-dx - bleed) / factor,
        x1 = ((right - left) * 32 - dx + bleed) / factor;
      const y0 = (-dz - bleed) / factor,
        y1 = ((bottom - top) * 32 - dz + bleed) / factor;
      const indices = bounds(lines, offset);
      for (let j = 0; j < lines.length; j++) {
        const p = j * 4;
        if (
          indices[p] > x1 ||
          indices[p + 1] > y1 ||
          indices[p + 2] < x0 ||
          indices[p + 3] < y0
        )
          continue;
        const line = lines[j];
        c!.moveTo(dx + line[offset] * factor, dz + line[offset + 1] * factor);
        for (let i = offset + 2; i + 1 < line.length; i += 2)
          c!.lineTo(dx + line[i] * factor, dz + line[i + 1] * factor);
      }
    }
  }
  for (const [key, fill] of Object.entries(style.areas)) {
    trace(key);
    c.fillStyle = fill;
    c.fill();
  }
  if (blocks) drawLots(c, box, blocks);
  else {
    trace("building", 0.25, 1);
    c.fillStyle = "#e3e8e9";
    c.fill();
    c.lineWidth = Math.max(0.1, 0.72 / scale);
    c.strokeStyle = "#becdd3";
    c.stroke();
  }
  c.lineCap = "round";
  c.lineJoin = "round";
  for (const [key, col, width, border] of style.roads) {
    if (blocks && key !== "runway" && key !== "river") continue;
    trace(key, ["lane", "local", "mono"].includes(key) ? 0.25 : 1);
    const w = Math.max(
      strokes[key] ?? width,
      Math.min((width * 1.5) / scale ** 0.65, 5 / scale),
    );
    const train = key === "mono" || key === "rail";
    if (border || key === "lane" || train) {
      c.lineWidth = w + Math.max(0.28, 1.7 / scale);
      c.strokeStyle = train ? "#fffefc" : (border ?? "#dedbd3");
      c.stroke();
    }
    c.lineWidth = w;
    c.strokeStyle = col;
    c.stroke();
    if (train) {
      const dash = Math.max(2.65, 5 / scale);
      c.setLineDash([dash, dash * 0.78]);
      c.strokeStyle = "#fff";
      c.lineWidth = w * 0.51;
      c.stroke();
      c.setLineDash([]);
    }
  }
  if (blocks) drawStreetLines(c, box, blocks, pixel);
  // Clamp at transparent texels when panning outside this view.
  c.resetTransform();
  c.clearRect(0, 0, canvas.width, 2);
  c.clearRect(0, 0, 2, canvas.height);
  c.clearRect(0, canvas.height - 2, canvas.width, 2);
  c.clearRect(canvas.width - 2, 0, 2, canvas.height);
  return canvas;
}

type SkyLine = T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>;
type MakeSkyline = (build: number[][], x: number, z: number) => SkyLine;
export function streetDetail(
  style: StreetStyle,
  scene: T.Scene,
  redraw: () => void,
  make: MakeSkyline,
) {
  const lookup = streetCache(redraw);
  const supplement = streetGsi(redraw);
  let extraKey = "", extraCount = 0;
  // A cropped selection depends on the viewing angle, not only its bounds.
  const check = new T.Matrix4();
  let cropped: T.Matrix4 | undefined;
  let skyline: SkyLine | undefined,
    lots: ReturnType<typeof streetBuildings> | undefined;
  let detailed = false,
    spacing = 0;

  const layers: Layer[] = [];
  let view: LocalView | undefined, image: HTMLCanvasElement | undefined;
  let rasterTime = 0;
  function clear() {
    for (const { layer } of layers) {
      layer.removeFromParent();
      layer.material.map?.dispose();
      layer.material.dispose();
      // The underlying block owns the shared geometry.
    }
    if (image) image.width = image.height = 1;
    skyline?.removeFromParent();
    skyline?.geometry.dispose();
    skyline?.material.dispose();
    skyline = undefined;
    lots = undefined;
    detailed = false;
    extraKey = "";
    extraCount = 0;
    cropped = undefined;
    layers.length = 0;
    image = undefined;
    view = undefined;
    rasterTime = 0;
  }
  function create(
    box: LocalView,
    cells: StreetSource[],
    pixel: number,
    cam: T.Camera,
    elevation: number,
    blocks?: StreetSet,
    extra?: ReturnType<typeof supplement>,
  ) {
    const start = performance.now();
    clear();
    extraKey = extra?.key ?? "";
    if (blocks)
      extraCount = appendGsi(box, blocks, extra, () => {
        cropped = new T.Matrix4().multiplyMatrices(
          cam.projectionMatrix,
          cam.matrixWorldInverse,
        );
        return { matrix: cropped.elements, ground: elevation };
      });
    const c = streetCanvas(box, cells, style, pixel, blocks);
    if (!c) return;
    image = c;
    const base = new T.CanvasTexture(c);
    base.colorSpace = T.SRGBColorSpace;
    base.anisotropy = 4;
    for (const { surface } of cells) {
      const tex = layers.length ? base.clone() : base;
      tex.repeat.set(
        (128 * box.density) / c.width,
        (128 * box.density) / c.height,
      );
      tex.offset.set(
        (2 + (surface.position.x - box.left) * box.density) / c.width,
        1 - (2 + (surface.position.z + 128 - box.top) * box.density) / c.height,
      );
      const layer = new T.Mesh(
        surface.geometry,
        new T.MeshLambertMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
          alphaTest: 0.1,
        }),
      );
      layer.renderOrder = -2;
      surface.add(layer);
      layers.push({ surface, layer });
    }
    spacing = pixel;
    view = box;
    detailed = !!blocks;
    if (blocks) lots = streetBuildings(box, blocks);
    rasterTime = performance.now() - start;
  }
  return {
    clear() {
      supplement();
      clear();
    },
    draw(
      cam: T.Camera,
      pixel: number,
      elevation: number,
      cells: StreetSource[],
      canvas: HTMLCanvasElement,
      moving: boolean,
      photo: boolean,
      flat: boolean,
    ) {
      const allowed =
        !photo && pixel < 0.036 && cells.length > 0 && cells.length <= 6;
      const box =
        allowed && !moving
          ? streetWindow(cam, pixel, elevation, canvas)
          : undefined;
      // Small phones need a coarser per-pixel scale to fit the same campus.
      const local =
        box && Math.max(box.right - box.left, box.bottom - box.top) <= 23;
      const set = lookup(box && (pixel <= 0.018 || local) ? box : undefined);
      const extra = supplement(box, set.parts);
      if (!allowed || (!box && !moving)) {
        if (view) clear();
      } else if (box) {
        if (
          !view ||
          detailed !== !!set.parts ||
          extraKey !== (extra?.key ?? "") ||
          (cropped &&
            !cropped.equals(
              check.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
            )) ||
          !containsView(view, box) ||
          Math.abs(spacing - pixel) > pixel * 0.12 ||
          layers.length !== cells.length ||
          layers.some(
            ({ surface }) => !cells.some((t) => t.surface === surface),
          )
        ) {
          create(
            box,
            cells,
            pixel,
            cam,
            elevation,
            set.parts ? streetRecords(box, set.parts) : undefined,
            extra,
          );
        }
      }
      if (!flat && view && lots?.rows.length && !skyline) {
        skyline = make(lots.rows, view.left, view.top);
        skyline.position.set(view.left, 0, view.top);
        scene.add(skyline);
      }
      if (skyline) skyline.visible = !flat;
      canvas.dataset.streetState = set.state;
      canvas.dataset.lots = String(lots?.rows.length ?? 0);
      canvas.dataset.tagHeight = String(lots?.measured ?? 0);
      canvas.dataset.tagLevels = String(lots?.levels ?? 0);
      canvas.dataset.gsi = String(lots?.gsi ?? 0);
      canvas.dataset.gsiExtra = String(extraCount);
      canvas.dataset.gsiLimited = String(!!cropped);
      canvas.dataset.detail = view
        ? String(Math.round(view.density * 10) / 10)
        : "0";
      canvas.dataset.texels = String(image ? image.width * image.height : 0);
      canvas.dataset.rasterMs = String(Math.round(rasterTime));
      return detailed;
    },
  };
}
