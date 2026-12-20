import * as T from "three";

// Decorative walkers, in metres. Bake a short loop of articulated poses into
// morph targets once, then choose a pair of poses per instance. The soles
// follow a planted phase, a heel lift and a swinging phase.
type Ring = [number, number, number, number, number];
const tau = Math.PI * 2;
function pose(variant: number, phase: number) {
  const positions: number[] = [],
    indices: number[] = [],
    colors: number[] = [];
  const skin = [0xbd7750, 0xe3af8a, 0xde9a72, 0xb67956, 0xc9875a, 0xe0a379][
    variant
  ];
  const top = [0x25374c, 0xede9df, 0x963c29, 0x527478, 0xddd8cd, 0x181826][
    variant
  ];
  const trousers = [0xdac29f, 0x434252, 0x263042, 0xede3cf, 0x4b6278, 0x948270][
    variant
  ];
  function loft(col: number, ...rings: Ring[]) {
    const slices = 9,
      c = new T.Color(col),
      start = positions.length / 3;
    rings.forEach(([x, y, z, w, r], k) => {
      for (let j = 0; j < slices; j++) {
        const a = (tau * j) / slices;
        positions.push(x + w * Math.sin(a), y, z + r * Math.cos(a));
        const shade =
          k === rings.length - 1
            ? 1
            : k === 0
              ? 0.54
              : 0.92 + 0.07 * Math.cos(a * 3);
        colors.push(c.r * shade, c.g * shade, c.b * shade);
        if (k) {
          const i = start + k * slices + j,
            n = start + k * slices + ((j + 1) % slices);
          indices.push(i - slices, n - slices, i, i, n - slices, n);
        }
      }
    });
  }
  function oval(
    col: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    loft(
      col,
      ...[-1, -0.69, 0, 0.69, 1].map(
        (t) =>
          [
            x,
            y + h * t,
            z,
            w * Math.sqrt(1 - t * t),
            d * Math.sqrt(1 - t * t),
          ] as Ring,
      ),
    );
  }
  const bob = 0.023 * Math.cos(phase * 2),
    waist = 0.902 + bob;
  for (const d of [-1, 1]) {
    const q = (phase / tau + (d === 1 ? 0 : 0.5)) % 1;
    const f = q < 0.5 ? 1 - 4 * q : -Math.cos((q - 0.5) * tau);
    const lift = q > 0.5 ? Math.sin((q - 0.5) * tau) : 0;
    const x = d * 0.098,
      ankle = 0.096 + lift * 0.118,
      z = f * 0.28;
    const mid = (waist + ankle) * 0.5;
    const knee = Math.sqrt(
      Math.max(0.001, 0.447 ** 2 - ((waist - ankle) ** 2 + z * z) / 4),
    );
    loft(
      trousers,
      [x, ankle - 0.032, z, 0.059, 0.076],
      [x, ankle + 0.063, z, 0.066, 0.075],
      [x, mid - 0.12, z * 0.68 + knee * 0.46, 0.079, 0.079],
      [x, mid, z * 0.5 + knee, 0.081, 0.092],
      [x, waist - 0.13, 0.04, 0.096, 0.109],
      [x, waist + 0.06, 0, 0.1, 0.115],
    );
    oval(
      variant % 2 ? 0xf3efe4 : 0x272329,
      x,
      ankle - 0.036,
      z + 0.051,
      0.071,
      0.065,
      0.147,
    );
    oval(0x625954, x, ankle - 0.078, z + 0.059, 0.074, 0.017, 0.14);
    const arm = -0.226 * f,
      handZ = arm + 0.05;
    loft(
      skin,
      [d * 0.257, waist - 0.123, handZ, 0.027, 0.033],
      [d * 0.254, waist - 0.02, handZ, 0.036, 0.04],
      [d * 0.263, waist + 0.218, arm * 0.61, 0.049, 0.049],
      [d * 0.228, waist + 0.39, arm * 0.34, 0.067, 0.063],
    );
    oval(skin, d * 0.255, waist - 0.137, handZ, 0.038, 0.091, 0.044);
    loft(
      top,
      [d * 0.259, waist + 0.256, arm * 0.51, 0.084, 0.084],
      [d * 0.236, waist + 0.418, 0.01, 0.088, 0.105],
      [d * 0.196, waist + 0.53, 0, 0.066, 0.07],
      [d * 0.18, waist + 0.546, 0, 0.02, 0.017],
    );
  }
  loft(
    top,
    [0, waist - 0.057, 0, 0.212, 0.138],
    [0, waist + 0.009, 0.005, 0.205, 0.14],
    [0, waist + 0.19, 0.017, 0.181, 0.127],
    [0, waist + 0.385, 0.015, 0.212, 0.134],
    [0, waist + 0.504, 0, 0.235, 0.102],
    [0, waist + 0.566, 0, 0.09, 0.091],
  );
  oval(skin, 0, waist + 0.57, 0.018, 0.075, 0.13, 0.081);
  const head = waist + 0.71;
  oval(skin, 0, head, 0.045, 0.092, 0.132, 0.107);
  oval(0x251d19, 0, head + 0.042, 0.009, 0.101, 0.114, 0.114);
  oval(skin, 0, head - 0.008, 0.145, 0.015, 0.023, 0.019);
  if (variant % 2) oval(0x392921, 0, head - 0.043, -0.034, 0.116, 0.19, 0.075);
  if (variant === 1 || variant === 4) {
    oval(0xddbd83, 0, head + 0.085, 0.014, 0.19, 0.022, 0.182);
    oval(0xcfae77, 0, head + 0.108, 0.014, 0.113, 0.076, 0.116);
  }
  if (variant % 3 === 0) {
    oval(0x252831, 0, waist + 0.28, -0.142, 0.171, 0.262, 0.119);
    oval(0x393c40, 0, waist + 0.198, -0.225, 0.137, 0.128, 0.067);
    for (const side of [-1, 1])
      oval(0x26242b, side * 0.143, waist + 0.405, 0.066, 0.029, 0.162, 0.071);
  }
  return { positions, indices, colors };
}
const frames = 10;
function walkers(type: number, group: T.Group) {
  const g = new T.BufferGeometry(),
    base = pose(type, 0);
  const attr = (v: number[]) => new T.Float32BufferAttribute(v, 3);
  g.setIndex(base.indices);
  g.setAttribute("position", attr(base.positions));
  g.setAttribute("color", attr(base.colors));
  g.computeVertexNormals();
  g.morphAttributes.position = Array.from({ length: frames }, (_, i) =>
    attr(pose(type, (tau * i) / frames).positions),
  );
  const actor = new T.Mesh(
    g,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }),
  );
  const inst = new T.InstancedMesh(g, actor.material, 24);
  group.add(inst);
  inst.frustumCulled = false;
  inst.receiveShadow = inst.castShadow = true;
  inst.setMorphAt(0, actor);
  inst.count = 0;
  return { inst, actor };
}
export function pedestrians(
  group: T.Group,
  axis: (s: number) => number,
  ground: (s: number) => number,
  clear: (s: number, d: number) => boolean,
  shadow: T.Material,
) {
  const actors = Array.from({ length: 6 }, (_, i) => walkers(i, group));
  const feet = new T.InstancedMesh(
    new T.PlaneGeometry(0.87, 1.02).rotateX(-Math.PI / 2),
    shadow,
    100,
  );
  feet.frustumCulled = false;
  group.add(feet);
  const matrix = new T.Matrix4(),
    scale = new T.Vector3();
  return (station: number) => {
    for (const { inst } of actors) inst.count = 0;
    feet.count = 0;
    for (let i = 0; i < 140; i++) {
      const side = i % 2 ? 1 : -1,
        dir = i % 4 < 2 ? 1 : -1;
      const travelled = (station - 60) * (0.13 + 0.028 * Math.sin(i * 561));
      const s =
        11.1 * Math.floor(i / 2) -
        49 +
        Math.cos(i * 57) * 3.55 +
        dir * travelled;
      if (Math.abs(s - station) > 77) continue;
      const { inst, actor } =
        actors[(i * 17 + Math.floor(i / 7)) % actors.length];
      const u = side * (dir === 1 ? 6.46 : 7.32);
      const x = axis(s) + u,
        y = ground(s) + (clear(s, 3.5) ? 0.14 : 0.012);
      const h = 0.96 + 0.059 * Math.sin(i * 12.75);
      matrix
        .makeRotationY(
          (dir === 1 ? Math.PI : 0) +
            Math.atan((axis(s - 1) - axis(s + 1)) * 0.5),
        )
        .scale(scale.set(h, h, h))
        .setPosition(x, y, -s);
      const phase =
          frames *
          T.MathUtils.euclideanModulo(travelled / (1.18 * h) + i * 0.127, 1),
        a = Math.floor(phase);
      const morph = actor.morphTargetInfluences!;
      morph.fill(0);
      morph[a] = 1 - (phase - a);
      morph[(a + 1) % frames] = phase - a;
      inst.setMorphAt(inst.count, actor);
      inst.setMatrixAt(inst.count++, matrix);
      feet.setMatrixAt(feet.count++, matrix.setPosition(x, y + 0.023, -s));
    }
    for (const { inst } of actors) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.morphTexture) inst.morphTexture.needsUpdate = true;
    }
    feet.instanceMatrix.needsUpdate = true;
    return feet.count;
  };
}
