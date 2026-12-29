// Three culls a whole InstancedMesh at once. Our dynamic street batches span
// both sides of the camera. Compact them for a frame without modifying the
// simulation (including the per-person row of facial / walking morph weights).
import * as T from "three";

type Batch = ReturnType<typeof staging>;
function staging(mesh: T.InstancedMesh) {
  const size = mesh.instanceMatrix.count;
  // Explicit opt-in for a per-instance stream on private geometry.
  // Shared geometries and attributes with divisors > 1 cannot be
  // compacted in place for two different views.
  const field =
    mesh.userData.instanceField &&
    mesh.geometry.getAttribute(mesh.userData.instanceField);
  const extra =
    field instanceof T.InstancedBufferAttribute &&
    field.meshPerAttribute === 1 &&
    field.count >= size
      ? { attribute: field, copy: field.array.slice() as typeof field.array }
      : undefined;
  const saved = {
    mesh,
    count: mesh.count,
    casts: mesh.castShadow,
    eye: 0,
    depth: 0,
    extra,
    matrices: new Float32Array(16 * size) as Float32Array,
    colors: new Float32Array(3 * size) as Float32Array,
    poses: new Float32Array(0) as Float32Array,
    flags: new Uint8Array(size),
    before: mesh.onBeforeShadow,
    after: mesh.onAfterShadow,
    forLight: (...args: Parameters<T.InstancedMesh["onBeforeShadow"]>) => {
      if (mesh.userData.castRange) saved.before.apply(mesh, args);
      mesh.count = saved.depth;
    },
    forEye: (...args: Parameters<T.InstancedMesh["onAfterShadow"]>) => {
      if (mesh.userData.castRange) saved.after.apply(mesh, args);
      mesh.count = saved.eye;
    },
  };
  return saved;
}

function exchange(b: Batch) {
  const mesh = b.mesh;
  const a = mesh.instanceMatrix;
  [a.array, b.matrices] = [b.matrices, a.array as Float32Array];
  a.needsUpdate = true;
  const c = mesh.instanceColor;
  if (c) {
    [c.array, b.colors] = [b.colors, c.array as Float32Array];
    c.needsUpdate = true;
  }
  if (b.extra) {
    const { attribute } = b.extra;
    [attribute.array, b.extra.copy] = [b.extra.copy, attribute.array];
    attribute.needsUpdate = true;
  }
  const t = mesh.morphTexture;
  if (t) {
    const image = t.image as unknown as { data: Float32Array };
    [image.data, b.poses] = [b.poses, image.data];
    t.needsUpdate = true;
  }
}

