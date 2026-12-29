import * as T from "three";

// Locations are derived from the visible GLB in its normalised, 1 m model
// space. Material names can cover more than one object (e.g. the taxi roof
// sign and the four lamps). Restrict the pair to the outside lenses.
type Kind = "street" | "head" | "tail";
export function lensPosition(
  mesh: T.BufferGeometry,
  base: T.Matrix4,
  kind: Kind,
) {
  const position = mesh.getAttribute("position");
  if (!position?.count) return;
  const temp = new T.Vector3();
  const read = (i: number) =>
    temp.fromBufferAttribute(position, i).applyMatrix4(base);
  const bounds = new T.Box3();
  for (let i = 0; i < position.count; i++) bounds.expandByPoint(read(i));
  if (kind === "street") return bounds.getCenter(temp).setY(bounds.min.y);
  const head = kind === "head";
  const side = new T.Box3();
  for (let i = 0; i < position.count; i++) {
    const q = read(i);
    if (
      q.x > 0.16 &&
      q.y < 0.72 &&
      (head ? q.z < bounds.min.z + 0.04 : q.z > bounds.max.z - 0.04)
    )
      side.expandByPoint(q);
  }
  if (side.isEmpty()) return;
  return side.getCenter(temp).setZ(head ? bounds.min.z : bounds.max.z);
}

const lenses = new WeakMap<
  T.Object3D,
  { kind: Kind; lens: T.Vector3; inverse: T.Matrix4 }
>();

export function registerLens(
  inst: T.InstancedMesh,
  base: T.Matrix4,
  material: string,
) {
  const kind =
    material === "LED panel"
      ? "street"
      : material === "Headlight"
        ? "head"
        : material === "Tail"
          ? "tail"
          : undefined;
  if (!kind) return;
  const lens = lensPosition(inst.geometry, base, kind);
  if (lens) lenses.set(inst, { kind, lens, inverse: base.clone().invert() });
}

// Do not change the number of selected light sources on every bend, and
// fade the last pair through zero before another fitting takes its place.
export function poolWeight(distance: number, next: number) {
  if (!Number.isFinite(distance)) return 0;
  const edge = 1 - T.MathUtils.smoothstep(distance, 24, 49);
  const transition = Number.isFinite(next)
    ? T.MathUtils.smoothstep(next - distance, 0, 6)
    : 1;
  return edge * transition;
}

function halos() {
  const max = 120;
  const geometry = new T.BufferGeometry();
  const pos = new T.Float32BufferAttribute(new Float32Array(3 * max), 3);
  const info = new T.Float32BufferAttribute(new Float32Array(4 * max), 4);
  pos.setUsage(T.DynamicDrawUsage);
  info.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute("position", pos);
  geometry.setAttribute("power", info);
  const size = { value: 1 };
  const material = new T.ShaderMaterial({
    uniforms: { pixels: size },
    vertexShader: `
    uniform float pixels;
    attribute vec4 power;
    varying vec3 hue;
    void main(){
      vec4 eye=modelViewMatrix*vec4(position,1.);
      float metres=max(.2,-eye.z*69.);
      float diameter=power.w*pixels*projectionMatrix[1][1]/metres;
      // The image of a luminous point is never a large opaque disc.
      gl_PointSize=clamp(9.+diameter,9.,min(92.,pixels*.155));
      hue=power.rgb*(1.-smoothstep(49.,109.,metres));
      gl_Position=projectionMatrix*eye;
    }
  `,
    fragmentShader: `
   varying vec3 hue;
   void main(){
     vec2 p=2.*gl_PointCoord-1.;
     float q=dot(p,p);
     float falloff=exp(-q*105.)+.38*exp(-q*20.)+.096*exp(-q*4.);
     gl_FragColor=vec4(hue,falloff*(1.-smoothstep(.66,1.,q)));
     #include <colorspace_fragment>
   }
  `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
  });
  const points = new T.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 11;
  const view = new T.Vector2();
  points.onBeforeRender = (r) => {
    size.value = r.getDrawingBufferSize(view).y;
  };
  let n = 0;
  function submit(
    point: T.Vector3,
    tint: T.Color,
    power: number,
    radius: number,
  ) {
    if (n >= max || power < 0.005) return;
    pos.setXYZ(n, point.x, point.y, point.z);
    info.setXYZW(n++, tint.r * power, tint.g * power, tint.b * power, radius);
  }
  function flush() {
    points.visible = n > 0;
    geometry.setDrawRange(0, n);
    if (n) {
      pos.needsUpdate = true;
      info.needsUpdate = true;
    }
    const count = n;
    n = 0;
    return count;
  }
  function dispose() {
    geometry.dispose();
    material.dispose();
  }
  return { points, submit, flush, dispose };
}

// Local positions in the same group as the display panels. Weak ownership
// lets neighbourhood retiling dispose all the emitters with the mesh.
type Panel = { at: T.Vector3; axis: T.Vector3 };
const displays = new WeakMap<T.Object3D, Panel[]>();
export function registerDisplays(mesh: T.Object3D, panels: Panel[]) {
  if (panels.length) displays.set(mesh, panels);
}
type Lamp = {
  at: T.Vector3;
  distance: number;
  tint: T.Color;
  axis: T.Vector3;
  display: boolean;
};
const M = 69;
const warm = new T.Color(0xffd392),
  white = new T.Color(0xe9f4ff),
  red = new T.Color(0xff3523);
