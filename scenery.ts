import { props } from "./props";
import { night, light } from "./light";
import { junctions } from "./junctions";
import { traffic } from "./traffic";
import * as T from "three";

// Decorative objects only. Recycle a short stretch as the camera advances.
export function scenery(
  scene: T.Scene,
  height: (x: number, z: number) => number,
  redraw: () => void,
) {
  const roads = junctions(scene, height, redraw),
    cars = traffic(scene, height);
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
    mesh.castShadow = !map;
    mesh.count = 0;
    group.add(mesh);
    batches.push(mesh);
    return mesh;
  }
  const trunk = batch(new T.CylinderGeometry(0.1, 0.19, 1, 7), 0x957153);
  const pole = batch(new T.CylinderGeometry(0.115, 0.19, 1, 8), 0x8a847a, 200);
  const cables = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({
      color: 0x27323c,
      transparent: true,
      opacity: 0.68,
    }),
  );
  cables.renderOrder = 14;
  cables.frustumCulled = false;
  group.add(cables);
  let utilities: number[][][] = [[], []],
    alive = true;
  const refresh = () => {
    last = -1;
    redraw();
  };
  fetch("./power.json")
    .then((r) => r.json())
    .then((data) => {
      if (alive) {
        utilities = data;
        refresh();
      }
    })
    .catch(() => {});
  const trees = props(group, "tree", refresh),
    lamps = props(group, "lamp", refresh);
  const post = batch(new T.CylinderGeometry(0.065, 0.095, 1, 7), 0x566a70);
  const bar = batch(new T.BoxGeometry(1, 1, 1), 0x516475);
  const lamp = batch(new T.BoxGeometry(1, 1, 1), 0xfff7d6);

  const stripes = batch(new T.BoxGeometry(1, 1, 1), 0xf6f5e8, 700);
  const housing = batch(new T.BoxGeometry(1, 1, 1), 0x29363a);
  const lenses = batch(new T.CylinderGeometry(0.15, 0.15, 0.11, 18), 0x14282d);
  const green = batch(new T.CylinderGeometry(0.15, 0.15, 0.11, 18), 0x00ffdb);
  (green.material as T.MeshLambertMaterial).emissive.setHex(0x00ffc0);
  const liner = batch(new T.BoxGeometry(1, 1, 1), 0x525c62, 850);
  const tube = batch(new T.BoxGeometry(1, 1, 1), 0xffedce, 150);
  (tube.material as T.MeshLambertMaterial).emissive.setHex(0xffe3ab);
  const wall = batch(new T.BoxGeometry(1, 1, 1), 0xbdbab0, 300);

  const tree = new T.TextureLoader().load("./tree.webp");
  tree.colorSpace = T.SRGBColorSpace;
  const bush = batch(new T.PlaneGeometry(1, 1), 0xffffff, 550, tree);
  const crown = batch(new T.PlaneGeometry(1, 1), 0xffffff, 240, tree);
  const shade = batch(new T.CircleGeometry(1, 16), 0x294735);
  const shadow = shade.material as T.Material;
  shade.renderOrder = 11;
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
  let previousNight = -1,
    last = -1,
    source: unknown;
  function update(
    at: (t: number) => T.Vector3,
    length: number,
    t: number,
    geo: T.BufferGeometry,
    high: boolean,
  ) {
    liner.visible = tube.visible = !high;
    const changed = roads.update(at, length, t, geo);
    const widths = geo.getAttribute("roadWidth");
    const widthAt = (distance: number) =>
      widths.getX(2 * Math.round((distance / length) * (widths.count / 2 - 1)));
    cars.update(at, length, t, widthAt);
    const n = Math.floor((length * t) / 20);
    (crown.material as T.MeshBasicMaterial).color.setRGB(
      ...light.value.toArray(),
    );
    (bush.material as T.MeshBasicMaterial).color.copy(
      (crown.material as T.MeshBasicMaterial).color,
    );
    if (previousNight !== night.value) {
      previousNight = night.value;
      last = -1;
    }
    if (!changed && n === last && source === at) return;
    last = n;
    source = at;
    for (const mesh of batches) mesh.count = 0;
    trees.clear();
    lamps.clear();
    const here = at(t),
      wires: number[] = [];
    const near = (x: number, z: number) =>
      Math.abs(x - here.x) < 4 && Math.abs(z - here.z) < 4;
    const supports = new Set<string>();
    function support(x: number, z: number, h: number) {
      const id = x + ":" + z;
      if (!near(x, z) || supports.has(id)) return;
      supports.add(id);
      const y = height(x, z);
      add(pole, x, y + h / 138, z, 1, h, 1);
      add(bar, x, y + (h - 0.4) / 69, z, 2.5, 0.13, 0.12);
    }
    for (const [x, z, X, Z, h] of utilities[1]) {
      if (!near(x, z) && !near(X, Z)) continue;
      support(x, z, h);
      support(X, Z, h);
      const y = height(x, z),
        Y = height(X, Z),
        sag = Math.min(0.043, Math.hypot(x - X, z - Z) * 0.035);
      for (const side of [-1, 0, 1])
        for (let j = 0; j < 8; j++)
          for (const a of [j / 8, (j + 1) / 8]) {
            wires.push(
              x + (X - x) * a + side * 0.015,
              y + (Y - y) * a + (h - 0.35) / 69 - 4 * sag * a * (1 - a),
              z + (Z - z) * a,
            );
          }
    }
    for (const [x, z] of utilities[0]) support(x, z, 10);
    cables.geometry.dispose();
    cables.geometry = new T.BufferGeometry();
    cables.geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute(wires, 3),
    );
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
        const width = widthAt(i * 2);
        if (
          geo.userData.under[
            Math.round(((i * 2) / length) * (widths.count / 2 - 1))
          ]
        ) {
          const y = height(p.x, p.z),
            edge = width * 0.5 + 0.84;
          for (const s of [-1, 1]) {
            add(
              liner,
              p.x + (s * edge * dir.z) / 69,
              y + 2.4 / 69,
              p.z - (s * edge * dir.x) / 69,
              0.32,
              5.7,
              2.6,
              yaw,
            );
            if (i % 5 === 0)
              add(
                tube,
                p.x + s * 0.028 * dir.z,
                y + 4.8 / 69,
                p.z - s * 0.028 * dir.x,
                0.23,
                0.14,
                1.55,
                yaw,
              );
          }
          add(liner, p.x, y + 5.1 / 69, p.z, edge * 2 + 0.32, 0.37, 2.6, yaw);
          continue;
        }
        if (width < 4.5) continue;
        const control = roads.controls.get(i);
        if (control === -1) {
          const y = height(p.x, p.z);
          function signal(
            mesh: T.InstancedMesh,
            r: number,
            h: number,
            f: number,
            w: number,
            H: number,
            d: number,
            pitch = 0,
          ) {
            add(
              mesh,
              p.x + (dir.z * r + dir.x * f) / 69,
              y + h / 69,
              p.z + (-dir.x * r + dir.z * f) / 69,
              w,
              H,
              d,
              yaw,
              pitch,
            );
          }
          signal(post, geo.userData.walk ? width / 2 + 1.78 : 4.32, 3, 0, 1.45, 6, 1.45);
          signal(bar, 2.7, 5.43, 0, 3.4, 0.124, 0.124);
          signal(bar, 1.41, 5.12, 0, 0.094, 0.65, 0.09);
          signal(housing, 1.41, 4.94, -0.12, 1.41, 0.53, 0.22);
          for (let j = -1; j <= 1; j++) {
            signal(
              j === 1 ? green : lenses,
              1.41 + j * 0.44,
              4.94,
              -0.26,
              1,
              1,
              1,
              Math.PI / 2,
            );
            signal(housing, 1.41 + j * 0.44, 5.12, -0.34, 0.37, 0.046, 0.33);
          }
        }
        if (control === -2) {
          for (let j = -6; j <= 6; j++) {
            const dx = (j * 0.41) / 69;
            add(
              stripes,
              p.x + dir.z * dx,
              height(p.x, p.z) + 0.003,
              p.z - dir.x * dx,
              0.225,
              0.018,
              2.65,
              yaw,
            );
          }
        }
        for (const side of [-1, 1]) {
          if (geo.userData.walk && side === 1) continue;
          const x = p.x + (dir.z * side * (width / 2 + 1.43)) / 69,
            z = p.z - (dir.x * side * (width / 2 + 1.43)) / 69,
            y = height(x, z);

          if (roads.mouths.has(i * 3 + side) || control) continue;
          if ((i + side * 17 + 100) % 27 < 10) {
            const a = x + dir.z * side * 0.016,
              b = z - dir.x * side * 0.016;
            add(wall, a, y + 0.004, b, 0.21, 0.74, 2.01, yaw);
            for (const angle of [yaw + 0.98, yaw - 0.98])
              add(bush, a, y + 0.008, b, 3.1, 1.55, 1, angle);
          }
          if ((i + (side === 1 ? 5 : 0)) % 10 !== 0) continue;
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
          if (k % 4 === 0 && lamps.place(x, y, z, 5.6, yaw)) continue;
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
            if (
              Math.abs(i * 2 - length * t) < 87 &&
              trees.place(x, y, z, h, yaw + k)
            )
              continue;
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
          } else add(bush, x, y + 0.006, z, 1.45, 1.36, 1, yaw);
        }
      }
    for (const mesh of batches) mesh.instanceMatrix.needsUpdate = true;
  }
  return {
    update,
    dispose() {
      alive = false;
      trees.dispose();
      lamps.dispose();
      cables.material.dispose();
      cables.geometry.dispose();
      roads.dispose();
      cars.dispose();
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
