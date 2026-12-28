import Martini from "@mapbox/martini";
import * as T from "three";
import { distantView } from "./distant-view.ts";
import { streetImage } from "./drive-assets.ts";

type Height = (x: number, z: number) => number;
type Layers = Map<number, Uint16Array>;
const span = 128;
const code = (i: number, j: number) => i * 4096 + j;

// Projected coordinates match project() and the land colour masks.
// Half-metre elevation bins, plus fractions of 10 m land-cover classes.
export function readLandscape(buffer: ArrayBuffer, area: number): Layers {
  const a = new Uint16Array(buffer);
  const n = a[3];
  if (
    a[0] !== 0x4b4f ||
    a[1] !== 0x3148 ||
    a[2] !== area ||
    !n ||
    n > 128 ||
    a.length !== 4 + n * (2 + span * span)
  )
    throw Error("遠景データを確認できません");
  const tiles: Layers = new Map();
  let t = 4;
  for (let k = 0; k < n; k++) {
    const x = a[t++],
      z = a[t++];
    const key = code(x, z);
    if (x >= 4096 || z >= 4096 || tiles.has(key))
      throw Error("遠景区画を確認できません");
    tiles.set(key, a.subarray(t, t + span * span));
    t += span * span;
  }
  return tiles;
}
export function landscapeCell(tiles: Layers, x: number, z: number) {
  const i = (x >> 7) + 3504,
    j = (z >> 7) + 1736;
  return tiles.get(code(i, j))?.[(x & 127) + 128 * (z & 127)];
}

const earthRadius = 6371000;
export function dropMetres(metres: number) {
  return (metres * metres) / (2 * earthRadius);
}

// A locally accurate lattice from the DEM and progressively wider samples in
// the distance. The same coordinates are used in each direction. Place
// changes of spacing on dyadic boundaries of Martini's triangulation.
const edge = 128;
const side = 2 * edge + 1;
const axis = Int16Array.from({ length: side }, (_, i) => {
  const a = Math.abs(i - edge);
  const metres =
    a <= 64
      ? a
      : a <= 96
        ? 64 + (a - 64) * 3
        : a <= 112
          ? 160 + (a - 96) * 6
          : 256 + (a - 112) * 14;
  return Math.sign(i - edge) * metres;
});
const target = 14800;
const size = side * side;
let triangulator: Martini | undefined;