export function instanceView() {
  const buffers = new WeakMap<T.InstancedMesh, Batch>();
  const active: Batch[] = [];
  // Three r180 prepares the program, attributes and shadow material even
  // for count=0. Only suppress a leaf known to be empty in BOTH passes.
  // The same object may be repopulated on the very next seek or redraw.
  const empty: T.InstancedMesh[] = [];
  function omit(mesh: T.InstancedMesh) {
    if (mesh.children.length) return;
    mesh.visible = false;
    empty.push(mesh);
  }
  const cameraVolume = new T.Frustum(),
    matrix = new T.Matrix4(),
    bound = new T.Sphere();
  // Called from Scene.onBeforeRender, after Three updated world matrices.
  function start(
    scene: T.Scene,
    camera: T.Camera,
    source: T.DirectionalLight | T.SpotLight,
    height = Infinity,
  ) {
    const view = camera.matrixWorldInverse.elements;
    const focal = height * camera.projectionMatrix.elements[5] * 0.5;
    const perspective = camera.projectionMatrix.elements[11] === -1;
    cameraVolume.setFromProjectionMatrix(
      matrix.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    if (source.castShadow) source.shadow.updateMatrices(source);
    const lightVolume = source.shadow.getFrustum();
    scene.traverseVisible((mesh) => {
      if (mesh.userData.terrainView && mesh.layers.test(camera.layers)) {
        mesh.userData.terrainView(cameraVolume);
        return;
      }
      const select = mesh.userData.buildingView ?? mesh.userData.canopyView;
      if (select && mesh.layers.test(camera.layers)) {
        select(
          cameraVolume,
          source.castShadow && mesh.castShadow ? lightVolume : undefined,
          camera.matrixWorld.elements[12],
          camera.matrixWorld.elements[14],
          focal,
        );
        return;
      }
      if (
        !(mesh instanceof T.InstancedMesh) ||
        mesh.frustumCulled ||
        !mesh.layers.test(camera.layers) ||
        (!mesh.userData.castRange &&
          (mesh.onBeforeShadow !== T.Object3D.prototype.onBeforeShadow ||
            mesh.onAfterShadow !== T.Object3D.prototype.onAfterShadow))
      )
        return;
      if (mesh.count === 0) return omit(mesh);
      const g = mesh.geometry;
      if ((g.index?.count ?? g.attributes.position.count) * mesh.count < 1500)
        return;
      if (!g.boundingSphere) g.computeBoundingSphere();
      let b = buffers.get(mesh);
      if (!b) {
        b = staging(mesh);
        buffers.set(mesh, b);
      }
      const shadow = source.castShadow && mesh.castShadow;
      let diameter = 0,
        both = 0,
        eyeOnly = 0,
        lightOnly = 0;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        bound
          .copy(g.boundingSphere!)
          .applyMatrix4(matrix)
          .applyMatrix4(mesh.matrixWorld);
        bound.radius += 0.003; // tolerance for moving foliage
        const bits =
          +cameraVolume.intersectsSphere(bound) +
          (shadow && lightVolume.intersectsSphere(bound) ? 2 : 0);
        if (bits & 1 && mesh.userData.projectedSize) {
          const { x, y, z } = bound.center;
          const depth = -(view[2] * x + view[6] * y + view[10] * z + view[14]);
          const radius = bound.radius;
          // The nearest point of the bounding sphere is conservative at
          // the near plane. Measure in actual framebuffer pixels.
          const pixels =
            (2 * focal * radius) /
            (perspective ? Math.max(0.00001, depth - radius) : 1);
          diameter = Math.max(diameter, pixels);
        }
        b.flags[i] = bits;
        if (bits === 3) both++;
        else if (bits === 1) eyeOnly++;
        else if (bits === 2) lightOnly++;
      }
      if (both + eyeOnly + lightOnly === 0) return omit(mesh);
      mesh.userData.projectedSize?.(diameter);
      if (both === mesh.count || (!shadow && eyeOnly === mesh.count)) return;
      b.count = mesh.count;
      b.casts = mesh.castShadow;
      active.push(b);
      // Three uploads one set of instance data for both passes. The smaller
      // pass uses a prefix. The other draws the union, losing no offscreen
      // casters. Keep each class stable to prevent depth ties from flickering.
      const eyeFirst = eyeOnly <= lightOnly;
      const union = both + eyeOnly + lightOnly;
      b.eye = eyeFirst ? both + eyeOnly : union;
      b.depth = eyeFirst ? union : both + lightOnly;
      mesh.castShadow = !!(both + lightOnly);
      mesh.onBeforeShadow = b.forLight;
      mesh.onAfterShadow = b.forEye;
      let common = 0,
        eye = both + (eyeFirst ? 0 : lightOnly),
        light = both + (eyeFirst ? eyeOnly : 0);
      const morph = mesh.morphTexture?.image as
        { width: number; data: Float32Array } | undefined;
      if (morph && b.poses.length !== morph.data.length)
        b.poses = new Float32Array(morph.data.length);
      for (let i = 0; i < b.count; i++) {
        const bits = b.flags[i];
        if (!bits) continue;
        const out = bits === 3 ? common++ : bits === 1 ? eye++ : light++;
        for (let j = 0; j < 16; j++)
          b.matrices[out * 16 + j] = mesh.instanceMatrix.array[i * 16 + j];
        if (mesh.instanceColor)
          for (let j = 0; j < 3; j++)
            b.colors[out * 3 + j] = mesh.instanceColor.array[i * 3 + j];
        if (b.extra) {
          const { attribute, copy } = b.extra;
          const w = attribute.itemSize;
          for (let j = 0; j < w; j++)
            copy[out * w + j] = attribute.array[i * w + j];
        }
        if (morph)
          for (let j = 0; j < morph.width; j++)
            b.poses[out * morph.width + j] = morph.data[i * morph.width + j];
      }
      exchange(b);
      mesh.count = b.eye;
    });
  }
  function restore() {
    for (const b of active) {
      const mesh = b.mesh;
      exchange(b);
      mesh.count = b.count;
      mesh.castShadow = b.casts;
      mesh.onBeforeShadow = b.before;
      mesh.onAfterShadow = b.after;
    }
    active.length = 0;
    for (const mesh of empty) mesh.visible = true;
    empty.length = 0;
  }
  return { start, restore };
}
