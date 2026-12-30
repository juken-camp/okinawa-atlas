import { leafResponse } from "./canopy-light.ts";
import { backdropLight } from "./backdrop-light";
import { backdropAt } from "./enclosure";
import { breeze } from "./breeze";
import {
  BRIDGE,
  DARK,
  NO_WALK,
  SIDEWALK,
  UNPAVED,
  LIT,
  vergeKind,
  vergePlan,
} from "./street-profile";
import { pedestrianPanel } from "./crossings";
import { groundTexture } from "./materials";
import { border, planter } from "./streetgarden";
import { vegetationAt, landRevision } from "./relief";
import { neighbourhood } from "./neighbourhood";
import { coconut } from "./palm";
import { treeBeds } from "./tree-bed";
import { treeSize, treeSite } from "./tree-ground";
import { grove, warmGrove } from "./window-grove";
import { streetImage } from "./drive-assets";
import { props } from "./props";
import { night, light } from "./light";
import { junctions } from "./junctions";
import { utilityScene } from "./utility-scene";
import { traffic } from "./traffic";
import * as T from "three";

// Decorative objects only. Recycle a short stretch as the camera advances.
export function scenery(
  scene: T.Scene,
  height: (x: number, z: number) => number,
  redraw: () => void,
) {
  // Queue before the warming gate. First shader compilation happens after it.
  groundTexture(redraw);
  warmGrove(redraw);
  const streets = neighbourhood(scene, height, redraw);
  const roads = junctions(scene, height, redraw),
    cars = traffic(scene, redraw);
  const group = new T.Group();
  scene.add(group);
  const boundaries: number[] = (group.userData.walkWalls = []);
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
  const flowers = planter(group, redraw);
  flowers.count = 0;
  batches.push(flowers);
  let lastCover = -1,
    lastPage = -1;
  const overhead = utilityScene(group, height);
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
    broad = props(group, "kokusai/tree", refresh),
    lamps = props(group, "street/road-lamp", refresh);
  const post = batch(new T.CylinderGeometry(0.065, 0.095, 1, 7), 0x566a70);
  const bar = batch(new T.BoxGeometry(1, 1, 1), 0x516475);

  const signTexture = new T.CanvasTexture(pedestrianPanel());
  signTexture.colorSpace = T.SRGBColorSpace;
  const sign = batch(new T.PlaneGeometry(1, 1), 0xffffff, 24, signTexture);
  sign.receiveShadow = false;
  const housing = batch(new T.BoxGeometry(1, 1, 1), 0x29363a);
  const lenses = batch(new T.CylinderGeometry(0.15, 0.15, 0.11, 18), 0x14282d);
  const green = batch(new T.CylinderGeometry(0.15, 0.15, 0.11, 18), 0x00ffdb);
  (green.material as T.MeshLambertMaterial).emissive.setHex(0x00ffc0);
  const liner = batch(new T.BoxGeometry(1, 1, 1), 0x525c62, 850);
  const reflectFixtures = backdropLight(liner, redraw);
  const tube = batch(new T.BoxGeometry(1, 1, 1), 0xffedce, 150);
  (tube.material as T.MeshLambertMaterial).emissive.setHex(0xffe3ab);
  const wall = border(group, redraw);
  batches.push(wall);

  const tree = streetImage("tree.webp", "transparent", refresh);
  tree.colorSpace = T.SRGBColorSpace;
  const beds = treeBeds(group, redraw);
  batches.push(beds.mesh);
  const bush = planter(group, redraw, true);
  bush.count = 0;
  batches.push(bush);
  const crown = batch(new T.PlaneGeometry(1, 1), 0xffffff, 240, tree);
  const proxyLeaves = crown.material as T.MeshBasicMaterial;
  proxyLeaves.onBeforeCompile = leafResponse;
  let seed = 4921;
  const model = coconut(
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    redraw,
  ).children[0] as T.Mesh;
  const palm = new T.InstancedMesh(model.geometry, model.material, 48);
  breeze(palm, "palm");
  palm.count = 0;
  palm.frustumCulled = false;
  palm.receiveShadow = palm.castShadow = true;
  group.add(palm);
  batches.push(palm);
  const obj = new T.Object3D();
  function placeTree(
    tree: typeof broad,
    x: number,
    y: number,
    z: number,
    h: number,
    yaw: number,
  ) {
    if (!tree.place(x, y, z, h, yaw)) return false;
    boundaries.push(x, z, x, z);
    grove.place(tree === broad ? 1 : 0, x * 69, y * 69, z * 69, h, yaw);
    return true;
  }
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
    if (m === palm || m === post || m === crown)
      boundaries.push(x, z, x, z);
    if (m === wall) {
      const dx = (Math.sin(yaw) * d) / 138,
        dz = (Math.cos(yaw) * d) / 138;
      boundaries.push(x - dx, z - dz, x + dx, z + dz);
    }
    obj.position.set(x, y, z);
    obj.scale.set(w / 69, h / 69, d / 69);
    obj.rotation.set(pitch, yaw, 0, "YXZ");
    obj.updateMatrix();
    if (m === flowers || m === bush) {
      const v = Math.sin(x * 113 + z * 73);
      obj.scale.y *= 1 + 0.19 * v;
      obj.rotation.y += v * 0.065 + (v > 0 ? Math.PI : 0);
      if (v > 0) obj.rotation.x *= -1;
      obj.updateMatrix();
    }
    if (m === palm) {
      grove.place(
        2,
        x * 69,
        y * 69,
        z * 69,
        h * palm.geometry.boundingBox!.max.y,
        yaw,
      );
      const seed = Math.sin(185 * x - 124 * z);
      obj.scale.x *= 1 + 0.15 * seed;
      obj.scale.z *= 1 - 0.09 * seed;
      obj.rotation.z = 0.044 * seed;
      obj.updateMatrix();
      m.setColorAt(
        m.count,
        new T.Color(0.82 + 0.16 * seed, 0.88 + 0.1 * seed, 0.74 - 0.08 * seed),
      );
      m.instanceColor!.needsUpdate = true;
    }
    m.setMatrixAt(m.count++, obj.matrix);
  }
  let previousNight = -1,
    last = -1,
    source: unknown;
  // Preserve the lane/offset refresh before placing the observer. Traffic
  // needs the accepted walking step and this frame's illumination instead.
  function prepare(
    at: (t: number) => T.Vector3,
    length: number,
    t: number,
    geo: T.BufferGeometry,
    high: boolean,
  ) {
    liner.visible = tube.visible = !high;
    geo.userData.utilities = utilities;
    return roads.update(at, length, t, geo);
  }
  function update(
    at: (t: number) => T.Vector3,
    length: number,
    t: number,
    geo: T.BufferGeometry,
    changed: boolean,
    seconds: number,
    pace: number,
  ) {
    const widths = geo.getAttribute("roadWidth");
    const widthAt = (distance: number) =>
      widths.getX(2 * Math.round((distance / length) * (widths.count / 2 - 1)));
    const tagsAt = (m: number): number =>
      geo.userData.tags[Math.round((m / length) * (widths.count / 2 - 1))] || 0;
    const offsets = geo.getAttribute("offsetM");
    Object.assign(
      geo.userData,
      cars.update(
        at,
        length,
        t,
        widthAt,
        tagsAt,
        geo.userData.deck,
        seconds,
        Boolean(geo.userData.walk),
        (m) =>
          offsets.getX(2 * Math.round((m / length) * (widths.count / 2 - 1))),
        pace,
        geo,
      ),
    );
    const n = Math.floor((length * t) / 20);
    // The distant street tree is a sunlit cutout, not a lit GLB. Match
    // the adjacent crowns in moonlight, including during model loading.
    proxyLeaves.color
      .setRGB(light.value.x, light.value.y, light.value.z)
      .multiplyScalar(1 - 0.79 * night.value);
    // Don't regenerate all instance buffers at every ephemeris sample.
    const duskStep = Math.round(night.value * 8);
    if (previousNight !== duskStep) {
      previousNight = duskStep;
      last = -1;
    }
    if (
      !changed &&
      n === last &&
      source === at &&
      lastCover === landRevision &&
      lastPage === streets.pageRevision
    )
      return;
    lastCover = landRevision;
    lastPage = streets.pageRevision;
    last = n;
    source = at;
    for (const mesh of batches) mesh.count = 0;
    streets.roots.length = 0;
    boundaries.length = 0;
    trees.clear();
    broad.clear();
    lamps.clear();
    const here = at(t);
    grove.reset(here.x * 69, here.z * 69);
    Object.assign(
      geo.userData,
      overhead.update(utilities, geo, here, t, boundaries, (x, z) =>
        !streets.fixtureBlocked(x, z),
      ),
    );
    // Stable block rhythms for this route. Never sprout a planter in an
    // intersection, on a bridge, on an explicitly unlit road or in open sea.
    const start = at(0);
    const roadSeed = Math.abs(
      (Math.round(start.x * 69) * 17) ^ Math.round(start.z * 69),
    );
    let planters = 0,
      roadLights = 0,
      saplings = 0;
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
        const profile = tagsAt(i * 2);
        const width = widthAt(i * 2),
          roadY = geo.userData.deck((i * 2) / length);
        const station = Math.round(((i * 2) / length) * (widths.count / 2 - 1));
        if (geo.userData.under[station]) {
          const y = roadY,
            edge = backdropAt(geo, station, width);
          const fallback = !geo.getAttribute("cover");
          // Follow the central grade with the existing support panels.
          // Horizontal panels on an incline showed an exposed lip every
          // two metres, lit as a series of steps by passing headlights.
          let grade = 0;
          if (fallback) {
            reflectFixtures(i * 2, edge);
            const a = Math.max(0, i * 2 - 1);
            const b = Math.min(length, i * 2 + 1);
            const dy = geo.userData.deck(b / length) - geo.userData.deck(a / length);
            if (b > a) grade = -Math.atan2(dy * 69, b - a);
          }
          for (const s of [-1, 1]) {
            if (fallback) {
              // Keep a strolling visitor inside the fallback walls too.
              const x = p.x + (s * (edge - 0.16) * dir.z) / 69;
              const z = p.z - (s * (edge - 0.16) * dir.x) / 69;
              const dx = dir.x * (1.3 / 69), dz = dir.z * (1.3 / 69);
              boundaries.push(x - dx, z - dz, x + dx, z + dz);
            }
            add(
              liner,
              p.x + (s * edge * dir.z) / 69,
              y + 2.4 / 69,
              p.z - (s * edge * dir.x) / 69,
              0.32,
              5.7,
              2.6,
              yaw,
              grade,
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
                grade,
              );
          }
          add(liner, p.x, y + 5.1 / 69, p.z, edge * 2 + 0.32, 0.37, 2.6, yaw, grade);
          continue;
        }
        // Enhance separate footpaths without widening the path into a road.
        // Use the inland verge on coastal walks. These are scenic props.
        if (
          width < 2.6 &&
          !(profile & BRIDGE) &&
          geo.userData.walk &&
          i % 4 === 0 &&
          Math.abs(i * 2 - length * t) < 89
        ) {
          const coast = streets.coastSide(p, dir);
          for (const s of [-1, 1]) {
            if (coast === s) continue;
            const x = p.x + dir.z * s * 0.045,
              z = p.z - dir.x * s * 0.045;
            const cover = vegetationAt(x, z);
            if (
              (!cover && !coast) ||
              roads.mouths.has(i * 3 + s) ||
              roads.controls.has(i)
            )
              continue;
            const y = height(x, z);
            if (Math.abs(y - roadY) > 0.022) continue;
            streets.roots.push(x * 69, z * 69);
            if (coast && i % 28 === 0 && !(profile & DARK)) {
              if (lamps.place(x, y, z, 4.85, yaw + (s > 0 ? Math.PI : 0)))
                roadLights++;
            } else if ((i / 4 + s) % 3 === 0 || (coast && i % 8 === 0)) {
              const h = 0.87 + 0.08 * Math.sin(i + s);
              add(palm, x, y, z, h, h, h, i * 5.4);
            } else if (i % 8 === 0 && cover === 2) {
              placeTree(
                i % 16 ? broad : trees,
                x,
                y,
                z,
                4.6 + 0.39 * Math.sin(i),
                yaw + i,
              );
            } else {
              add(flowers, x, y, z, 1.05, 1, 1.05, yaw);
              add(wall, x, y, z, 1.3, 0.35, 1.4, yaw);
              if (coast) {
                for (const off of [-1.58, 1.58]) {
                  const a = x + (dir.x * off) / 69,
                    b = z + (dir.z * off) / 69;
                  const floor = height(a, b);
                  add(wall, a, floor, b, 1.3, 0.35, 1.68, yaw);
                  add(flowers, a, floor, b, 1.05, 0.9, 1.35, yaw);
                }
              }
            }
          }
        }
        if (width < 4.5 && (width < 2.6 || !(profile & (LIT | SIDEWALK))))
          continue;
        const control = roads.controls.get(i);
        if (control === -1) {
          const y = roadY;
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
          const support = width * 0.5 + 1.56;
          const centre = Math.max(1.22, Math.min(3.35, width * 0.231));
          const beam = support - centre + 0.8;
          signal(post, support, 3.02, 0, 1.32, 6.12, 1.32);
          signal(bar, support - beam * 0.5 + 0.12, 5.49, 0, beam, 0.124, 0.124);
          signal(bar, support - beam * 0.5 + 0.12, 5.86, 0, beam, 0.068, 0.074);
          signal(bar, centre, 5.46, 0, 0.084, 0.86, 0.087);
          signal(housing, centre, 4.97, -0.12, 1.32, 0.49, 0.145);
          for (let j = -1; j <= 1; j++) {
            signal(
              j === 1 ? green : lenses,
              centre + j * 0.44,
              4.97,
              -0.218,
              0.92,
              0.74,
              0.92,
              Math.PI / 2,
            );
            signal(
              housing,
              centre + j * 0.44,
              5.142,
              -0.299,
              0.34,
              0.038,
              0.239,
            );
          }
        }
        if (control === -2 && !roads.mouths.has(i * 3 + 1)) {
          const offset = (width * 0.5 + 1.44) / 69;
          const x = p.x + dir.z * offset,
            z = p.z - dir.x * offset;
          add(post, x, roadY + 1.61 / 69, z, 0.58, 3.22, 0.58);
          add(
            sign,
            x - dir.x * 0.0011,
            roadY + 2.98 / 69,
            z - dir.z * 0.0011,
            0.68,
            0.68,
            1,
            yaw + Math.PI,
          );
        }
        for (const side of [-1, 1]) {
          if (geo.userData.walk && side === 1) continue;
          const offset =
            width * 0.5 +
            (profile & (UNPAVED | NO_WALK) ||
            (width < 4.5 && !(profile & SIDEWALK))
              ? 0.38
              : 1.43);
          const x = p.x + (dir.z * side * offset) / 69,
            z = p.z - (dir.x * side * offset) / 69,
            y = roadY;

          if (roads.mouths.has(i * 3 + side) || control) continue;
          const sx = dir.z * side,
            sz = -dir.x * side;
          const edge = streets.verge(x, z, sx, sz);
          const cover = vegetationAt(
            x + (sx * 8) / 69,
            z + (sz * 8) / 69,
            edge.plot,
          );
          const kind = vergeKind(
            width,
            profile,
            edge.plot,
            cover,
            edge.density,
          );
          const plan = vergePlan(kind, profile, width, side, i, roadSeed);
          if (kind !== "bridge" && edge.sea) continue;
          const away = Math.abs(i * 2 - length * t);
          if (plan.light && !edge.lamp && away < 152) {
            // Street lamps have their overhang along local +X. Aim inward.
            const h = width >= 7.4 ? 8.7 : kind === "park" ? 5.6 : 7.64;
            if (lamps.place(x, y, z, h, yaw + (side === 1 ? Math.PI : 0))) {
              streets.roots.push(x * 69, z * 69);
              boundaries.push(x, z, x, z);
              roadLights++;
            }
          }
          // Keep real trees, rows and fixtures. Skip only the ornamental
          // pavement pots and tree beds next to groups of growing houses.
          if (kind === "bridge" || edge.reserved || edge.cultivated || away > 125) continue;
          if (plan.bed && away < 82) {
            const a = x + sx * 0.016,
              b = z + sz * 0.016;
            if (geo.userData.nearLane?.(a, b, 0.87)) continue;
            streets.roots.push(a * 69, b * 69);
            const grade = -Math.atan(
              (geo.userData.deck(Math.min(1, (i * 2 + 1) / length)) -
                geo.userData.deck(Math.max(0, (i * 2 - 1) / length))) *
                34.5,
            );
            add(wall, a, y, b, 1.04, 0.36, 1.98, yaw, grade);
            add(flowers, a, y, b, 0.96, 1.06, 1.48, yaw, grade);
            planters++;
          }
          if (!plan.tree || geo.userData.nearLane?.(x, z, 0.36)) continue;
          const k = (i * 113 + 341 + roadSeed + side * 2) % 17;
          saplings++;
          if (k % 3 === 0 || k % 2 === 0) {
            const leafy = k % 3 === 0;
            const h = 4.4 + 0.12 * (k % 9);
            const scale = leafy ? h * (k % 2 ? 1.25 : 1.12) : 0.79 + 0.029 * k;
            // Move the *illustrative* tree and its root flare together. Surveyed
            // vegetation is not relocated. No bed on a path or in open land.
            const pit =
              kind === "urban" && width >= 4.5
                ? treeSite(
                    geo,
                    i * 2,
                    length,
                    p.x,
                    p.z,
                    sx,
                    sz,
                    side,
                    width,
                    roadY,
                    treeSize(!leafy ? "palm" : k % 2 ? "fig" : "leaf", scale),
                    streets.fixtureBlocked,
                  )
                : undefined;
            const tx = pit?.x ?? x,
              ty = pit?.y ?? y,
              tz = pit?.z ?? z;
            streets.roots.push(tx * 69, tz * 69);
            if (leafy) {
              if (
                away < 87 &&
                placeTree(k % 2 ? broad : trees, tx, ty, tz, scale, yaw + k)
              ) {
                if (pit && away < 55) beds.place(pit, yaw);
                continue;
              }
              for (const angle of [yaw, yaw + Math.PI / 2])
                add(crown, tx, ty + h / 138, tz, h * 0.94, h, 1, angle);
            } else {
              const before = palm.count;
              add(palm, tx, ty, tz, scale, scale, scale, yaw + k + i);
              if (pit && palm.count > before && away < 55) beds.place(pit, yaw);
            }
          } else {
            streets.roots.push(x * 69, z * 69);
            // Match the planting bed to the local grade, including at the
            // base of a hill. Do not balance a miniature tree on its trunk.
            const delta =
              (geo.userData.deck(Math.min(1, (i * 2 + 1) / length)) -
                geo.userData.deck(Math.max(0, (i * 2 - 1) / length))) *
              34.5;
            const grade = -Math.atan(delta),
              stretch = 0.94 + 0.15 * Math.sin(i);
            const urban = width >= 4.5 && !(profile & (UNPAVED | NO_WALK));
            if (urban)
              add(wall, x, y, z, 0.88, 0.33, 1.48 * stretch, yaw, grade);
            add(
              bush,
              x,
              y + (urban ? 0.13 : 0) / 69,
              z,
              0.83,
              1.04 + 0.13 * Math.cos(i),
              1.18 * stretch,
              yaw,
              grade,
            );
          }
        }
      }
    Object.assign(geo.userData, {
      planters,
      roadLights,
      saplings,
      reflectedTrees: grove.count,
      treeBeds: beds.mesh.count,
    });
    for (const mesh of batches) mesh.instanceMatrix.needsUpdate = true;
  }
  return {
    prepare,
    update,
    detail: streets.detail,
    shore: streets.shore,
    vegetation: streets.vegetation,
    dispose() {
      alive = false;
      grove.reset(0, 0);
      streets.dispose();
      trees.dispose();
      broad.dispose();
      lamps.dispose();
      signTexture.dispose();
      overhead.dispose();
      roads.dispose();
      cars.dispose();

      group.removeFromParent();
      for (const m of batches) {
        m.geometry.dispose();
        (m.material as T.Material).dispose();
        m.dispose();
      }
    },
  };
}
