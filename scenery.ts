import * as T from "three";

// Decorative objects only. Recycle a short stretch as the camera advances.
export function scenery(
  scene: T.Scene,
  height: (x: number, z: number) => number,
) {
  const group = new T.Group();
  scene.add(group);
  const batches: T.InstancedMesh[] = [];
  function batch(
    geometry: T.BufferGeometry,
    color: number,
    capacity = 120,
    map?: T.Texture,
  ) {
    const mesh = new T.InstancedMesh(
      geometry,
      map
        ? new T.MeshBasicMaterial({
            map,
            side: T.DoubleSide,
            alphaTest: 0.42,
            alphaToCoverage: true,
          })
        : new T.MeshLambertMaterial({ color, side: T.DoubleSide }),
      capacity,
    );
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
    batches.push(mesh);
    return mesh;
  }
  const trunk = batch(new T.CylinderGeometry(0.1, 0.19, 1, 7), 0x957153);
  const post = batch(new T.CylinderGeometry(0.065, 0.095, 1, 7), 0x566a70);
  const bar = batch(new T.BoxGeometry(1, 1, 1), 0x516475);
  const lamp = batch(new T.BoxGeometry(1, 1, 1), 0xfff7d6);

  const bush = batch(new T.IcosahedronGeometry(1, 1), 0x63ac4a, 240);
  const tree = new T.TextureLoader().load("./tree.webp");
  tree.colorSpace = T.SRGBColorSpace;
  const crown = batch(new T.PlaneGeometry(1, 1), 0xffffff, 240, tree);
  const shade = batch(new T.CircleGeometry(1, 16), 0x294735);
  const shadow = shade.material as T.Material;
  shadow.transparent = true;
  shadow.opacity = 0.23;
  shadow.depthWrite = false;
  const leaf = new T.BufferGeometry(),
    v: number[] = [];
  for (let i = 0; i < 8; i++) {
    const z = i / 8,
      y = 1.65 * z - 2.1 * z * z,
      r = 0.14 * Math.sin(z * Math.PI);
    v.push(-r, y, z, 0, y + 0.046, z, r, y, z);
  }
  const index: number[] = [];
  for (let j = 0; j < 21; j += 3)
    index.push(
      j,
      j + 1,
      j + 3,
      j + 3,
      j + 1,
      j + 4,
      j + 1,
      j + 2,
      j + 4,
      j + 4,
      j + 2,
      j + 5,
    );
  leaf.setAttribute("position", new T.Float32BufferAttribute(v, 3));
  leaf.setIndex(index);
  leaf.computeVertexNormals();
  const palms = [batch(leaf, 0x19845a, 700), batch(leaf, 0x65ab36, 700)];
  const obj = new T.Object3D();
  function add(
    m: T.InstancedMesh,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
    pitch = 0,
  ) {
    if (m.count >= m.instanceMatrix.count) return;
    obj.position.set(x, y, z);
    obj.scale.set(w / 69, h / 69, d / 69);
    obj.rotation.set(pitch, yaw, 0, "YXZ");
    obj.updateMatrix();
    m.setMatrixAt(m.count++, obj.matrix);
  }
  let last = -1,
    source: unknown;
  function update(at: (t: number) => T.Vector3, length: number, t: number) {
    const n = Math.floor((length * t) / 20);
    if (n === last && source === at) return;
    last = n;
    source = at;
    for (const mesh of batches) mesh.count = 0;
    if (length > 0)
      for (
        let i = Math.max(0, n * 10 - 95);
        i <= Math.min(length / 2, n * 10 + 145);
        i++
      ) {
        const p = at((i * 2) / length),
          q = at((i * 2 + 2) / length);
        const dir = q.clone().sub(p),
          yaw = Math.atan2(dir.x, dir.z);
        if (dir.lengthSq() < 1e-9) continue;
        dir.normalize();
        for (const side of [-1, 1]) {
          const x = p.x + dir.z * side * 0.066,
            z = p.z - dir.x * side * 0.066,
            y = height(x, z);

          if ((i + (side === 1 ? 7 : 0)) % 14 !== 0) continue;
          const k = (i * 113 + 341) % 17;
          add(
            shade,
            x + 0.014,
            y + 0.002,
            z + 0.011,
            2,
            1.25,
            1,
            yaw,
            -Math.PI / 2,
          );
          if (k % 4 === 0) {
            add(post, x, y + 3.1 / 69, z, 1, 6.2, 1);
            add(
              bar,
              x - dir.z * side * 0.01,
              y + 6.2 / 69,
              z + dir.x * side * 0.01,
              1.6,
              0.1,
              0.13,
              yaw,
            );
            add(
              lamp,
              x - dir.z * side * 0.019,
              y + 6.1 / 69,
              z + dir.x * side * 0.019,
              0.72,
              0.14,
              0.38,
              yaw,
            );
          } else if (k % 3 === 0) {
            const h = 4.4 + 0.12 * (k % 9);
            for (const angle of [yaw, yaw + Math.PI / 2])
              add(crown, x, y + h / 138, z, h * 0.94, h, 1, angle);
          } else if (k % 2 === 0) {
            const h = 3.1 + k * 0.13;
            add(trunk, x, y + h / 138, z, 1, h, 1);
            for (let j = 0; j < 13; j++)
              add(
                palms[j % 2],
                x,
                y + h / 69,
                z,
                2.6,
                j % 2 ? 2.5 : 1.4,
                2.4,
                j * 2.4 + k,
                (j % 3) * 0.21 - 0.29,
              );
          } else add(bush, x, y + 0.006, z, 0.55, 0.62, 1.4, yaw);
        }
      }
    for (const mesh of batches) mesh.instanceMatrix.needsUpdate = true;
  }
  return {
    update,
    dispose() {
      tree.dispose();
      group.removeFromParent();
      for (const m of batches) {
        m.geometry.dispose();
        (m.material as T.Material).dispose();
        m.dispose();
      }
    },
  };
}
