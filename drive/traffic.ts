import { routeStyle, trafficFlow, vehiclePose } from "./flow";
import { supportedPose } from "./axle-contact.ts";
import { trafficWindows } from "./traffic-window";
import { props } from "./props";
import { light, night, wet } from "./light";
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
// Decorative oncoming traffic follows the replay clock, including pauses and seeks.
export function traffic(scene: T.Scene, redraw: () => void) {
  const windowsAt = trafficWindows();
  const garage = new T.Group();
  scene.add(garage);
  const kei = props(garage, "street/kei", redraw),
    hatch = props(garage, "street/hatch", redraw),
    taxi = props(garage, "street/taxi", redraw);
  const rounded = new RoundedBoxGeometry(1, 1, 1, 2, 0.16);
  const boxes = new T.InstancedMesh(
    rounded,
    new T.MeshStandardMaterial({ roughness: 0.32, metalness: 0.25 }),
    280,
  );
  boxes.castShadow = true;
  const wheels = new T.InstancedMesh(
    new T.CylinderGeometry(0.5, 0.5, 1, 16).rotateZ(Math.PI / 2),
    new T.MeshLambertMaterial(),
    140,
  );
  const shadows = new T.InstancedMesh(
    new T.CircleGeometry(1, 24).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.47,
      color: 0x141521,
      depthWrite: false,
    }),
    16,
  );
  shadows.material.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying vec2 footprint;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nfootprint=position.xz;",
      );
    s.fragmentShader =
      "varying vec2 footprint;\n" +
      s.fragmentShader.replace(
        "#include <opaque_fragment>",
        `// Two penumbras: broad underbody shadow and darker tyre contact.
        vec2 d=abs(footprint);
        float body=1.-smoothstep(.55,1.,length(d*vec2(.99,1.02)));
        float tyre=1.-smoothstep(.028,.156,length((d-vec2(.55,.43))*vec2(1.,1.55)));
        diffuseColor.a*=max(.94*body,tyre);\n#include <opaque_fragment>`,
      );
  };
  shadows.material.opacity = 0.79;
  shadows.renderOrder = 12;
  const canopy = new RoundedBoxGeometry(1, 1, 1, 3, 0.09);
  const pos = canopy.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) + 0.5;
    pos.setX(i, pos.getX(i) * (1 - h * 0.11));
    pos.setZ(i, pos.getZ(i) * (1 - h * 0.28) + 0.074 * h);
  }
  canopy.computeVertexNormals();
  const tint = new T.MeshStandardMaterial({ roughness: 0.12, metalness: 0.52 });
  tint.onBeforeCompile = (s) => {
    s.uniforms.tint = light;
    s.vertexShader =
      "varying float sky;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nsky=position.y+.5;",
      );
    s.fragmentShader =
      "uniform vec3 tint; varying float sky;\n" +
      s.fragmentShader.replace(
        "#include <opaque_fragment>",
        "outgoingLight+=tint*tint*vec3(.19,.35,.49)*smoothstep(.16,.91,sky)*.64;\n#include <opaque_fragment>",
      );
  };
  const windows = new T.InstancedMesh(canopy, tint, 16);
  const lamps = new T.InstancedMesh(
    new RoundedBoxGeometry(1, 1, 1, 2, 0.16),
    new T.MeshBasicMaterial(),
    64,
  );
  const meshes = [boxes, wheels, shadows, windows, lamps];
  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  const obj = new T.Object3D(),
    color = new T.Color();
  function update(
    at: (t: number) => T.Vector3,
    length: number,
    t: number,
    widthAt: (d: number) => number,
    tagsAt: (d: number) => number,
    deck: (t: number) => number,
    seconds: number,
    walk: boolean,
    pathOffset: (m: number) => number,
    pace?: number,
    surface?: T.BufferGeometry,
  ) {
    kei.clear();
    hatch.clear();
    taxi.clear();
    for (const mesh of meshes) mesh.count = 0;
    lamps.material.color.setScalar(wet.value ? 1 : 0.76 + 0.84 * night.value);
    let oncoming = 0;
    const cursor = t * length;
    const passing: {
      x: number;
      y: number;
      z: number;
      speed: number;
      id: number;
      reflection?: {
        model: number;
        yaw: number;
        pitch: number;
        paint: number;
        height: number;
      };
    }[] = [];
    const route = { at, length, widthAt, tagsAt, deck };
    const style = routeStyle(at(0));
    const admit = windowsAt(route, cursor, seconds, walk, pace, style);
    let compacts = 0;
    for (const entry of trafficFlow(cursor, seconds, walk, style)) {
      const car = admit.approach(entry);
      const { id, index: n, direction, speed, distance, station } = car;
      const cab = n % 10 < 2,
        compact = !cab && n % 10 < 6;
      const body = cab ? taxi : compact ? hatch : kei;
      const base = cab ? 2.64 : compact ? 2.54 : 2.3;
      const pose = vehiclePose(route, station, direction, base);
      if (!pose) continue;
      // Keep a following vehicle away from the observer even where OSM
      // has a road centreline but no usable, continuous sidewalk.
      if (
        walk &&
        [-2.5, 0, 2.5].some(
          (offset) => Math.abs(pathOffset(station + offset) - pose.lane) < 1.37,
        )
      )
        continue;
      if (!admit(car)) continue;
      const { x: px, y: py, z: pz, yaw, pitch, steering } = supportedPose(
        route,
        station,
        direction,
        base,
        pose,
        surface,
      );
      if (direction < 0) oncoming++;
      passing.push({ x: px * 69, y: py * 69, z: pz * 69, speed, id });
      function part(
        c: number,
        x: number,
        h: number,
        z: number,
        w: number,
        H: number,
        d: number,
        mesh: T.InstancedMesh = boxes,
        tilt = 0,
      ) {
        obj.rotation.set(pitch, yaw, 0, "YXZ");
        obj.position
          .set(x, h, z)
          .applyEuler(obj.rotation)
          .multiplyScalar(1 / 69);
        // The soft shadow and the fallback have their own instance batches.
        if (!mesh.count) mesh.position.set(Math.round(px), 0, Math.round(pz));
        obj.position.x += px - mesh.position.x;
        obj.position.y += py;
        obj.position.z += pz - mesh.position.z;
        obj.rotation.x += tilt;
        obj.scale.set(w / 69, H / 69, d / 69);
        obj.updateMatrix();
        mesh.setMatrixAt(mesh.count, obj.matrix);
        if (mesh !== shadows) mesh.setColorAt(mesh.count, color.setHex(c));
        mesh.count++;
      }
      const paint = [
          0xe0e4e7, 0x24456a, 0xfaefe1, 0x942832, 0x394046, 0xecf5fa, 0xb9bec3,
          0x9bb9be, 0xf4f3e8, 0x333337, 0xdddcdb, 0xfbfcfe,
        ][Math.floor(n / 10) % 12],
        glass = 0x233a4a;
      const van = !cab && !compact,
        h = van ? 0.94 : 0.67;
      part(
        0,
        0,
        0.025,
        0,
        van ? 1.3 : 1.44,
        1,
        cab ? 3.18 : compact ? 2.94 : 2.62,
        shadows,
      );
      if (
        body.place(
          px,
          py,
          pz,
          cab ? 1.65 : compact ? 1.54 : 1.82,
          yaw,
          pitch,
          cab ? 0xfffcea : paint,
          distance,
          steering,
        )
      ) {
        // Record the final road pose only when the GLB was placed.
        // A culled/absent fallback model never makes a ghost in glass.
        passing[passing.length - 1].reflection = {
          model: cab ? 2 : compact ? 1 : 0,
          yaw,
          pitch,
          paint: cab ? 0xfffcea : paint,
          height: cab ? 1.65 : compact ? 1.54 : 1.82,
        };
        if (compact) compacts++;
        continue;
      }
      // A failed model download must not prevent the rest of the trip.
      part(0x202732, 0, 0.33, 0, 1.7, 0.26, 4.05);
      part(paint, 0, 0.66, 0, 1.78, 0.72, 4.22);
      part(glass, 0, 1.01 + h / 2, 0.27, 1.59, h, van ? 3.33 : 2.61, windows);
      part(paint, 0, 1 + h, 0.49, 1.45, 0.09, van ? 2.45 : 1.94);
      part(0x121922, 0, 0.59, -2.095, 0.99, 0.43, 0.07);
      for (let j = 0; j < 4; j++)
        part(0x68757b, 0, 0.44 + j * 0.08, -2.136, 0.92, 0.014, 0.02);
      part(0xd6dade, 0, 0.76, -2.14, 1.08, 0.043, 0.02);
      part(n % 3 ? 0xffffff : 0xffbb25, 0, 0.49, -2.15, 0.39, 0.19, 0.03);
      for (const s of [-1, 1]) {
        part(0xf4fcff, s * 0.61, 0.8, -2.066, 0.46, 0.16, 0.09, lamps);
        part(0xe54435, s * 0.64, 0.8, 2.063, 0.43, 0.18, 0.1, lamps);
        part(paint, s * 0.91, 1.12, -0.81, 0.26, 0.14, 0.18);
        part(0x14171b, s * 0.797, 1.29, 0.24, 0.035, h, 0.102);
        part(
          paint,
          s * 0.74,
          1 + h / 2,
          van ? -1.04 : -0.76,
          0.078,
          h * 1.21,
          0.066,
          boxes,
          van ? 0.64 : 0.68,
        );
        for (const a of [-1, 1]) {
          part(0x151719, s * 0.79, 0.32, a * 1.34, 0.24, 0.64, 0.64, wheels);
          part(0xb6bec6, s * 0.92, 0.32, a * 1.34, 0.025, 0.4, 0.4, wheels);
        }
      }
    }
    for (const mesh of meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    return { oncoming, passing, compacts };
  }
  return {
    update,
    dispose() {
      kei.dispose();
      hatch.dispose();
      taxi.dispose();
      garage.removeFromParent();
      for (const mesh of meshes) {
        mesh.removeFromParent();
        mesh.material.dispose();
        mesh.geometry.dispose();
        mesh.dispose();
      }
    },
  };
}
