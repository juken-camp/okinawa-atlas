import * as T from "three";

// Four decimated, fully clothed MakeHuman characters. Positions are in
// 0.1 mm units; UV seams have been split during export in scripts/walkers.py.
const frames = 12;
const smooth = T.MathUtils.smoothstep;
function foot(q: number) {
  const swing = q < 0.5 ? 0 : Math.sin((q - 0.5) * Math.PI * 2);
  const z = 0.285 * (q < 0.5 ? 1 - q * 4 : -Math.cos((q - 0.5) * Math.PI * 2));
  return { z, lift: 0.107 * swing * swing };
}
function mesh(
  bytes: DataView,
  start: number,
  map: T.Texture,
  female: boolean,
  group: T.Group,
) {
  const n = bytes.getUint32(start, true),
    count = bytes.getUint32(start + 4, true);
  const g = new T.BufferGeometry();
  const at = start + 8,
    end = at + n * 12;
  const base = new Float32Array(n * 3),
    uv = new Float32Array(n * 2),
    arm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const off = at + i * 12;
    for (let j = 0; j < 3; j++)
      base[i * 3 + j] = bytes.getInt16(off + 2 * j, true) / 10000;
    uv[2 * i] = bytes.getUint16(off + 6, true) / 65536;
    uv[2 * i + 1] = 1 - bytes.getUint16(off + 8, true) / 65536;
    arm[i] = bytes.getUint8(off + 10) / 255;
  }
  g.setIndex(
    new T.BufferAttribute(new Uint16Array(bytes.buffer, end, count), 1),
  );
  g.setAttribute("uv", new T.BufferAttribute(uv, 2));
  g.setAttribute("position", new T.BufferAttribute(base, 3));
  g.computeVertexNormals();
  // Solve a two-link leg in the sagittal plane. Blend joint motion over
  // a short distance to deform the clothes too. The opposite arm leads.
  const hip = female ? 0.85 : 0.92,
    ankle = 0.085,
    shin = (hip - ankle) * 0.5;
  g.morphAttributes.position = Array.from({ length: frames }, (_, frame) => {
    const xyz = base.slice();
    const turn = Math.cos((frame * Math.PI * 2) / frames);
    const lean = Math.sin((frame * Math.PI * 2) / frames);
    const bob = -0.026 - 0.022 * Math.cos((frame * Math.PI * 4) / frames);
    for (const side of [-1, 1]) {
      const q = (frame / frames + (side < 0 ? 0.5 : 0)) % 1;
      const { z: stride, lift } = foot(q);
      const kneeZ =
        stride * 0.5 +
        Math.sqrt(
          Math.max(
            0,
            shin ** 2 - ((hip + bob - ankle - lift) ** 2 + stride ** 2) * 0.25,
          ),
        );
      for (let i = 0; i < n; i++) {
        const j = i * 3,
          x = base[j],
          y = base[j + 1],
          z = base[j + 2];
        if ((x < 0 ? -1 : 1) !== side) continue;
        const leg = (1 - smooth(y, hip - 0.1, hip + 0.055)) * (1 - arm[i]);
        const lower = Math.min(1, Math.max(0, (hip - y - shin) / shin));
        const reach = Math.max(0, Math.min(1, (hip - y) / (2 * shin)));
        const k = Math.min(1, Math.max(0, (hip - y) / shin)) - lower;
        const swing = arm[i] * stride,
          turnWeight =
            smooth(y, hip - 0.06, hip + 0.45) *
            (1 - 0.78 * smooth(y, hip + 0.48, hip + 0.75));
        xyz[j] +=
          z * 0.097 * turn * turnWeight +
          // Weight transfers onto the planted leg. Keep both soles anchored.
          0.027 *
            lean *
            smooth(y, ankle, hip) *
            (1 - 0.44 * smooth(y, hip, hip + 0.68));
        xyz[j + 1] +=
          T.MathUtils.lerp(bob, lift, reach * leg) + swing * swing * 0.46;
        xyz[j + 2] +=
          (k * kneeZ + lower * stride) * leg -
          swing * Math.max(0, hip + 0.42 - y) * 1.13 -
          x * turn * 0.097 * turnWeight;
      }
    }
    return new T.BufferAttribute(xyz, 3);
  });
  const material = new T.MeshStandardMaterial({
    map,
    alphaTest: 0.38,
    side: T.DoubleSide,
    roughness: 0.86,
  });
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <color_fragment>",
      `
   // Only tint the clothes, preserving skin, eyes and footwear.
   #ifdef USE_INSTANCING_COLOR
    if(vMapUv.x>.50&&vMapUv.x<.875&&vMapUv.y>.25)diffuseColor.rgb*=vColor.rgb;
   #endif
  `,
    );
  };
  const actor = new T.Mesh(g, material);
  const inst = new T.InstancedMesh(g, material, 24);
  group.add(inst);
  inst.frustumCulled = false;
  inst.castShadow = inst.receiveShadow = true;
  inst.setMorphAt(0, actor);
  inst.setColorAt(0, new T.Color());
  inst.count = 0;
  return { inst, actor, end: end + 2 * count };
}
export function pedestrians(
  group: T.Group,
  axis: (s: number) => number,
  ground: (s: number) => number,
  clear: (s: number, d: number) => boolean,
  shadow: T.MeshBasicMaterial,
  data: ArrayBuffer,
  maps: T.Texture[],
) {
  const bytes = new DataView(data);
  let start = 0;
  const actors = maps.map((map, i) => {
    const model = mesh(bytes, start, map, i % 2 === 1, group);
    start = model.end;
    return model;
  });
  if (start !== data.byteLength) throw Error("Unexpected character data");
  const shade = shadow.clone();
  shade.opacity = 0.39;
  const feet = new T.InstancedMesh(
    new T.PlaneGeometry(0.38, 0.55).rotateX(-Math.PI / 2),
    shade,
    100,
  );
  feet.frustumCulled = false;
  group.add(feet);
  const matrix = new T.Matrix4(),
    scale = new T.Vector3(),
    origin = new T.Vector3(),
    footMatrix = new T.Matrix4();
  const colors = [
    0xfff6ee, 0xa4c3d0, 0xf3b499, 0x7a8981, 0xe4b4cb, 0xb8c0f1,
  ].map((i) => new T.Color(i));
  return (
    station: number,
    seconds: number,
    place?: (
      s: number,
      side: number,
      dir: number,
      id: number,
    ) => { x: number; y: number; z: number; yaw: number } | undefined,
  ) => {
    for (const { inst } of actors) inst.count = 0;
    feet.count = 0;
    for (let i = 0; i < 140; i++) {
      const side = i % 2 ? 1 : -1,
        dir = i % 4 < 2 ? 1 : -1;
      const travelled =
        seconds * (30 / 3.6) * (0.13 + 0.028 * Math.sin(i * 561));
      let s =
        T.MathUtils.euclideanModulo(
          11.1 * Math.floor(i / 2) + Math.cos(i * 57) * 3.55 + dir * travelled,
          777,
        ) - 49;
      if (place) s += 777 * Math.round((station - s) / 777);
      if (Math.abs(s - station) > (innerWidth < 800 ? 46 : 66)) continue;
      const { inst, actor } = actors[(i + Math.floor(i / 7)) % actors.length];
      const pos = place?.(s, side, dir, i);
      if (place && !pos) continue;
      const u = side * (dir === 1 ? 6.46 : 7.32);
      const x = pos?.x ?? axis(s) + u,
        y = pos?.y ?? ground(s) + (clear(Math.floor(s), 3.5) ? 0.14 : 0.008);
      const h = 1 + 0.052 * Math.sin(i * 12.75);
      matrix
        .makeRotationY(
          pos?.yaw ??
            (dir === 1 ? Math.PI : 0) +
              Math.atan((axis(s - 1) - axis(s + 1)) * 0.5),
        )
        .scale(scale.set(h * (1 + 0.072 * Math.sin(i * 4.33)), h, h))
        .setPosition(x, y, pos?.z ?? -s);
      const phase =
          frames *
          T.MathUtils.euclideanModulo(travelled / (1.14 * h) + i * 0.127, 1),
        a = Math.floor(phase);
      const morph = actor.morphTargetInfluences!;
      morph.fill(0);
      morph[a] = 1 - (phase - a);
      morph[(a + 1) % frames] = phase - a;
      inst.setMorphAt(inst.count, actor);
      inst.setColorAt(inst.count, colors[i % colors.length]);
      inst.setMatrixAt(inst.count++, matrix);
      for (const d of [-1, 1]) {
        const { z, lift } = foot((phase / frames + (d < 0 ? 0.5 : 0)) % 1);
        origin.set(d * 0.095, 0, z + 0.078).applyMatrix4(matrix);
        origin.y = pos
          ? y + 0.021
          : ground(-origin.z) +
            (clear(Math.floor(-origin.z), 3.5) ? 0.149 : 0.019);
        feet.setMatrixAt(
          feet.count++,
          footMatrix
            .copy(matrix)
            .scale(scale.setScalar(1 - 5 * lift))
            .setPosition(origin),
        );
      }
    }
    for (const { inst } of actors) {
      inst.instanceMatrix.needsUpdate = true;
      inst.instanceColor!.needsUpdate = true;
      inst.morphTexture!.needsUpdate = true;
    }
    feet.instanceMatrix.needsUpdate = true;
    return feet.count / 2;
  };
}
