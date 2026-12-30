import { districtSounds } from "./district-sound.ts";
import { breeze } from "./breeze";
import { produce } from "./produce";
import { planter, covers } from "./streetgarden";
import { streetReflection } from "./streetlight";
import { pedestrians, loadActors } from "./pedestrians";
import { arcade } from "./streetfront";
import { fittings, wallIndex } from "./wall-span";
import { Batch, coconut } from "./palm";
// Coordinates in this scene are metres. +X is right of the street, -Z is towards Makishi.
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { evening, night, wet } from "./light";
type Data = {
  origin: number[];
  angle: number;
  profile: number[][];
  signals: number[];
  trees: number[][];
  parking: number[][][];
  branches: [number, number[][]][];
  walls: number[][];
  infill: [number, number, boolean, number[][]][];
  buildings: [string, number, number, boolean][];
};
type V = [number, number, number];
const dir = "./kokusai/";
const mix = T.MathUtils.lerp;
function lettering() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 1024;
  const p = c.getContext("2d")!;
  const names = [
    "琉球みやげ",
    "沖縄そば",
    "南国果実",
    "島の台所",
    "かりゆし",
    "島のカフェ",
    "紅いも菓子",
    "やちむん",
    "島みやげ",
    "沖縄そば処",
    "島の果物",
    "島唄ライブ",
    "リゾート服",
    "珈琲とパン",
    "紅いも菓子",
    "琉球ガラス",
  ];
  names.forEach((name, i) => {
    const x = (i % 2) * 512,
      y = Math.floor(i / 2) * 128;
    p.fillStyle = [
      "#b32613",
      "#2f3026",
      "#f1ae1b",
      "#8b2019",
      "#214c5e",
      "#732450",
      "#efe7d0",
      "#1f5657",
    ][i % 8];
    p.fillRect(x, y, 512, 128);
    p.fillStyle = [2, 6].includes(i % 8) ? "#412116" : "#fff5d2";
    p.font = '900 76px "Noto Sans CJK JP",sans-serif';
    p.textAlign = "center";
    p.fillText(name, x + 256, y + 89, 470);
    p.fillRect(x + 7, y + 6, 498, 3);
    p.fillRect(x + 7, y + 118, 498, 3);
  });
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
async function read(file: string) {
  const r = await fetch(dir + file);
  if (!r.ok || !r.body) throw Error(file);
  return r;
}
export async function districtScene(baking = false, redraw?: () => void) {
  const data: Data = await (await read("city.json")).json();
  const rows = new Uint16Array(
    await new Response(
      (await read("city.bin")).body!.pipeThrough(
        new DecompressionStream("gzip"),
      ),
    ).arrayBuffer(),
  );
  const count = rows.length / 6;
  const uniqueBuildings = new Set(data.buildings.map(([id]) => id)).size;
  if (count !== data.buildings.reduce((n, b) => n + b[2], 0))
    throw Error("PLATEAU size");
  const root = new T.Group(),
    buildings = new T.Group(),
    detail = new T.Group();
  root.add(buildings, detail);
  root.scale.setScalar(1 / 69);
  root.position.set(data.origin[0], 0, data.origin[1]);
  root.rotation.y = data.angle;
  const profile = (s: number, k = 1) => {
    const n = T.MathUtils.clamp(
        (s + 100) / 5,
        0,
        data.profile.length - 1.00001,
      ),
      i = Math.floor(n);
    return mix(data.profile[i][k], data.profile[i + 1][k], n - i);
  };
  const axis = (s: number) => profile(s, 0);
  const ts = new T.TextureLoader(),
    loader = new GLTFLoader();
  const textures = new Map<string, T.Texture>();
  async function texture(url: string, linear = false) {
    const t = await ts.loadAsync(url);
    textures.set(url, t);
    t.anisotropy = 4;
    if (!linear) t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  async function surface(name: string) {
    const [map, normalMap, aoMap] = await Promise.all(
      ["Diffuse", "nor_gl", "arm"].map((k, i) =>
        texture(dir + name + k + ".webp", !!i),
      ),
    );
    for (const t of [map, normalMap, aoMap])
      t.wrapS = t.wrapT = T.RepeatWrapping;
    const m = new T.MeshStandardMaterial({
      map,
      normalMap,
      aoMap,
      roughnessMap: aoMap,
      normalScale: new T.Vector2(0.58, 0.58),
      side: T.DoubleSide,
      vertexColors: true,
    });
    m.customProgramCacheKey = () => name;
    m.onBeforeCompile = (s) => {
      if (name === "asphalt_02") {
        s.fragmentShader = s.fragmentShader.replace(
          "#include <map_fragment>",
          `
          vec2 roadUV=vMapUv;
          float warp=.21*sin(roadUV.y*.62)+.15*cos(roadUV.y*.9);
          vec3 road=texture2D(map,roadUV+vec2(warp,0.)).rgb;
          vec3 grain=texture2D(map,roadUV.yx*1.82).rgb;
          float patches=smoothstep(-.8,.76,sin(roadUV.y*1.72)+.47*cos(roadUV.x*12.));
          float rim=abs(roadUV.x*6.65);
          float tyres=smoothstep(.03,.46,abs(abs(rim-1.95)-.69));
          float dither=.52*grain.r+.32*road.r;
          float seam=abs(rim-3.38+.05*sin(roadUV.y*2.)+.14*dither);
          float wear=1.-.33*(1.-smoothstep(.009,.032+fwidth(seam),seam));
          wear*=1.-.43*smoothstep(3.4,4.34,rim);
          road*=wear;grain*=wear;
          diffuseColor.rgb*=mix(road,grain,.15+.5*patches)*(.82+.18*tyres);
        `,
        );
      }
      if (name === "concrete_pavement")
        s.fragmentShader = s.fragmentShader.replace(
          "#include <map_fragment>",
          `
        vec2 p=vMapUv*vec2(8.,8.);
        p.y+=mod(floor(p.x),2.)*.5;
        float type=fract(sin(dot(floor(p),vec2(43.41,37.2)))*871.);
        vec2 seam=min(fract(p),1.-fract(p));
        float mortar=smoothstep(.002,.024+min(.16,fwidth(p.x)),min(seam.x,seam.y));
        vec3 clay=mix(vec3(1.24,.65,.49),vec3(1.,1.,.94),smoothstep(.06,.31,type));
        float ao=1.-.47*smoothstep(6.9,9.7,abs(vMapUv.x*3.));
        diffuseColor.rgb*=texture2D(map,vMapUv).rgb*clay*(.7+.3*mortar)*ao*(.86+.26*type);
      `,
        );
      s.uniforms.wet = wet;
      s.fragmentShader =
        "uniform float wet;\n" +
        s.fragmentShader.replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.21,wet);diffuseColor.rgb*=1.-wet*.37;",
        );
    };
    return m;
  }
  const tileIds = Array.from(
    new Set(data.buildings.filter((b) => b[3]).map((b) => b[1])),
  );
  const [
    asphalt,
    paving,
    wall,
    photo,
    fronts,
    stores,
    tree,
    car,
    roofs,
    shopAtlas,
    kei,
    taxi,
    probe,
    people,
    garments,
    fruit,
  ] = await Promise.all([
    surface("asphalt_02"),
    surface("concrete_pavement"),
    surface("concrete_wall_004"),
    texture(dir + "ortho.webp"),
    texture("./facades.webp"),
    texture("./entrances.webp"),
    loader.loadAsync(dir + "tree.glb"),
    loader.loadAsync(dir + "car.glb"),
    Promise.all(
      tileIds.map(async (id) => {
        const t = await texture("./naha/" + id + ".webp");
        t.flipY = false;
        return t;
      }),
    ),
    texture(dir + "shops.webp"),
    loader.loadAsync("./street/kei.glb"),
    loader.loadAsync("./street/taxi.glb"),
    baking ? null : texture(dir + "reflected.webp"),
    loadActors(),
    Promise.all([0, 1, 2, 3].map((i) => texture(dir + "walker" + i + ".webp"))),
    produce(texture, buildings),
  ]);
  asphalt.color.setRGB(1.49, 1.6, 1.74);
  paving.color.setRGB(1.55, 1.6, 1.67);
  photo.anisotropy = 8;
  const mat = (map: T.Texture | null = null, roughness = 0.74) =>
    new T.MeshStandardMaterial({
      map,
      roughness,
      side: T.DoubleSide,
      vertexColors: true,
    });
  const solid = mat(),
    signMat = mat(lettering()),
    skyline = mat(fronts, 0.48),
    shop = mat(stores, 0.39);
  signMat.emissiveMap = signMat.map;
  signMat.emissive.set(0xffffff);
  const shell = new Batch(),
    front = new Batch(),
    store = new Batch(),
    plain = new Batch();
  const roofBatches = roofs.map(() => new Batch());
  const elevations = roofs.map(() => ({
    batch: new Batch(),
    native: [] as number[],
    material: mat(fronts, 0.6),
  }));
  const planes = wallIndex();
  const mounts = data.walls.map(([x, s, dx, ds, y, h]) => {
    const d = x < axis(s) ? 1 : -1,
      angle = -Math.atan(dx / ds) + (d === 1 ? Math.PI / 2 : -Math.PI / 2);
    const w = Math.hypot(dx, ds) - 0.14;
    const at = planes.register(x, y, -s, w, angle);
    return { x, s, dx, y, h, d, angle, w, at };
  });
  let index = 0;
  const walls = [
    0xeee9dc, 0xf2e3ca, 0xc9aaaa, 0xeae5de, 0xe6c9a5, 0xd6d5cf, 0xc7d7dc,
    0xe1d4bd,
  ];
  let seed = 4324;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  root.updateMatrixWorld(true);
  const walkWalls: number[] = (root.userData.walkWalls = []);
  function boundary(a: V, b: V) {
    const v = new T.Vector3(...a).applyMatrix4(root.matrixWorld);
    const w = new T.Vector3(...b).applyMatrix4(root.matrixWorld);
    if (Math.hypot(v.x - w.x, v.z - w.z) > 0.001)
      walkWalls.push(v.x, v.z, w.x, w.z);
  }
  for (const [, tile, n, hasPhoto] of data.buildings) {
    const variant = Math.floor(rand() * 4),
      entry = Math.floor(rand() * 4),
      tint = walls[Math.floor(rand() * walls.length)];
    const end = index + n;
    for (; index < end; index += 3) {
      const pos = (i: number): V => [
        rows[i] * 0.01 - 300,
        rows[i + count] * 0.01 - 10,
        rows[i + count * 2] * 0.02 - 940,
      ];
      const a = pos(index),
        b = pos(index + 1),
        c = pos(index + 2);
      const normal = new T.Triangle(
        ...([a, b, c].map((p) => new T.Vector3(...p)) as [
          T.Vector3,
          T.Vector3,
          T.Vector3,
        ]),
      ).getNormal(new T.Vector3());
      if (Math.abs(normal.y) < 0.08) {
        planes.add(a, b, c);
        boundary(a, b);
        boundary(a, c);
        boundary(b, c);
      }
      const points = [a, b, c],
        alts = points.map((_, i) => rows[5 * count + index + i] * 0.01);
      if (Math.abs(normal.y) > 0.42) {
        if (hasPhoto)
          roofBatches[tileIds.indexOf(tile)].tri(
            a,
            b,
            c,
            0xffffff,
            points.flatMap((_, i) => [
              rows[3 * count + index + i] / 65535,
              rows[4 * count + index + i] / 65535,
            ]),
          );
        else plain.tri(a, b, c, tint);
      } else {
        const u = points.map((p) => normal.z * p[0] - normal.x * p[2]);
        if (Math.abs(a[0]) > 88 || Math.max(...alts) < 2.4) {
          shell.tri(
            a,
            b,
            c,
            tint,
            u.flatMap((x, i) => [x / 3, alts[i] / 3]),
          );
          continue;
        }
        // Tile each wall in metre space. Clip at storey boundaries, never stamp a whole facade per triangle.
        type P = { p: V; u: number; h: number; a: number; b: number };
        const slice = (poly: P[], h: number, above: boolean) => {
          const result: P[] = [];
          poly.forEach((v, i) => {
            const w = poly[(i + 1) % poly.length];
            if (above ? v.h >= h : v.h <= h) result.push(v);
            if ((v.h - h) * (w.h - h) < 0) {
              const t = (h - v.h) / (w.h - v.h);
              result.push({
                p: v.p.map((k, j) => mix(k, w.p[j], t)) as V,
                u: mix(v.u, w.u, t),
                a: mix(v.a, w.a, t),
                b: mix(v.b, w.b, t),
                h,
              });
            }
          });
          return result;
        };
        const poly = points.map((p, i) => ({
          p,
          u: u[i],
          h: alts[i],
          a: rows[3 * count + index + i] / 65535,
          b: rows[4 * count + index + i] / 65535,
        }));
        const near = Math.abs(a[0] - axis(-a[2])) < 24;

        // Clip UV repeats by shader instead of tessellating long walls.
        const push = (list: P[], ground: boolean) => {
          for (let i = 2; i < list.length; i++) {
            const vs = [list[0], list[i - 1], list[i]];
            const source =
              !ground && hasPhoto
                ? elevations[tileIds.indexOf(tile)]
                : undefined;
            const batch = ground ? store : (source?.batch ?? front);
            if (source) for (const v of vs) source.native.push(v.a, v.b);
            batch.tri(
              vs[0].p,
              vs[1].p,
              vs[2].p,
              tint,
              vs.flatMap((v) => [
                v.u / 9,
                (ground ? entry : variant) * 100 +
                  (ground ? v.h / 3.55 : (v.h - 3.55) / 6.7) +
                  10,
              ]),
            );
          }
        };
        if (near) push(slice(poly, 3.55, false), true);
        push(near ? slice(poly, 3.55, true) : poly, false);
      }
    }
  }
  // Keep lighting fixed to each window when the camera moves or the trip is paused.
  const afterDark = { value: 0 };
  const wallPhoto = { value: 1 };
  for (const m of [skyline, shop, ...elevations.map((row) => row.material)]) {
    const source = roofs[elevations.findIndex((row) => row.material === m)];
    const facade = m !== shop;
    m.customProgramCacheKey = () =>
      source ? "survey" : facade ? "wall" : "shop";
    m.onBeforeCompile = (s) => {
      if (source) {
        s.uniforms.survey = { value: source };
        s.uniforms.wallPhoto = wallPhoto;
        s.vertexShader =
          "attribute vec2 photoUV;varying vec2 capture;\n" +
          s.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\ncapture=photoUV;",
          );
        s.fragmentShader =
          "uniform float wallPhoto;uniform sampler2D survey;varying vec2 capture;\n" +
          s.fragmentShader;
      }
      s.uniforms.patina = { value: wall.map };
      s.uniforms.afterDark = afterDark;
      s.fragmentShader =
        "uniform float afterDark; uniform sampler2D patina;\n" +
        s.fragmentShader.replace(
          "#include <map_fragment>",
          `
 float tile=floor(vMapUv.y/100.);
 vec2 fuv=fract(vMapUv)*.986+.007;
 vec2 st=${facade ? "(fuv+vec2(mod(tile,2.),floor(tile/2.)))*.5" : "vec2(fuv.x,(tile+fuv.y)*.25)"};
 vec4 facadeColor=textureGrad(map,st,dFdx(vMapUv)*.45,dFdy(vMapUv)*.45);
 ${
   source
     ? `
 // Retain the original UVs even where an elevation was cut at shop height.
 // Oblique survey photos carry baked shadows; recover some exposure and
 // transition from near detail to the native wall at street distance.
 vec3 captured=texture2D(survey,capture).rgb;
 float reliable=smoothstep(.012,.084,max(max(captured.r,captured.g),captured.b));
 vec3 reflectance=min(captured*1.85,vec3(.90));
 float farWall=smoothstep(17.,97.,length(vViewPosition)*69.);
 vec3 paint=clamp(reflectance/(.04+dot(reflectance,vec3(.25,.65,.1))),.60,1.52);
 facadeColor.rgb=mix(facadeColor.rgb,mix(facadeColor.rgb*paint,reflectance,reliable*(.12+farWall*.71)),wallPhoto);
 `
     : ""
 }
 diffuseColor.rgb*=facadeColor.rgb;
 diffuseColor.rgb*=.68+.56*texture2D(patina,vMapUv*2.37).rgb;
 diffuseColor.rgb*=mix(vec3(.28,.33,.38),vec3(1.),smoothstep(0.,.15,fuv.y));
 diffuseColor.rgb*=1.-.25*smoothstep(.81,1.,fuv.y);
 // Coverage lives in alpha; this is an opaque surface, not a cutout.
 float glazing=clamp((1.-facadeColor.a)*2.,0.,1.);
 vec2 room=floor(vMapUv*vec2(3.,2.));
 float occupied=fract(sin(dot(mod(room,197.),vec2(12.93,5.27)))*1157.);
 float glow=${facade ? "glazing*step(.56,occupied)*(.13+.66*occupied)" : "(.04+.67*glazing)*smoothstep(.02,.17,fuv.y)"};
 totalEmissiveRadiance+=afterDark*vec3(1.,.57,.21)*glow*(.45+facadeColor.g);

 `,
        );
    };
  }
  let submitted = 0;
  const record = (m?: T.Mesh) => {
    if (m)
      m.onAfterRender = () => {
        submitted += m.geometry.attributes.position.count / 3;
      };
  };
  let surveyed = 0,
    drawnPhotos = 0;
  for (const row of elevations) {
    const mesh = row.batch.mesh(row.material, buildings);
    if (!mesh) continue;
    mesh.geometry.setAttribute(
      "photoUV",
      new T.Float32BufferAttribute(row.native, 2),
    );
    surveyed += row.native.length / 6;
    mesh.onAfterRender = () => {
      drawnPhotos += (wallPhoto.value * row.native.length) / 6;
      submitted += row.native.length / 6;
    };
  }
  record(front.mesh(skyline, buildings));
  record(store.mesh(shop, buildings));
  record(shell.mesh(wall, buildings));
  record(plain.mesh(solid, buildings));
  roofs.forEach((tex, i) => record(roofBatches[i].mesh(mat(tex), buildings)));
  const ground = new Batch(),
    roads = new Batch(),
    walk = new Batch(),
    paint = new Batch(),
    props = new Batch(),
    signs = new Batch();
  // OSM-only gap fill stays in its own batches. Keep it out of the PLATEAU draw audit.
  const extra = new Batch(),
    hotelWindows = new Batch(),
    hotelTrim = new Batch();
  for (const [id, height, , outline] of data.infill) {
    const ring = outline.map(([x, s]) => new T.Vector2(x, s));
    const base = profile(ring.reduce((sum, p) => sum + p.y, 0) / ring.length);
    const hotel = id === 736240917 || id === 1284397775;
    for (const face of T.ShapeUtils.triangulateShape(ring, [])) {
      const pts = face.map((i) => [ring[i].x, base + height, -ring[i].y] as V);
      hotelTrim.tri(pts[0], pts[1], pts[2], 0xaca7a0);
    }
    ring.forEach((a, i) => {
      const end = ring[(i + 1) % ring.length];
      boundary([a.x, 0, -a.y], [end.x, 0, -end.y]);
      const b = ring[(i + 1) % ring.length],
        w = a.distanceTo(b);
      const at = (u: number, h: number): V => [
        mix(a.x, b.x, u),
        base + h,
        -mix(a.y, b.y, u),
      ];
      if (!hotel) {
        extra.quad(
          at(0, -1),
          at(1, -1),
          at(1, height),
          at(0, height),
          0xd0cbc5,
          0,
          210,
          w / 9,
          210 + height / 6.7,
        );
        return;
      }
      const high = height > 20;
      const bays = Math.max(1, Math.round(w / (high ? 3.6 : 4.8))),
        floors = high ? 13 : 4;
      const yaw = Math.atan2(b.y - a.y, b.x - a.x);
      const band = (
        u: number,
        h: number,
        width: number,
        tall: number,
        depth: number,
        color: number,
      ) => hotelTrim.box(...at(u, h), width, tall, depth, color, yaw);
      hotelWindows.quad(
        at(0, -1),
        at(1, -1),
        at(1, height),
        at(0, height),
        high ? 0x668499 : 0x264858,
        0,
        -floors / height,
        bays,
        floors,
      );
      for (let j = 0; j <= bays; j++) {
        band(
          j / bays,
          height * 0.5 - 0.25,
          high ? 0.31 : 0.41,
          height + 0.55,
          0.58,
          high ? 0xdad3c7 : 0x957557,
        );
        if (!high) {
          for (const offset of [0.25, 0.5, 0.75])
            if (j < bays)
              band(
                (j + offset) / bays,
                height * 0.5,
                0.065,
                height,
                0.16,
                0x816d57,
              );
        }
      }
      for (let j = 1; j <= floors; j++) {
        const y = (j * height) / floors;
        band(0.5, y - 0.31, w, 0.65, 0.63, high ? 0xd5cbbc : 0x363332);
        band(0.5, y, w, 0.095, 0.85, 0x997951);
        if (!high) band(0.5, y - 0.84, w, 0.087, 0.29, 0xac9468);
      }
      if (!high && w > 60 && a.x < 12) {
        band(0.5, 4.98, w * 0.48, 0.72, 4.35, 0x423734);
        band(0.5, 5.34, w * 0.48, 0.095, 4.45, 0xc2a079);
      }
    });
  }
  extra.mesh(skyline, detail);
  const glass = mat(null, 0.18);
  glass.metalness = 0.52;
  glass.onBeforeCompile = (shader) => {
    shader.uniforms.afterDark = afterDark;
    shader.vertexShader =
      "varying vec2 rooms;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nrooms=uv;",
      );
    shader.fragmentShader =
      "varying vec2 rooms;uniform float afterDark;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `
      vec2 panel=fract(rooms);
      float id=fract(sin(dot(floor(rooms),vec2(32.71,4.11)))*879.);
      float blinds=smoothstep(.016,.06,abs(panel.x-.5));
      float fabric=.73+.10*sin(rooms.x*94.)+.06*cos(rooms.x*161.);
      float interior=blinds*mix(1.,fabric,step(id,panel.x))*(.48+.52*panel.y);
      diffuseColor.rgb*=.6+interior*.66;
      totalEmissiveRadiance+=vec3(1.,.57,.21)*afterDark*interior*(step(.42,id)*.66+.055);
    `,
      );
  };
  hotelWindows.mesh(glass, detail);
  hotelTrim.mesh(solid, detail);

  function strip(
    batch: Batch,
    s: number,
    e: number,
    l: number,
    r: number,
    h: number,
    color: number,
    scale: number,
    offset = true,
  ) {
    const pt = (a: number, x: number): V => [
      (offset ? axis(a) : 0) + x,
      profile(a) + h,
      -a,
    ];
    batch.quad(
      pt(s, l),
      pt(s, r),
      pt(e, r),
      pt(e, l),
      color,
      l / scale,
      s / scale,
      r / scale,
      e / scale,
    );
  }
  const joins: number[] = [];
  for (const [lanes, pts] of data.branches) {
    for (let i = 1; i < pts.length; i++) {
      const [a, s] = pts[i - 1],
        [b, t] = pts[i];
      const w = Math.max(2.1, lanes * 1.55) / Math.hypot(t - s, b - a);
      if (!isFinite(w)) continue;
      const edge = (x: number, y: number, d: number): V => [
        x + (t - s) * w * d,
        profile(y) - 0.04,
        -y + (b - a) * w * d,
      ];
      roads.quad(
        edge(a, s, -1),
        edge(a, s, 1),
        edge(b, t, 1),
        edge(b, t, -1),
        0xbfbcb7,
        a / 5,
        s / 5,
        b / 5 + 0.6,
        t / 5 + 0.6,
      );
      for (const [x, y] of [pts[i - 1], pts[i]])
        if (Math.abs(x - axis(y)) < 5) joins.push(y);
    }
  }
  for (const lot of data.parking) {
    const v = lot.map(([x, s]) => new T.Vector2(x, s));
    for (const ids of T.ShapeUtils.triangulateShape(v, [])) {
      const p = ids.map((i) => [v[i].x, profile(v[i].y) - 0.08, -v[i].y] as V);
      roads.tri(
        p[0],
        p[1],
        p[2],
        0xaaa7a2,
        ids.flatMap((i) => [v[i].x / 5, v[i].y / 5]),
      );
    }
  }
  const clear = (s: number, d = 4) =>
    !joins.some((v) => Math.abs(v - s) < d) &&
    !data.signals.some((v) => Math.abs(v - s) < d);
  for (let s = -85; s < 735; s++) {
    const land = (x: number, y: number): V => [x, profile(y) - 0.2, -y];
    ground.quad(
      land(-160, s),
      land(160, s),
      land(160, s + 1),
      land(-160, s + 1),
      0xffffff,
      0,
      (s + 90) / 832,
      1,
      (s + 91) / 832,
    );
    strip(roads, s, s + 1, -4.4, 4.4, 0, 0xfafafc, 6.65);
    if (clear(s, 3)) strip(paint, s, s + 1, -0.065, 0.065, 0.013, 0xe39b4c, 1);
    for (const d of [-1, 1]) {
      if (!clear(s, 3.5)) continue;
      strip(walk, s, s + 1, 4.3 * d, 9.8 * d, 0.13, 0xfaf3ed, 3);
      strip(walk, s, s + 1, 5.65 * d, 5.96 * d, 0.139, 0xeab663, 2);
      strip(paint, s, s + 1, 3.68 * d, 3.79 * d, 0.015, 0xd1cbbc, 1);
      props.box(
        axis(s + 0.5) + 4.3 * d,
        profile(s + 0.5),
        -s - 0.5,
        0.24,
        0.3,
        1.01,
        0xb4ae9e,
      );
    }
  }
  // Edge drains and faded stop lines near the OSM signals.
  for (let s = 0; s < 680; s += 14)
    for (const d of [-1, 1]) {
      if (clear(s)) {
        strip(paint, s, s + 0.59, 3.91 * d, 4.17 * d, 0.025, 0x484846, 1);
        for (let j = 0; j < 10; j++)
          strip(
            paint,
            s + j * 0.06,
            s + j * 0.06 + 0.025,
            3.91 * d,
            4.17 * d,
            0.033,
            0x777572,
            1,
          );
      }
    }
  const lenses = new T.InstancedMesh(
    new T.CylinderGeometry(0.147, 0.147, 0.067, 20).rotateX(Math.PI / 2),
    new T.MeshStandardMaterial({
      color: 0x068661,
      emissive: 0x00fcc0,
      emissiveIntensity: 1.55,
    }),
    data.signals.length,
  );
  lenses.count = 0;
  detail.add(lenses);
  for (const s of data.signals) {
    strip(paint, s - 3.3, s - 3, -3.7, -0.09, 0.033, 0xc4c2bc, 1);
    for (let x = -4; x < 4; x += 0.8)
      strip(paint, s - 1.5, s + 1.5, x, x + 0.42, 0.019, 0xd4d2c7, 1);
    const y = profile(s),
      x = axis(s) - 4.7;
    props.box(x, y + 3, -s, 0.15, 6, 0.15, 0x5e5a51);
    props.box(x + 1.7, y + 5.5, -s, 3.5, 0.1, 0.1, 0x585954);
    props.box(x + 2.9, y + 5.3, -s, 1.32, 0.51, 0.3, 0x2d3436);
    lenses.setMatrixAt(
      lenses.count++,
      new T.Matrix4().setPosition(x + 2.48, y + 5.3, -s + 0.197),
    );
    for (let i = 0; i < 3; i++)
      props.box(
        x + 2.48 + i * 0.42,
        y + 5.48,
        -s + 0.23,
        0.34,
        0.037,
        0.27,
        0x212225,
      );
    for (let i = 0; i < 3; i++)
      props.box(
        x + 2.48 + i * 0.42,
        y + 5.3,
        -s + 0.17,
        0.27,
        0.27,
        0.05,
        0x17191b,
      );
  }
  const landMat = mat(photo);
  landMat.color.setHex(0xb5b3ac);
  ground.mesh(landMat, root, false);
  roads.mesh(asphalt, root, false);
  walk.mesh(paving, root, false);
  const chalk = solid.clone();
  chalk.onBeforeCompile = (shader) => {
    shader.uniforms.grit = { value: asphalt.map };
    shader.fragmentShader =
      "uniform sampler2D grit;varying vec2 streetMark;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
    vec3 gritColour=texture2D(grit,streetMark*.85).rgb;
    diffuseColor.rgb*=clamp(.42+gritColour.r*3.4,.43,1.);
   `,
      );
    shader.vertexShader =
      "varying vec2 streetMark;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nstreetMark=uv;",
      );
  };
  paint.mesh(chalk, root, false);
  const trim = new Batch();
  const retail = arcade(
    shopAtlas,
    buildings,
    trim,
    afterDark,
    fruit.arrange,
    boundary,
    (s) => profile(s),
  );
  for (const { x, s, dx, y, h, d, angle, w, at } of mounts) {
    const fit = fittings(at, w, h, d);
    const pos = (u: number, v: number, k: number): V => [
      x + Math.cos(angle) * u + Math.sin(angle) * k,
      y + v,
      -s - Math.sin(angle) * u + Math.cos(angle) * k,
    ];
    function block(
      u: number,
      v: number,
      k: number,
      a: number,
      b: number,
      c: number,
      col: number,
    ) {
      trim.box(...pos(u, v, k), a, b, c, col, angle);
    }
    const style = Math.floor(rand() * 16),
      size = Math.min(w, 7.5);
    const col = [0x355752, 0xaa351b, 0xe6dcc6, 0x423835, 0xc67d30][style % 5];
    const deep = 0.52 + rand() * 0.87;
    const clearance = Math.abs(x - axis(s)) - Math.abs(dx) / 2 - 7.63;
    retail.fit(pos, angle, w, style, clearance);
    block(0, 3.06, deep / 2, w, 0.18, deep, col);
    block(0, 3.52, 0.16, w, 0.94, 0.34, 0x45423b);
    const text = (a: V, b: V, c: V, d: V, id: number) =>
      signs.quad(
        a,
        b,
        c,
        d,
        0xffffff,
        (id % 2) / 2,
        1 - (Math.floor(id / 2) + 1) / 8,
        ((id % 2) + 1) / 2,
        1 - Math.floor(id / 2) / 8,
      );
    const middleUnit = Math.floor(Math.max(0, Math.round(w / 6.2) - 1) * 0.5);
    const title = ((style + middleUnit * 3) % 8) + 8 * (style >= 8 ? 1 : 0);
    text(
      pos(-size / 2, 3.08, 0.34),
      pos(size / 2, 3.08, 0.34),
      pos(size / 2, 3.97, 0.34),
      pos(-size / 2, 3.97, 0.34),
      title,
    );
    if (rand() > 0.23 && fit.sign) {
      const u = d * (w / 2 - 0.41);
      block(u, 4.72, 0.8, 0.19, 0.93, 1.6, col);
      // Printed on both sides. Reverse the texture across the back panel
      // so the sign reads left-to-right from both ends of the street.
      for (const side of [-1, 1]) {
        const at = (k: number, v: number) => pos(u - d * side * 0.101, v, k);
        const left = d * side === 1 ? 0 : 1.6;
        text(
          at(left, 4.31),
          at(1.6 - left, 4.31),
          at(1.6 - left, 5.13),
          at(left, 5.13),
          title,
        );
      }
    }
    for (let j = 0; j < Math.min(5, Math.floor((h - 5) / 3.3)); j++) {
      const v = 4.15 + 3.3 * j;
      if (style % 3 === 0) {
        if (v + 0.98 > fit.balcony) break;
        block(0, v, 0.36, w, 0.17, 0.83, 0xc0b4a4);
        block(0, v + 0.95, 0.73, w, 0.06, 0.06, 0x615d52);
        for (let i = -w / 2; i < w / 2; i += 0.53)
          block(i, v + 0.49, 0.73, 0.039, 1, 0.039, 0x807b72);
      } else if ((j + style) % 2 === 0) {
        if (v + 0.715 > fit.unit) break;
        const u = w * 0.31;
        block(u, v + 0.39, 0.25, 0.91, 0.65, 0.48, 0xe3ded2);
        for (let i = -3; i <= 3; i++)
          block(
            u - 0.09,
            v + 0.39 + i * 0.07,
            0.496,
            0.54,
            0.035,
            0.015,
            0x696a62,
          );
        block(u, v + 0.02, 0.23, 1.02, 0.09, 0.61, 0x6b6665);
      }
    }
    if (fit.pipe > 0)
      block(w * 0.47, fit.pipe / 2, 0.11, 0.1, fit.pipe, 0.12, 0x927e6a);
  }
  retail.finish();
  const lampFaces = new Batch(),
    pools = new Batch();
  const lampMat = mat();
  lampMat.emissive.setHex(0xffe1af);
  const linePoints: T.Vector3[] = [];
  let previous = 0;
  for (let s = 10; s < 676; s += 29) {
    if (!clear(s, 3)) continue;
    const x = axis(s) - 4.8,
      y = profile(s);
    props.box(x, y + 4, -s, 0.155, 8, 0.155, 0x6b6962);
    props.box(x + 0.61, y + 6.4, -s, 1.36, 0.09, 0.09, 0x3d4144);
    props.box(x + 1.36, y + 6.35, -s, 0.71, 0.16, 0.32, 0x484a4c);
    lampFaces.box(x + 1.36, y + 6.263, -s, 0.62, 0.05, 0.27, 0xe7ddc9);
    const patch = (u: number, v: number): V => [
      axis(s + v) + u,
      profile(s + v) + 0.05,
      -s - v,
    ];
    for (let v = -7; v < 7; v++) {
      pools.quad(
        patch(-4.1, v),
        patch(2.4, v),
        patch(2.4, v + 1),
        patch(-4.1, v + 1),
        0xffffff,
        0.43,
        (v + 7) / 14,
        1,
        (v + 8) / 14,
      );
    }
    if (previous) {
      for (const v of [7.11, 7.81]) {
        const wire = (t: number) =>
          new T.Vector3(
            mix(axis(previous), axis(s), t) - 4.8,
            mix(profile(previous), y, t) + v - Math.sin(t * Math.PI) * 0.56,
            -mix(previous, s, t),
          );
        for (let i = 0; i < 10; i++)
          linePoints.push(wire(i / 10), wire((i + 1) / 10));
      }
    }
    previous = s;
  }
  for (const s of data.signals) {
    for (const side of [-1, 1]) {
      const x = axis(s) + side * 4.58;
      for (const t of [5, 7, 9])
        props.box(x, profile(s + t) + 0.62, -s - t, 0.08, 1.07, 0.08, 0x57493b);
      for (const h of [0.68, 1.11])
        props.box(x, profile(s + 7) + h, -s - 7, 0.07, 0.07, 4.1, 0x57493b);
    }
  }
  detail.add(
    new T.LineSegments(
      new T.BufferGeometry().setFromPoints(linePoints),
      new T.LineBasicMaterial({
        color: 0x3e3933,
        transparent: true,
        opacity: 0.62,
      }),
    ),
  );
  props.mesh(solid, detail);
  trim.mesh(solid, buildings);
  signs.mesh(signMat, buildings);
  let sound: ReturnType<typeof districtSounds> | undefined;
  const moving: T.Group[] = [];
  const axles: T.Object3D[][] = [];
  function scaled(model: T.Group, size: number, byHeight: boolean) {
    const box = new T.Box3().setFromObject(model),
      v = box.getSize(new T.Vector3());
    const g = new T.Group(),
      k = size / (byHeight ? v.y : Math.max(v.x, v.z));
    const clone = model.clone();
    const pivot = box.getCenter(new T.Vector3()).setY(box.min.y);
    if (byHeight) {
      model.updateMatrixWorld(true);
      const base = new T.Box3(),
        vHeight = v.y;
      model.traverse((obj) => {
        if (!(obj instanceof T.Mesh)) return;
        const pos = obj.geometry.attributes.position,
          v = new T.Vector3();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
          if (v.y < box.min.y + vHeight * 0.075) base.expandByPoint(v);
        }
      });
      if (!base.isEmpty()) base.getCenter(pivot).setY(box.min.y);
    }
    clone.position.sub(pivot);
    g.add(clone);
    g.scale.setScalar(k);
    if (!byHeight && v.x > v.z) clone.rotation.y += Math.PI / 2;
    return g;
  }
  const locations = data.trees.map(([x, s]) => [Math.sign(x - axis(s)), s]);
  for (const d of [-1, 1])
    for (let s = 19; s < 681; s += 9 + rand() * 5) {
      if (
        clear(s) &&
        !locations.some(([side, t]) => side === d && Math.abs(s - t) < 7)
      )
        locations.push([d, s]);
    }
  const planters = new Batch();
  for (const [d, s] of locations) {
    const x = axis(s) + d * 5.18,
      y = profile(s);
    planters.box(x, y + 0.17, -s, 1.24, 0.13, 1.38, 0x86735e);
    planters.box(x, y + 0.24, -s, 1.04, 0.025, 1.19, 0x423929);
    for (let j = 0; j < 4; j++) {
      const v = j * 0.26;
      planters.box(
        x + d * 0.74,
        y + 0.46,
        -s + 0.72 - v,
        0.07,
        0.64,
        0.07,
        0x5d5952,
      );
    }
  }
  planters.mesh(solid, detail);
  const shrubs = planter(detail);
  const beds = locations.map(([side, t], i) =>
    new T.Matrix4()
      .makeRotationY(i * 0.5)
      .setPosition(axis(t) + side * 5.18, profile(t), -t),
  );
  covers(detail, axis, profile, clear);
  const instances: {
    obj: T.InstancedMesh;
    mats: T.Matrix4[];
    palm: boolean;
  }[] = [];
  for (const palm of [false, true]) {
    const sample = palm ? coconut(rand) : scaled(tree.scene, 6.8, true);
    sample.updateMatrixWorld(true);
    sample.traverse((obj) => {
      if (!(obj instanceof T.Mesh)) return;
      const mesh = new T.InstancedMesh(
        obj.geometry,
        obj.material,
        locations.length,
      );
      if (palm) breeze(mesh, "palm");
      else if (obj.material.name.endsWith("leaves")) breeze(mesh, "leaf");
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const mats = locations.map(([d, s], i) => {
        const k = 0.76 + 0.3 * Math.sin(i * 5.7) ** 2;
        return new T.Matrix4()
          .makeRotationY(i * 1.36)
          .scale(new T.Vector3(k * (palm ? 1 : 0.73), k, k * (palm ? 1 : 0.73)))
          .setPosition(axis(s) + d * 5.18, profile(s) + 0.03, -s)
          .multiply(obj.matrixWorld);
      });
      instances.push({ obj: mesh, mats, palm });
      detail.add(mesh);
    });
  }
  const shadow = document.createElement("canvas");
  shadow.width = shadow.height = 64;
  const ctx = shadow.getContext("2d")!,
    grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(0,0,0,.92)");
  grad.addColorStop(0.62, "rgba(0,0,0,.63)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const contact = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(shadow),
    transparent: true,
    depthWrite: false,
  });
  const shade = new Batch();
  for (const [d, s] of locations) {
    const pt = (u: number, v: number): V => [
      axis(s) + d * 5.18 + u,
      profile(s + v) + 0.157,
      -s - v,
    ];
    shade.quad(
      pt(-1.4, -1.5),
      pt(1.4, -1.5),
      pt(1.4, 1.5),
      pt(-1.4, 1.5),
      0xffffff,
    );
  }
  const crowd = pedestrians(
    detail,
    axis,
    profile,
    clear,
    contact,
    people,
    garments,
    undefined,
    redraw,
  );
  const ambient = contact.clone();
  ambient.opacity = 0.46;
  shade.mesh(ambient, detail, false);
  lampFaces.mesh(lampMat, detail, false);
  const glowTexture = shadow.cloneNode(false) as HTMLCanvasElement;
  const lampContext = glowTexture.getContext("2d")!;
  const glow = lampContext.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, "rgba(255,215,145,.76)");
  glow.addColorStop(0.6, "rgba(255,178,93,.30)");
  glow.addColorStop(1, "rgba(255,156,65,0)");
  lampContext.fillStyle = glow;
  lampContext.fillRect(0, 0, 64, 64);
  const poolMat = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(glowTexture),
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const lightPools = pools.mesh(poolMat, detail, false);
  const reflection = streetReflection(root, probe, afterDark);
  for (const m of [skyline, shop, ...elevations.map((row) => row.material)])
    reflection.install(m, ".42*glazing", 0.84);
  reflection.install(glass, ".48", 0.55);
  reflection.install(asphalt, "rainFilm*.53", 1.45);
  const tails = new Set<T.MeshStandardMaterial>();
  const headlamps = new Set<T.MeshStandardMaterial>();
  const colors = [0x92201b, 0xcac6bb, 0x17384d, 0x535350];
  for (let i = 0; i < 37; i++) {
    const sports = i % 9 === 6,
      cab = i % 3 === 0 || i % 7 === 4;
    const auto = sports
      ? scaled(car.scene, 4.35, false)
      : scaled(cab ? taxi.scene : kei.scene, cab ? 4.48 : 3.39, false);
    if (!sports) auto.rotation.y = Math.PI;
    const hubs: T.Object3D[] = [];
    axles.push(hubs);
    auto.traverse((obj) => {
      if (obj.name.startsWith("Axle")) hubs.push(obj);
      if (!(obj instanceof T.Mesh)) return;
      obj.castShadow = obj.receiveShadow = true;
      const finish = obj.material as T.MeshPhysicalMaterial;
      if (finish.name === "Tail") tails.add(finish);
      if (finish.name === "Headlight") headlamps.add(finish);
      if (finish.transmission) {
        finish.transmission = 0;
        finish.color.setHex(0x25333d);
        finish.roughness = 0.16;
        finish.metalness = 0.45;
      }
      if (finish.name.includes("Paint")) {
        obj.material = finish.clone();
        obj.material.color.setHex(!sports && cab ? 0xdedfd9 : colors[i % 4]);
        reflection.install(obj.material, ".16", 1.1);
      } else if (/glass|window/i.test(finish.name)) {
        reflection.install(finish, ".59", 0.55);
      }
    });
    const mount = new T.Group();
    const contactPlane = new T.Mesh(
      new T.PlaneGeometry(sports ? 3.2 : 2.65, cab || sports ? 5.95 : 4.61),
      contact,
    );
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = 0.024;
    mount.add(auto, contactPlane);
    moving.push(mount);
    detail.add(mount);
  }
  root.traverse((o) => o.layers.set(1));
  return {
    root,
    profile,
    groundAt(p: T.Vector3) {
      const local = root.worldToLocal(p.clone());
      const d = Math.abs(axis(-local.z) - local.x);
      const t = -local.z;
      const raised = (s: number) => (clear(Math.floor(s), 3.5) ? 1 : 0);
      const curb = (raised(t - 0.2) + 2 * raised(t) + raised(t + 0.2)) * 0.25;
      return (profile(t) + (d > 4.3 && d < 9.8 ? 0.13 * curb : 0)) / 69;
    },
    frame(
      s: number,
      canvas: HTMLCanvasElement,
      seconds: number,
      onFoot: boolean,
      listenerSpeed?: number,
    ) {
      buildings.visible = canvas.dataset.hidePlateau !== "true";
      reflection.enabled.value = Number(buildings.visible);
      wallPhoto.value = Number(canvas.dataset.hideWallPhoto !== "true");
      drawnPhotos = 0;
      submitted = 0;
      afterDark.value = Math.min(
        1,
        night.value + (evening.value - night.value) * (0.36 / 0.23),
      );
      signMat.emissiveIntensity = 0.06 + afterDark.value * 0.86;
      lampMat.emissiveIntensity = afterDark.value * 2;
      if (lightPools) lightPools.visible = afterDark.value > 0;
      poolMat.opacity = afterDark.value * 0.34;
      for (const m of tails) {
        m.emissive.setHex(0xff1505);
        m.emissiveIntensity = 0.13 + afterDark.value * 1.8 + wet.value * 0.45;
      }
      for (const m of headlamps) {
        m.emissive.setHex(0xe2f2ff);
        m.emissiveIntensity = afterDark.value * 2.1 + wet.value * 0.56;
      }
      for (const { obj, mats, palm } of instances) {
        let j = 0;
        for (let i = 0; i < locations.length; i++) {
          if (
            (i % 9 !== 7) === palm &&
            Math.abs(locations[i][1] - s) < (innerWidth < 800 ? 85 : 132)
          )
            obj.setMatrixAt(j++, mats[i]);
        }
        obj.count = j;
        obj.instanceMatrix.needsUpdate = true;
      }
      shrubs.count = 0;
      locations.forEach(([, t], i) => {
        if (
          i % 4 !== 2 &&
          Math.abs(t - s) < 65 &&
          shrubs.count < shrubs.instanceMatrix.count
        )
          shrubs.setMatrixAt(shrubs.count++, beds[i]);
      });
      shrubs.instanceMatrix.needsUpdate = true;
      fruit.frame(s);
      canvas.dataset.pedestrians = String(crowd(s, seconds));
      canvas.dataset.marketItems = String(fruit.count());

      // Only opt-in listeners need world-space emitter positions.
      const sources = listenerSpeed === undefined ? undefined : (sound ??= districtSounds(detail));
      sources?.begin(s, onFoot, listenerSpeed ?? 0);
      moving.forEach((m, i) => {
        // More than a car length between vehicles even at the tightest spacing.
        const leading = i >= 35;
        const t = leading
          ? onFoot
            ? T.MathUtils.euclideanModulo(
                seconds * 7.4 + 78 + (i - 35) * 44,
                792,
              )
            : s + 23 + (i - 35) * 22 + 5 * Math.sin(s / 49 + i)
          : T.MathUtils.euclideanModulo(
              i * (792 / 35) +
                101 +
                5.5 * Math.sin(i * 941) -
                seconds * (24 / 3.6),
              792,
            ) - 8;
        for (const hub of axles[i]) hub.rotation.x = (leading ? -t : t) / 0.322;
        m.visible = Math.abs(t - s) < (innerWidth < 790 ? 61 : 85) && t < 690;
        m.position.set(
          axis(t) + (leading ? -1.89 : 1.83),
          profile(t) + 0.017,
          -t,
        );
        m.rotation.order = "YXZ";
        m.rotation.set(
          (leading ? -1 : 1) * Math.atan((profile(t + 2) - profile(t - 2)) / 4),
          (leading ? Math.PI : 0) + Math.atan((axis(t - 2) - axis(t + 2)) / 4),
          0,
        );
        sources?.add(i, m, leading);
      });
      return sources?.passing;
    },
    report(canvas: HTMLCanvasElement) {
      canvas.dataset.plateauTriangles = String(submitted);
      canvas.dataset.photoWalls = String(drawnPhotos);
      canvas.dataset.totalPhotoWalls = String(surveyed);
      canvas.dataset.plateauFeatures = String(uniqueBuildings);
    },
    dispose() {
      root.removeFromParent();
      const mats = new Set<T.Material>(),
        geo = new Set<T.BufferGeometry>(),
        maps = new Set(textures.values());
      root.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.LineSegments) {
          geo.add(o.geometry);
          for (const m of [o.material].flat()) mats.add(m);
          if (o instanceof T.InstancedMesh) o.dispose();
        }
      });
      mats.forEach((m) => {
        Object.values(m).forEach((v) => {
          if (v instanceof T.Texture) maps.add(v);
        });
        m.dispose();
      });
      maps.forEach((m) => m.dispose());
      geo.forEach((g) => g.dispose());
    },
  };
}