// Heights are in metres for the simplifier. Centre on a world grid so
// looking around, switching vehicles or stepping forward never swims the DEM.
// Only the far mesh is affected; the 69 m scene scale and local slopes stay put.
export function reliefMesh() {
  const g = new T.BufferGeometry();
  const p = new T.BufferAttribute(new Float32Array(target * 3), 3);
  const idx = new T.BufferAttribute(new Uint16Array(target * 3), 1);
  const colors = new T.BufferAttribute(new Uint8Array(target * 3), 3, true);
  const floor = new T.BufferAttribute(new Float32Array(target), 1);
  const normal = new T.BufferAttribute(new Float32Array(target * 3), 3);
  g.setAttribute("position", p);
  g.setAttribute("normal", normal);
  g.setAttribute("biome", colors);
  g.setAttribute("floorHeight", floor);
  g.setIndex(idx);
  const view = distantView(g, true);
  let lastX = Infinity,
    lastZ = Infinity,
    lastData: Layers | undefined;
  let measured = 0;
  const heights = new Float32Array(size);
  const land = new Uint16Array(size);
  const snap = (t: number) => Math.round(t / 16) * 16;
  function rebuild(x: number, z: number, coarse: Height, data?: Layers) {
    const cx = snap(x),
      cz = snap(z);
    if (cx === lastX && cz === lastZ && lastData === data) return;
    lastX = cx;
    lastZ = cz;
    lastData = data;
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        const k = j * side + i;
        const x = cx + axis[i],
          z = cz + axis[j];
        const c = data && landscapeCell(data, x, z);
        const valid = c !== undefined && (c & 2047) !== 2047;
        const h = valid ? (c & 2047) * 0.5 : coarse(x + 0.5, z + 0.5) * 69;
        const v = (land[k] = c ?? (h <= 0.01 ? 4095 : 2047));
        // Relief above the soil is illustrative, not a surveyed tree height.
        heights[k] = h + ((v >> 12) & 3) * 2.2;
      }
    const rtin = (triangulator ??= new Martini(side));
    const tile = rtin.createTile(heights);
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        const k = j * side + i;
        const d = Math.max(0, Math.abs(axis[i]) - 8, Math.abs(axis[j]) - 8);
        const error = tile.errors[k] / (1.05 + 0.082 * d);
        // Retain enough samples for flat coastal shelves and land cover,
        // even when height alone would merge them with a single sea triangle.
        tile.errors[k] = !(i % 8 || j % 8) ? 90 : error;
      }
    // Propagate the weighted errors back up both halves of each diamond
    // before splitting. Recalculate over a flat field to leave the local
    // weights intact. Without this step, steep ridgelines can open cracks.
    tile.terrain = new Float32Array(size);
    tile.update();
    let bound = 1;
    let mesh = tile.getMesh(bound);
    while (
      (mesh.triangles.length > target * 3 ||
        mesh.vertices.length > 2 * target) &&
      bound < 64
    ) {
      bound *= 1.43;
      mesh = tile.getMesh(bound);
    }
    const { vertices, triangles } = mesh;
    if (triangles.length > idx.count || vertices.length > p.count * 2) {
      g.setDrawRange(0, 0);
      view.rebuild(0);
      return;
    }
    measured = 0;
    for (let k = 0; k < vertices.length / 2; k++) {
      const i = vertices[2 * k],
        j = vertices[2 * k + 1],
        off = i + j * side;
      const c = land[off];
      if ((c & 2047) !== 2047) measured++;
      p.setXYZ(k, cx + axis[i] + 0.5, heights[off] / 69, cz + axis[j] + 0.5);
      // Keep the surveyed upper slopes but meet the same coarse surface as
      // the close-up geometry in the narrow transition around the viewer.
      floor.setX(
        k,
        Math.max(Math.abs(axis[i]), Math.abs(axis[j])) <= 20
          ? coarse(cx + axis[i] + 0.5, cz + axis[j] + 0.5)
          : heights[off] / 69,
      );
      colors.setXYZ(k, ((c >> 12) & 3) / 3, ((c >> 14) & 3) / 3, (c >> 11) & 1);
      const l = Math.max(0, i - 1),
        r = Math.min(side - 1, i + 1),
        u = Math.max(0, j - 1),
        b = Math.min(side - 1, j + 1);
      const nx =
        (heights[l + j * side] - heights[r + j * side]) /
        (69 * (axis[r] - axis[l]));
      const nz =
        (heights[i + u * side] - heights[i + b * side]) /
        (69 * (axis[b] - axis[u]));
      normal.setXYZ(k, nx, 1, nz);
    }
    idx.array.set(triangles);
    view.rebuild(triangles.length, undefined, cx, cz);
    idx.clearUpdateRanges();
    idx.addUpdateRange(0, triangles.length);
    idx.needsUpdate = true;
    g.setDrawRange(0, triangles.length);
    for (const a of [p, colors, normal, floor]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, (vertices.length / 2) * a.itemSize);
      a.needsUpdate = true;
    }
  }
  return {
    geometry: g,
    select: view.select,
    rebuild,
    get measured() {
      return measured;
    },
  };
}

