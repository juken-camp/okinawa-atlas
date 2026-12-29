// Second level of the same Blender cars used by the near scene. Parked
// only, never in moving traffic. One material and one batch per silhouette.
import * as T from "three";
import { shadeModel } from "./block-light.ts";
import type { ParkBody } from "./parked-pose.ts";

export function readFleet(data: ArrayBuffer) {
  const view = new DataView(data);
  const invalid = () => {
    throw new Error("駐車車両の形式が異なります");
  };
  if (data.byteLength < 12 || view.getUint32(0) !== 0x50524b31) invalid();
  let index = 4;
  function shape() {
    if (index + 4 > data.byteLength) invalid();
    const count = view.getUint16(index, true),
      length = view.getUint16(index + 2, true);
    index += 4;
    if (
      count < 3 ||
      count > 3000 ||
      length % 3 ||
      length < 3 ||
      length > 6000 ||
      index + count * 13 + length * 2 > data.byteLength
    )
      invalid();
    const positions = new Float32Array(count * 3),
      normals = new Int8Array(count * 3),
      colour = new Uint8Array(count * 3),
      finish = new Uint8Array(count);
    for (let i = 0; i < count; i++, index += 13) {
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k;
        positions[j] = view.getInt16(index + 2 * k, true) / 2000;
        normals[j] = view.getInt8(index + 6 + k);
        // Quantised sqrt(diffuse * occlusion), not sRGB.
        colour[j] = Math.round(view.getUint8(index + 9 + k) ** 2 / 255);
      }
      finish[i] = view.getUint8(index + 12);
    }
    const triangles = new Uint16Array(length);
    for (let i = 0; i < length; i++, index += 2) {
      const p = view.getUint16(index, true);
      if (p >= count) invalid();
      triangles[i] = p;
    }
    const g = new T.BufferGeometry();
    g.setIndex(new T.BufferAttribute(triangles, 1));
    g.setAttribute("position", new T.BufferAttribute(positions, 3));
    g.setAttribute("normal", new T.BufferAttribute(normals, 3, true));
    g.setAttribute("color", new T.BufferAttribute(colour, 3, true));
    g.setAttribute("finish", new T.BufferAttribute(finish, 1, true));
    return g;
  }
  const models = { kei: shape(), hatch: shape() };
  if (index !== view.byteLength) invalid();
  return models;
}

export async function loadFleet() {
  const response = await fetch("./street/parked.bin");
  if (!response.ok || !response.body) throw Error("遠景の車両を取得できません");
  return readFleet(
    await new Response(
      response.body.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
}

export function parkFleet(
  root: T.Group,
  shapes: ReturnType<typeof readFleet>,
  capacity: number,
) {
  const coating = new T.MeshStandardMaterial({ vertexColors: true });
  coating.onBeforeCompile = (s) => {
    s.vertexShader =
      "attribute float finish;varying float vFinish;\n" +
      s.vertexShader.replace(
        "#include <color_vertex>",
        `#include <color_vertex>
       vFinish=finish;
       #ifdef USE_INSTANCING_COLOR
         vColor.xyz=color.xyz*mix(vec3(1.),instanceColor.xyz,step(.98,finish));
       #endif`,
      );
    s.fragmentShader =
      "varying float vFinish;\n" +
      s.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
        roughnessFactor=vFinish>.98?.29:(vFinish>.45?.16:(vFinish>.12?.34:.78));`,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `#include <metalnessmap_fragment>
        metalnessFactor=vFinish>.98?.14:(vFinish>.45?.32:(vFinish>.12?.45:0.));`,
        );
  };
  shadeModel(coating);
  function batch(shape: T.BufferGeometry) {
    const mesh = new T.InstancedMesh(shape, coating, capacity);
    mesh.count = 0;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // per-instance clip for eye and sun
    root.add(mesh);
    return mesh;
  }
  const cars = { kei: batch(shapes.kei), hatch: batch(shapes.hatch) };
  const pose = new T.Object3D(),
    colour = new T.Color();
  let used = 0;
  return {
    capacity,
    clear() {
      used = cars.kei.count = cars.hatch.count = 0;
    },
    place(
      body: ParkBody,
      x: number,
      y: number,
      z: number,
      yaw: number,
      pitch: number,
      roll: number,
      paint: number,
    ) {
      if (used >= capacity) return false;
      const car = cars[body],
        slot = car.count++;
      pose.rotation.set(pitch, yaw, roll, "YXZ");
      pose.position.set(x, y, z);
      pose.updateMatrix();
      car.setMatrixAt(slot, pose.matrix);
      car.setColorAt(slot, colour.setHex(paint));
      if (!slot) {
        car.instanceMatrix.needsUpdate = true;
        car.instanceColor!.needsUpdate = true;
      }
      used++;
      return true;
    },
    dispose() {
      for (const car of Object.values(cars)) {
        car.removeFromParent();
        car.dispose();
        car.geometry.dispose();
      }
      coating.dispose();
    },
  };
}
