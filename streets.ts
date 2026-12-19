import { light as natural, night } from "./light";
import { swatch, groundTexture } from "./materials";
import * as T from "three";
import index from "./map-index.json";
type Features = { data: Record<string, number[][]>; build: number[][] };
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
const tourSize = 2049;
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
export function paint(
  { data, build }: Features,
  size: number,
  tileSize = size,
  x = 0,
  y = 0,
) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = tileSize;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fffbed";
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
  c.translate(-x, -y);
  c.scale(scale, scale);
  for (const [k, col] of Object.entries(areas)) {
    if (!data[k]) continue;
    c.fillStyle = col;
    trace(data[k]);
    c.fill();
  }
  if (size >= 768) {
    trace(build, 0.25, 1);
    c.fillStyle = "#dadcda";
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
    const street = size === tourSize && !["mono", "rail", "river"].includes(k);
    const w = width * (street ? 1.4 : 1.55 / scale ** 0.68);
    trace(data[k], ["local", "lane", "mono"].includes(k) ? 0.25 : 1);
    if (edge) {
      c.lineWidth = w + 1.8 / scale;
      c.strokeStyle = street ? "#e9e7e1" : edge;
      c.stroke();
    }
    c.lineWidth = w;
    c.strokeStyle = street ? "#909ea5" : col;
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
let doors: T.Texture | undefined;
let facadeMap: T.Texture | undefined;
// Batched walls and triangulated roofs. Heights in the vector source include estimates.
function city(
  build: number[][],
  left: number,
  top: number,
  height: Height,
  tour: boolean,
) {
  const vertices: number[] = [],
    colors: number[] = [];
  const uv: number[] = [];
  const roof = new T.Color("#fffdf7"),
    shade = new T.Color("#92aabe"),
    light = new T.Color("#ccdce5");
  function push(x: number, y: number, z: number, col: T.Color) {
    vertices.push(x, y, z);
    colors.push(col.r, col.g, col.b);
  }
  for (const b of build) {
    const shape: T.Vector2[] = [];
    for (let i = 1; i < b.length; i += 2)
      shape.push(new T.Vector2(b[i] / 128, b[i + 1] / 128));
    const anchor = shape[0],
      ground = height(left + anchor.x, top + anchor.y);
    const high =
      ground +
      (tour
        ? Math.max(2, Math.min(120, b[0])) / 69
        : 0.18 + Math.min(120, b[0]) * 0.06);
    if (tour) {
      const palette = ["#fff7df", "#e9f2f2", "#ffd9bd", "#f8f8ef", "#cbe5e6"];
      light.set(palette[Math.abs(b[1] + b[2]) % palette.length]);
      shade.copy(light).multiplyScalar(0.73);
      roof.set(b[1] % 5 === 0 ? "#d9825d" : "#f9fbfb");
    }
    for (const tri of T.ShapeUtils.triangulateShape(shape, [])) {
      for (const n of tri) {
        push(shape[n].x, high, shape[n].y, roof);
        if (tour) uv.push(0, 0, -1);
      }
    }
    const winding = tour && T.ShapeUtils.isClockWise(shape) ? -1 : 1;
    for (let j = 0; j < shape.length; j++) {
      const a = shape[j],
        d = shape[(j + 1) % shape.length];
      const col = d.y - a.y > (d.x - a.x) * 0.4 ? light : shade;
      if (tour) {
        if (b[0] >= 6 && a.distanceTo(d) > 0.08) {
          // Project a shallow concrete sunshade along the outside of this facade.
          const normal = new T.Vector2(d.y - a.y, a.x - d.x)
            .normalize()
            .multiplyScalar(0.009 * winding);
          const e = a.clone().add(normal),
            f = d.clone().add(normal);
          const sill = ground + (high - ground) / Math.round(b[0] / 3.4);
          for (const [v, y] of [
            [a, sill],
            [d, sill],
            [e, sill],
            [d, sill],
            [e, sill],
            [f, sill],
            [e, sill],
            [f, sill],
            [e, sill + 0.003],
            [f, sill],
            [e, sill + 0.003],
            [f, sill + 0.003],
          ] as const) {
            push(v.x, y, v.y, y === sill ? shade : light);
            uv.push(0, 0, -1);
          }
        }
        // Repeat the same elevation at corners, with one texture family per building.
        const variant = Math.abs(b[1] * 31 + b[2]);
        const panel = (b[0] > 16 ? 1 : variant % 4) + (variant % 83) * 4;
        const span = Math.max(1, Math.round((a.distanceTo(d) * 69) / 10));
        const floors = Math.max(
          0.5,
          Math.round(((high - ground) * 69) / 3.4) / 2,
        );
        const base = (-0.38 * 69) / 6.8;
        uv.push(
          0,
          base,
          panel,
          0,
          floors,
          panel,
          span,
          floors,
          panel,
          0,
          base,
          panel,
          span,
          floors,
          panel,
          span,
          base,
          panel,
        );
      }
      push(a.x, ground - 0.38, a.y, col);
      push(a.x, high, a.y, col);
      push(d.x, high, d.y, col);
      push(a.x, ground - 0.38, a.y, col);
      push(d.x, high, d.y, col);
      push(d.x, ground - 0.38, d.y, col);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const mat = new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide,
  });
  if (tour) {
    g.setAttribute("elevationUV", new T.Float32BufferAttribute(uv, 3));
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.tint = natural;
      shader.uniforms.night = night;
      shader.uniforms.entries = { value: doors };
      shader.uniforms.atlas = { value: facadeMap };
      shader.vertexShader =
        "attribute vec3 elevationUV; varying vec3 facade; varying vec3 eyePos;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nfacade=elevationUV;eyePos=(modelViewMatrix*vec4(position,1.)).xyz;",
        );
      shader.fragmentShader =
        "uniform vec3 tint;uniform float night;uniform sampler2D entries; uniform sampler2D atlas; varying vec3 facade; varying vec3 eyePos;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        diffuseColor.rgb*=pow(tint,vec3(2.));if(facade.z>=0.){
          float panel=mod(floor(facade.z+.5),4.);
          vec2 origin=vec2(mod(panel,2.),floor(panel/2.))*.5;
          vec2 coord=origin+.008+.484*fract(facade.xy);
          vec3 wall=textureGrad(atlas,coord,dFdx(facade.xy)*.484,dFdy(facade.xy)*.484).rgb;
          vec2 doorUV=vec2(.005+.99*fract(facade.x),.755-.25*panel+.24*clamp(facade.y*2.,0.,1.));
          vec2 grad=facade.xy*vec2(.99,.48);
          vec3 entrance=textureGrad(entries,doorUV,dFdx(grad),dFdy(grad)).rgb;
          wall=mix(entrance,wall,smoothstep(.48,.5,facade.y));
          float ao=.55+.45*smoothstep(-.05,.28,facade.y);
          diffuseColor.rgb*=wall*ao*1.14;
          // Mask blue glass, leaving pale concrete, mullions and signage dark.
          float pane=smoothstep(.04,.14,wall.b-wall.r)*(1.-smoothstep(.17,.36,wall.r));
          float lamp=fract(sin(dot(floor(facade.xy*vec2(3.,2.)),vec2(23.33,8.11))+facade.z)*213.);
          vec3 normalWall=normalize(cross(dFdx(eyePos),dFdy(eyePos)));
          float grazing=1.-min(1.,abs(dot(normalWall,normalize(eyePos))));
          diffuseColor.rgb+=vec3(.16,.28,.38)*pane*grazing*grazing*tint;
          float lit=smoothstep(.53,.8,lamp)*smoothstep(.46,.56,facade.y);
          diffuseColor.rgb+=vec3(.74,.38,.14)*night*pane*(.05+lit)*(.48+wall.g);
        }`,
        );
    };
  }
  return new T.Mesh(g, mat);
}
function block(
  features: Features,
  left: number,
  top: number,
  size: number,
  height: Height,
  redraw: () => void,
) {
  const subdivisions =
    size === tourSize && left >= -512 && left < 0 && top >= 256 && top < 512
      ? 320
      : 64;
  const g = new T.PlaneGeometry(128, 128, subdivisions, subdivisions);
  g.rotateX(-Math.PI / 2);
  g.translate(64, 0, 64);
  const v = g.attributes.position;
  for (let i = 0; i < v.count; i++)
    v.setY(i, height(left + v.getX(i), top + v.getZ(i)));
  g.computeVertexNormals();
  const material = new T.MeshLambertMaterial({
    map: raster(features, size),
    color: size === tourSize ? 0xd3d7cf : 0xffffff,
    depthWrite: size !== tourSize,
    transparent: true,
  });
  if (size === tourSize)
    material.onBeforeCompile = (shader) => {
      shader.uniforms.terrainDetail = { value: groundTexture(redraw) };
      shader.vertexShader =
        "varying vec2 ground;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nground=position.xz*69.;",
        );
      shader.fragmentShader =
        swatch +
        "varying vec2 ground;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
      vec3 base=diffuseColor.rgb;
      float green=smoothstep(.04,.16,base.g-base.r);
      float water=smoothstep(.08,.25,base.b-base.r);
      float pavement=smoothstep(.22,.41,base.r);
      vec2 xy=ground/4.;
      vec3 earth=swatch(xy,vec2(0.,0.));
      vec3 lawn=swatch(xy,vec2(1.,1.));
      vec3 street=swatch(xy,vec2(0.,1.));
      vec3 tiles=swatch(xy,vec2(1.,0.));
      vec3 groundColor=mix(street,mix(tiles,earth,smoothstep(.025,.105,base.r-base.b)),pavement);
      groundColor=mix(groundColor,lawn,green);
      diffuseColor.rgb=mix(pow(groundColor,vec3(2.2))*.91,vec3(.025,.61,.69),water);`,
        );
    };
  const surface = new T.Mesh(g, material);
  surface.renderOrder = -3;
  surface.position.set(left, 0, top);
  const buildings =
    features.build.length && size >= 768 && size !== tourSize
      ? city(features.build, left, top, height, size === tourSize)
      : null;
  if (buildings) surface.add(buildings);
  return {
    surface,
    size,
    buildings,
    dispose() {
      surface.removeFromParent();
      g.dispose();
      material.map?.dispose();
      material.dispose();
      buildings?.geometry.dispose();
      buildings?.material.dispose();
    },
  };
}
export function streets(scene: T.Scene, height: Height, redraw: () => void) {
  const loaded = new Map<string, ReturnType<typeof block>>();
  const source = new Map<string, Features>();
  const waiting = new Map<string, Promise<void>>();
  const failed = new Set<string>();
  const cells = index.map((key) => {
    const [a, b] = key.split("-").map(Number);
    return { key, left: (a - 3504) * 128, top: (b - 1736) * 128 };
  });
  let timer = 0,
    task = 0;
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
  // Use small geographic batches so crossing a street doesn't rebuild a whole city.
  const detail = new Map<string, Map<string, number[][]>>();
  const batches = new Map<string, ReturnType<typeof city>>();
  let lastCell = "";
  let lastBlock: unknown;
  function neighborhood(cam: T.Camera, active: boolean) {
    const x = Math.floor(cam.position.x / 4),
      z = Math.floor(cam.position.z / 4);
    const center = active ? x + ":" + z : "off";
    const blocked = cam.userData.blocked;
    if (blocked !== lastBlock) {
      lastBlock = blocked;
      for (const m of batches.values()) {
        m.removeFromParent();
        m.geometry.dispose();
        m.material.dispose();
      }
      batches.clear();
      lastCell = "";
    }
    if (center === lastCell) return;
    lastCell = center;
    const keep = new Set<string>();
    if (active) {
      if (!facadeMap) {
        doors = new T.TextureLoader().load("./entrances.webp", redraw);
        doors.colorSpace = T.SRGBColorSpace;
        doors.anisotropy = 4;
        facadeMap = new T.TextureLoader().load("./facades.webp", redraw);
        facadeMap.colorSpace = T.SRGBColorSpace;
        facadeMap.anisotropy = 4;
      }
      for (let i = x - 2; i <= x + 2; i++)
        for (let j = z - 2; j <= z + 2; j++) {
          const id = i + ":" + j;
          keep.add(id);
          if (batches.has(id)) continue;
          const u = Math.floor(i / 32),
            v = Math.floor(j / 32),
            key = u + 3504 + "-" + (v + 1736);
          if (!index.includes(key)) continue;
          if (!detail.has(key)) {
            const cells = new Map<string, number[][]>();
            detail.set(key, cells);
            fetch("./blocks/" + key + ".bin")
              .then(async (r) => {
                if (!r.ok || !r.body) throw Error(key);
                const rows: number[][] = await new Response(
                  r.body.pipeThrough(new DecompressionStream("gzip")),
                ).json();
                if (!rows.length) throw Error(key);
                return rows;
              })
              .catch(() => source.get(key)?.build || [])
              .then((rows) => {
                for (const b of rows) {
                  const tile =
                    u * 32 +
                    Math.floor(b[1] / 512) +
                    ":" +
                    (v * 32 + Math.floor(b[2] / 512));
                  if (!cells.has(tile)) cells.set(tile, []);
                  cells.get(tile)!.push(b);
                }
                lastCell = "";
                redraw();
              });
            if (detail.size > 8) detail.delete(detail.keys().next().value!);
          }
          const rows = detail.get(key)?.get(id);
          if (!rows) continue;
          const mesh = city(
            rows.filter((b) => !blocked?.(b, u * 128, v * 128)),
            u * 128,
            v * 128,
            height,
            true,
          );
          mesh.castShadow = true;
          mesh.position.set(u * 128, 0, v * 128);
          batches.set(id, mesh);
          scene.add(mesh);
        }
    }
    for (const [id, m] of batches)
      if (!keep.has(id)) {
        m.removeFromParent();
        m.geometry.dispose();
        m.material.dispose();
        batches.delete(id);
      }
  }
  let lastTour = "";
  return (
    cam: T.Camera,
    px: number,
    flat: boolean,
    moving: boolean,
    canvas: HTMLCanvasElement,
    tour = false,
    imagery = false,
  ) => {
    neighborhood(cam, tour);
    for (const b of loaded.values()) {
      b.surface.material.depthWrite = !tour && !imagery;
      if (b.buildings) b.buildings.visible = !flat && !tour;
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
    const visible = tour ? near.map((t) => t.key).join(",") : "";
    if (visible && visible === lastTour) return;
    lastTour = visible;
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
    // Spend the texture budget on the closest tiles only at street scale.
    const size = tour
      ? tourSize
      : px < 0.034 && near.length <= 2
        ? 3072
        : Math.min(zoom, cap);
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
    if (!updates.length || moving) return;
    timer = window.setTimeout(
      async () => {
        for (let start = 0; start < updates.length; start += 5) {
          const batch = updates.slice(start, start + 5);
          await Promise.all(
            batch.map(({ key }) => {
              if (source.has(key)) return;
              if (!waiting.has(key)) waiting.set(key, load(key));
              return waiting.get(key);
            }),
          );
          if (task !== ticket) return;
          for (const { key, left, top } of batch) {
            const features = source.get(key);
            if (!features) continue;
            loaded.get(key)?.dispose();
            const b = block(features, left, top, size, height, redraw);
            if (b.buildings) b.buildings.visible = !flat && !tour;
            loaded.set(key, b);
            scene.add(b.surface);
            await new Promise((resolve) => window.setTimeout(resolve, 0));
            if (task !== ticket) return;
          }
        }
        lastTour = "";
        redraw();
      },
      tour ? 0 : 65,
    );
  };
}
