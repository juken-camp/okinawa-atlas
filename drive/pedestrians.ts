import { outfit } from "./wardrobe.ts";
import { registerBlocker } from "./emitters.ts";
import { garmentParts, gaitNormals } from "./garments.ts";
import { walkFlow, walkingDistance, walkingStation } from "./walk-flow.ts";
import { receiveBlockLight } from "./block-light.ts";
import * as T from "three";
import { indexLevel } from "./index-level.ts";
import {
  plant,
  stand,
  stridePose,
  type Footing,
  type Sole,
} from "./footing.ts";

// Four decimated, fully clothed MakeHuman characters. Positions are in
// 0.1 mm units; UV seams have been split during offline export.
type Actors = { body: ArrayBuffer; shadows: Uint16Array[] };
let source: Promise<Actors> | undefined;
export function loadActors() {
  if (!source) {
    const depth = fetch("./kokusai/walker-shadows.bin")
      .then(async (r) => {
        if (!r.ok) return [];
        return readCasts(await r.arrayBuffer());
      })
      .catch(() => []);
    const body = fetch("./kokusai/walkers.bin").then((r) => {
      if (!r.ok || !r.body) throw Error("walkers");
      return new Response(
        r.body.pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
    });
    source = Promise.all([body, depth])
      .then(([body, shadows]) => ({ body, shadows }))
      .catch((e) => {
        source = undefined;
        throw e;
      });
  }
  return source;
}

// Small alternate index streams only. Missing or stale files fall back to
// the full cast so older cache entries still have people and shadows.
export function readCasts(data: ArrayBuffer) {
  if (data.byteLength % 2 || data.byteLength > 50000) return [];
  const a = new Uint16Array(data),
    parts: Uint16Array[] = [];
  let i = 0;
  while (i < a.length && parts.length < 4) {
    const n = a[i++],
      count = a[i++];
    if (!n || !count || count % 3 || count + i > a.length) return [];
    const item = a.subarray(i - 2, i + count);
    for (let k = 2; k < item.length; k++) if (item[k] >= n) return [];
    parts.push(item);
    i += count;
  }
  return i === a.length && parts.length === 4 ? parts : [];
}

const frames = 12;
const smooth = T.MathUtils.smoothstep;
function mesh(
  bytes: DataView,
  start: number,
  map: T.Texture,
  style: number,
  group: T.Group,
  shadow?: Uint16Array,
) {
  const female = style % 2 === 1;
  const n = bytes.getUint32(start, true),
    count = bytes.getUint32(start + 4, true);
  const g = new T.BufferGeometry();
  const at = start + 8,
    end = at + n * 12;
  const base = new Float32Array(n * 3),
    uv = new Float32Array(n * 2),
    kinds = new Uint8Array(n),
    arm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const off = at + i * 12;
    for (let j = 0; j < 3; j++)
      base[i * 3 + j] = bytes.getInt16(off + 2 * j, true) / 10000;
    uv[2 * i] = bytes.getUint16(off + 6, true) / 65536;
    uv[2 * i + 1] = 1 - bytes.getUint16(off + 8, true) / 65536;
    arm[i] = bytes.getUint8(off + 10) / 255;
    kinds[i] = bytes.getUint8(off + 11);
  }
  const original = new Uint16Array(bytes.buffer, end, count);
  const clothes = garmentParts(base, kinds, original);
  const casting =
    shadow?.[0] === n && shadow[1] < count ? shadow.subarray(2) : undefined;
  const indices = casting ? new Uint16Array(count + casting.length) : original;
  if (casting) {
    indices.set(original);
    indices.set(casting, count);
    g.setDrawRange(0, count);
  }
  g.setIndex(new T.BufferAttribute(original, 1));
  g.setAttribute("uv", new T.BufferAttribute(uv, 2));
  g.setAttribute("garment", new T.BufferAttribute(clothes, 1));
  g.setAttribute("position", new T.BufferAttribute(base, 3));
  // Only the full-resolution pass contributes to the normals.
  g.computeVertexNormals();
  if (casting) g.setIndex(new T.BufferAttribute(indices, 1));
  // Solve a two-link leg in the sagittal plane. Blend joint motion over
  // a short distance to deform the clothes too. The opposite arm leads.
  const hip = female ? 0.85 : 0.92,
    ankle = 0.085,
    shin = (hip - ankle) * 0.5;
  const contact: Sole[] = [];
  g.morphAttributes.position = Array.from({ length: frames }, (_, frame) => {
    const xyz = base.slice();
    const turn = Math.cos(((frame + 0.39) * Math.PI * 2) / frames);
    const lean = Math.sin((frame * Math.PI * 2) / frames);
    const bob = -0.026 - 0.022 * Math.cos((frame * Math.PI * 4) / frames);
    for (const side of [-1, 1]) {
      const q = (frame / frames + (side < 0 ? 0.5 : 0)) % 1;
      const { z: stride, lift, roll } = stridePose(q);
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
        const wrist = arm[i] * smooth(hip + 0.13 - y, 0, 0.43);
        const swing = arm[i] * stride,
          nod =
            smooth(y, hip + 0.48, hip + 0.66) *
            Math.sin((frame * Math.PI * 4) / frames + 0.37),
          pelvis =
            smooth(y, hip - 0.29, hip - 0.015) *
            (1 - smooth(y, hip + 0.01, hip + 0.21)) *
            (1 - arm[i]),
          turnWeight =
            smooth(y, hip - 0.06, hip + 0.45) *
            (1 - 0.78 * smooth(y, hip + 0.48, hip + 0.75));
        xyz[j] +=
          z * turn * (0.104 * turnWeight - 0.07 * pelvis) +
          // Weight transfers onto the planted leg. Keep both soles anchored.
          0.027 *
            lean *
            smooth(y, ankle, hip) *
            (1 - 0.44 * smooth(y, hip, hip + 0.68));
        xyz[j + 1] +=
          T.MathUtils.lerp(bob, lift, reach * leg) +
          swing * swing * 0.46 +
          0.006 * nod -
          0.036 * x * turn * pelvis +
          0.042 * wrist * Math.max(0, -swing);
        xyz[j + 2] +=
          (k * kneeZ + lower * stride) * leg -
          swing * Math.max(0, hip + 0.42 - y) * 1.27 +
          0.037 * wrist -
          x * turn * (0.104 * turnWeight - 0.07 * pelvis) +
          0.004 * nod;
      }
      contact.push(plant(base, xyz, side, roll, lift));
    }
    return new T.BufferAttribute(xyz, 3);
  });
  // Normals blend between the same two absolute poses as the soles.
  // Uniform shadow meshes do not alter the full-resolution normals.
  const work = new Float32Array(base.length);
  g.morphAttributes.normal = g.morphAttributes.position.map(
    (pose) =>
      new T.BufferAttribute(
        gaitNormals(pose.array as Float32Array, original, work),
        3,
        true,
      ),
  );
  const material = new T.MeshStandardMaterial({
    map,
    alphaTest: 0.38,
    side: T.DoubleSide,
    roughness: 0.86,
  });
  material.onBeforeCompile = (s) => {
    receiveBlockLight(s);
    // Median linear luminance of the four existing garment textures.
    // Normalise their albedo, retaining the weave, buttons and folds.
    s.uniforms.fabricY = { value: [0.626, 0.087, 0.024, 0.087][style] };
    s.vertexShader =
      "attribute float garment; varying float cloth; varying vec3 cut;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ncloth=garment;cut=position;",
      );
    s.fragmentShader =
      "uniform float fabricY; varying float cloth; varying vec3 cut;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `
      // Fragment shaders in r180 receive USE_COLOR for instanced colours.
      #ifdef USE_COLOR
        float luma=dot(diffuseColor.rgb,vec3(.213,.715,.072));
        float weave=2.35*luma/(luma+1.35*fabricY);
        vec3 yarn=vColor.rgb*weave;
        // Choose stable denim, charcoal and sand colours per outfit.
        // Neither moving closer nor instance culling changes a swatch.
        float dye=fract(dot(vColor.rgb,vec3(5.193,11.427,2.139)));
        // Use the resting cloth coordinates, so detail stays sewn to the
        // garment during the whole stride. Fade narrow stripes before they
        // alias or turn into a wide block of colour from across the street.
        float weaveCode=fract(dot(vColor.rgb,vec3(13.92,7.18,12.92)));
        float band=(cut.y+.013*sin(9.*cut.x+7.*cut.z))*(weaveCode<.21?13.5:5.2);
        float footprint=max(.001,fwidth(band));
        float distanceFromStripe=abs(fract(band)-.5);
        float stripe=1.-smoothstep(.084-.5*footprint,.084+.5*footprint,distanceFromStripe);
        float thread=clamp(1.-smoothstep(.19,.64,footprint),0.,1.);
        vec3 threadColour=mix(vec3(.67,.66,.58),vec3(.037,.062,.109),
                         smoothstep(.16,.31,dot(vColor.rgb,vec3(.212,.716,.072))));
        yarn=mix(yarn,threadColour*weave,.67*step(weaveCode,.29)*stripe*thread);
        float fold=2.7*luma/(luma+.198);
        vec3 lower=mix(vec3(.032,.044,.064),vec3(.137,.143,.145),smoothstep(.43,.78,dye));
        lower=mix(lower,vec3(.305,.247,.165),smoothstep(.77,.95,dye))*fold;
        lower=mix(diffuseColor.rgb,lower,.92*smoothstep(.16,.42,dye));
        diffuseColor.rgb=mix(diffuseColor.rgb,yarn,max(cloth,0.)*.95);
        diffuseColor.rgb=mix(diffuseColor.rgb,lower,max(-cloth,0.));
      #endif
      `,
      );
  };
  const actor = new T.Mesh(g, material);
  const inst = new T.InstancedMesh(g, material, 24);
  registerBlocker(inst, 0.52);
  group.add(inst);
  // Simplified at less than ~40 pixels per actor. Near pedestrians and
  // their clothing retain all original facets.
  if (casting) indexLevel(inst, count, casting.length, 42);
  inst.frustumCulled = false;
  inst.castShadow = inst.receiveShadow = true;
  inst.setMorphAt(0, actor);
  inst.setColorAt(0, new T.Color());
  inst.count = 0;
  return { inst, actor, contact, end: end + 2 * count };
}
export function pedestrians(
  group: T.Group,
  axis: (s: number) => number,
  ground: (s: number) => number,
  clear: (s: number, d: number) => boolean,
  shadow: T.MeshBasicMaterial,
  { body: data, shadows }: Actors,
  maps: T.Texture[],
  placed?: (
    style: number,
    phase: number,
    pose: T.Matrix4,
    color: T.Color,
  ) => void,
) {
  const bytes = new DataView(data);
  let start = 0;
  const actors = maps.map((map, i) => {
    const model = mesh(bytes, start, map, i, group, shadows[i]);
    start = model.end;
    return model;
  });
  if (start !== data.byteLength) throw Error("Unexpected character data");
  const shade = shadow.clone();
  // The sun can project the head and shoulders past the narrow ankle
  // shadows. Add a broad, soft ambient lobe immediately below the body,
  // and stronger contact directly at each sole, all in the same draw.
  shade.opacity = 0.62;
  shade.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <color_fragment>",
      `
      #ifdef USE_COLOR
        diffuseColor.a*=vColor.r;
      #endif
    `,
    );
  };
  const feet = new T.InstancedMesh(
    new T.PlaneGeometry(0.38, 0.55).rotateX(-Math.PI / 2),
    shade,
    24 * actors.length * 3,
  );
  const occlusion = new T.Color();
  feet.setColorAt(0, occlusion);
  feet.frustumCulled = false;
  group.add(feet);
  const matrix = new T.Matrix4(),
    scale = new T.Vector3(),
    origin = new T.Vector3(),
    footMatrix = new T.Matrix4();
  let wardrobe: { model: number; color: T.Color }[] = [];
  let walkers: ReturnType<typeof walkFlow> = [];
  let previousStyle = -1;
  return (
    station: number,
    seconds: number,
    place?: (
      s: number,
      side: number,
      dir: number,
      id: number,
    ) => ({ x: number; z: number; yaw: number } & Footing) | undefined,
    style = 0,
  ) => {
    for (const { inst } of actors) inst.count = 0;
    feet.count = 0;
    if (style !== previousStyle) {
      walkers = walkFlow(style);
      wardrobe = walkers.map((_, i) => {
        const { model, shirt } = outfit(style, i);
        return { model, color: new T.Color(shirt) };
      });
      previousStyle = style;
    }
    for (let i = 0; i < walkers.length; i++) {
      const person = i + style;
      const pedestrian = walkers[i];
      const { dir, side } = pedestrian;
      const travelled = walkingDistance(pedestrian, seconds);
      const s = walkingStation(pedestrian, travelled, station);
      if (Math.abs(s - station) > (innerWidth < 800 ? 46 : 66)) continue;
      const { model, color } = wardrobe[i];
      const { inst, actor, contact } = actors[model];
      const pos = place?.(s, side, dir, i);
      if (place && !pos) continue;
      const u = side * (dir === 1 ? 6.46 : 7.32);
      const x = pos?.x ?? axis(s) + u,
        y = pos?.y ?? ground(s) + (clear(Math.floor(s), 3.5) ? 0.13 : 0);
      const h = 1 + 0.052 * Math.sin(person * 12.75);
      matrix
        .makeRotationY(
          (pos?.yaw ??
            (dir === 1 ? Math.PI : 0) +
              Math.atan((axis(s - 1) - axis(s + 1)) * 0.5)) +
            0.036 * Math.sin(i * 17.2 + seconds * 1.39),
        )
        .scale(scale.set(h * (1 + 0.072 * Math.sin(i * 4.33)), h, h))
        .setPosition(x, y + 0.001, pos?.z ?? -s);
      const slopeZ = pos?.slopeZ ?? ground(s - 0.5) - ground(s + 0.5);
      stand(matrix, pos?.slopeX ?? 0, slopeZ);
      const phase =
          frames *
          T.MathUtils.euclideanModulo(travelled / (1.14 * h) + i * 0.127, 1),
        a = Math.floor(phase);
      const morph = actor.morphTargetInfluences!;
      morph.fill(0);
      morph[a] = 1 - (phase - a);
      morph[(a + 1) % frames] = phase - a;
      inst.setMorphAt(inst.count, actor);
      inst.setColorAt(inst.count, color);
      inst.setMatrixAt(inst.count++, matrix);
      placed?.(model, phase, matrix, color);
      origin.set(0, 0.005, 0.038).applyMatrix4(matrix);
      feet.setColorAt(feet.count, occlusion.setScalar(0.42));
      feet.setMatrixAt(
        feet.count++,
        footMatrix
          .copy(matrix)
          .scale(scale.set(2.55, 1, 2.15))
          .setPosition(origin),
      );
      // Follow the weighted heel / toe contact of the same two morph poses.
      for (let d = 0; d < 2; d++) {
        const f = contact[2 * a + d],
          b = contact[2 * ((a + 1) % frames) + d],
          w = phase - a;
        const lift = T.MathUtils.lerp(f.lift, b.lift, w);
        origin
          .set(
            T.MathUtils.lerp(f.x, b.x, w),
            0.006,
            T.MathUtils.lerp(f.z, b.z, w),
          )
          .applyMatrix4(matrix);
        if (!pos)
          origin.y =
            ground(-origin.z) +
            (clear(Math.floor(-origin.z), 3.5) ? 0.137 : 0.007);
        feet.setColorAt(feet.count, occlusion.setScalar(1 - 9.8 * lift));
        feet.setMatrixAt(
          feet.count++,
          footMatrix
            .copy(matrix)
            .scale(scale.setScalar(1 - 8 * lift))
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
    feet.instanceColor!.needsUpdate = true;
    return feet.count / 3;
  };
}