export function nightLights(scene: T.Scene) {
  const halosLayer = halos();
  // Reuse two light slots even when street lamps and displays coexist.
  // Their irradiance is evaluated by the existing PBR material of each
  // receiving surface. No projection onto UI, terrain map or sky.
  const fixtures = Array.from(
    { length: 2 },
    () => new T.SpotLight(0xffe1b6, 0, 22 / M, 1.13, 0.82, 2),
  );
  const layers = new T.Group();
  layers.add(...fixtures, ...fixtures.map((m) => m.target), halosLayer.points);
  layers.visible = false;
  const matrix = new T.Matrix4(),
    p = new T.Vector3(),
    ray = new T.Vector3(),
    dir = new T.Vector3();
  const sources: Lamp[] = [];
  function update(cam: T.Camera, strength: number, high: number) {
    layers.visible = strength > 0;
    if (!layers.visible) return { lamps: 0, halos: 0 };
    const intensity = strength * (1 - T.MathUtils.smoothstep(high, 0.26, 0.8));
    let count = 0;
    const slot = () =>
      (sources[count++] ??= {
        at: new T.Vector3(),
        distance: 0,
        tint: new T.Color(),
        axis: new T.Vector3(),
        display: false,
      });
    scene.traverseVisible((obj) => {
      const panels = displays.get(obj);
      if (panels) {
        obj.updateWorldMatrix(true, false);
        for (const { at, axis } of panels) {
          p.copy(at).applyMatrix4(obj.matrixWorld);
          // The source covers only a small patch in front of the glass.
          // Prefer street lamps beyond ~14m. Fade by the same metric used
          // for the handover to avoid changing the shader on each turn.
          const d = p.distanceTo(cam.position) * M * 3.15 + 3;
          if (d >= 55) continue;
          const lamp = slot();
          lamp.distance = d;
          lamp.display = true;
          lamp.axis.copy(axis).transformDirection(obj.matrixWorld);
          lamp.at.copy(p);
          lamp.tint.setHex(0xc9e7ff);
        }
        return;
      }
      const light = lenses.get(obj);
      if (!light) return;
      const inst = obj as T.InstancedMesh;
      if (inst.count === 0) return;
      const { lens, kind, inverse } = light;
      obj.updateWorldMatrix(true, false);
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, matrix);
        matrix.multiply(inverse).premultiply(obj.matrixWorld);
        p.copy(lens).applyMatrix4(matrix);
        const distance = p.distanceTo(cam.position) * M;
        if (distance > 109) continue;
        if (kind === "street") {
          const bulb = slot();
          bulb.display = false;
          bulb.axis.set(0, -1, 0);
          bulb.at.copy(p);
          bulb.distance = distance;
          // LED and older warmer fittings, deterministic at the fixture.
          const hue = 0.5 + 0.5 * Math.sin(p.x * 180 + p.z * 79);
          bulb.tint.copy(warm).lerp(white, hue * 0.84);
          p.y -= 0.075 / M;
          const below = T.MathUtils.smoothstep(
            cam.position.y - p.y,
            -0.01,
            0.026,
          );
          halosLayer.submit(p, bulb.tint, intensity * (1 - below) * 0.87, 1.43);
        } else {
          const head = kind === "head",
            sign = head ? -1 : 1;
          dir.set(0, 0, sign).transformDirection(matrix);
          for (const s of [-1, 1]) {
            p.copy(lens);
            p.x *= s;
            p.applyMatrix4(matrix).addScaledVector(dir, 0.055 / M);
            const facing = dir.dot(ray.subVectors(cam.position, p).normalize());
            const power =
              intensity * T.MathUtils.smoothstep(facing, 0.54, 0.995);
            halosLayer.submit(
              p,
              head ? white : red,
              power * (head ? 0.81 : 0.48),
              head ? 0.75 : 0.47,
            );
          }
        }
      }
    });
    sources.length = count;
    sources.sort((a, b) => a.distance - b.distance);
    let on = 0;
    for (const [i, spot] of fixtures.entries()) {
      const source = sources[i];
      const factor = source
        ? poolWeight(
            source.distance,
            sources[fixtures.length]?.distance ?? Infinity,
          ) * intensity
        : 0;
      spot.intensity = 0;
      if (!factor) continue;
      on++;
      const screen = source.display;
      // The r180 distance denominator bottoms out at .01 (6.9 m
      // in this scene). A cabinet is inside that radius for its whole
      // throw. Calibrate the finite-range pool in this scale.
      spot.intensity = (screen ? 0.0132 : 0.035) * factor;
      spot.distance = (screen ? 3.9 : 22) / M;
      spot.angle = screen ? 0.948 : 1.13;
      spot.position.copy(source.at);
      if (!screen) spot.position.y -= 0.05 / M;
      spot.target.position
        .copy(spot.position)
        .addScaledVector(source.axis, 2 / M);
      spot.color.copy(source.tint);
    }
    return { lamps: on, halos: halosLayer.flush() };
  }
  return {
    start() {
      scene.add(layers);
    },
    update,
    dispose() {
      layers.removeFromParent();
      halosLayer.dispose();
      for (const spot of fixtures) spot.dispose();
    },
  };
}