export function landscape(
  scene: T.Scene,
  area: number,
  height: Height,
  sun: T.DirectionalLight,
  refresh: () => void,
) {
  const surface = reliefMesh();
  const direction = { value: new T.Vector3() };
  const haze = { value: new T.Color() };
  let data: Layers | undefined;
  // The reduced atlas is requested once per trip, never by live coordinates.
  // Do not delay the first frame if only the island-wide fallback is available.
  void fetch("./street/landscape-" + area + ".bin")
    .then(async (r) => {
      if (!r.ok || !r.body) return;
      const raw = await new Response(
        r.body.pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
      data = readLandscape(raw, area);
      refresh();
    })
    .catch(() => {});
  const material = new T.ShaderMaterial({
    uniforms: {
      lit: direction,
      soil: { value: streetImage("street/soil.webp", "#817d6a", refresh) },
      air: haze,
      lightScale: { value: sun.intensity },
      density: { value: 0.25 },
    },
    side: T.DoubleSide,
    vertexShader: `
   attribute vec3 biome;
   attribute float floorHeight;
   varying vec3 region;
   varying vec3 relative,world,slope;
   void main(){
      region=biome;
      slope=normal;
      world=position*69.;
      vec3 q=position-cameraPosition;
      q.y=mix(floorHeight-cameraPosition.y-.008,q.y,smoothstep(4.6,9.4,length(q.xz)));
      // Work in a local tangent plane so far islands drop below the horizon.
      q.y-=dot(q.xz,q.xz)*${dropMetres(69) / 69};
      relative=q;
      gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*q,1.);
      // Match the depth of the street out to ~11 units so a nearby ridge
      // occludes background buildings. Compress only the distant part.
      gl_Position.z=min(gl_Position.z,gl_Position.w*(1.-.000038/(1.+length(q)*.044)));
   }`,
    fragmentShader: `
   uniform sampler2D soil;
   uniform vec3 air,lit;
   uniform float lightScale,density;
   varying vec3 relative,region,world,slope;
   void main(){
     float d=length(relative.xz);
     vec3 n=normalize(slope);
     if(d<3.55)discard;
     if(n.y<0.)n=-n;
     float sea=smoothstep(.28,.74,region.z);
     float trees=smoothstep(.08,.85,region.x);
     float built=smoothstep(.08,.84,region.y);
     vec3 earth=mix(vec3(.189,.197,.119),vec3(.037,.091,.056),trees);
     vec3 land=mix(earth,vec3(.327,.313,.281),built);
     // Warm lateral light and a slightly cooler, occluded foot to a slope.
     float sunFace=max(0.,dot(n,lit)+.33*dot(n.xz,lit.xz));
     // Use the same CC0 soil/leaves as the foreground, sampled in metres.
     // Derivatives across a wrapped UV must not select an unrelated mip.
     vec2 uv=world.xz*.005+world.y*.003;
     vec2 variation=mat2(.67,-.74,.74,.67)*uv*3.15;
     float spot=textureGrad(soil,vec2(.016)+.467*fract(uv),dFdx(uv)*.467,dFdy(uv)*.467).g;
     float detail=textureGrad(soil,vec2(.016,.516)+.467*fract(variation),dFdx(variation)*.467,dFdy(variation)*.467).r;
     float shade=.45+.87*sunFace+clamp((spot-.14)*1.56+(detail-.112)*1.21,-.25,.34)*(.24+.76*trees)*(1.-smoothstep(40.,127.,d));
     vec3 terrain=mix(land*shade,vec3(.037,.19,.235),sea);
     float brightness=lightScale<.3?.021:.35+.65*smoothstep(.44,3.,lightScale);
     terrain*=.052+.915*brightness;
     if(lit.y<.14&&lightScale>1.)terrain*=vec3(1.,.69,.48);
     float scatter=dot(normalize(relative),lit);
     float f=.66*pow(max(scatter,0.),4.);
     float moisture=.0078+.081*max(0.,density-.149);
     float clarity=.934*exp(-moisture*d*(.93+f));
     clarity*=1.-smoothstep(360.,455.,d);
     vec3 mist=air*(.89+.22*f);
     gl_FragColor=vec4(mix(mist,terrain,clarity),1.);
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
   }`,
  });
  const mesh = new T.Mesh(surface.geometry, material);
  mesh.renderOrder = 101;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return (camera: T.Camera, canvas: HTMLCanvasElement) => {
    const p = camera.position;
    surface.rebuild(p.x, p.z, height, data);
    surface.select(camera);
    direction.value.subVectors(sun.position, sun.target.position).normalize();
    if (scene.fog instanceof T.FogExp2) {
      haze.value.copy(scene.fog.color);
      material.uniforms.density.value = scene.fog.density;
    }
    material.uniforms.lightScale.value = sun.intensity;
    const source = String(data?.size ?? 0),
      count = String(surface.measured);
    if (source !== canvas.dataset.distantCells)
      canvas.dataset.distantCells = source;
    if (count !== canvas.dataset.distantSamples)
      canvas.dataset.distantSamples = count;
  };
}
