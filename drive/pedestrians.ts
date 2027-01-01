import {
  headDetail,
  poseDetail,
  readHeadDetail,
  putHeadDetail,
} from "./head-finish.ts";
import { actorDaylight, actorSheen, eyeReflection } from "./skin-light.ts";
import {
  actorSurface,
  putActorShade,
  readActorShade,
} from "./actor-surface.ts";
import { relaxHands } from "./actor-posture.ts";
import { outfit } from "./wardrobe.ts";
import { registerBlocker } from "./emitters.ts";
import { garmentParts, gaitNormals, fitOutfit } from "./garments.ts";
import { walkFlow, walkingDistance, walkingStation } from "./walk-flow.ts";
import { receiveBlockLight } from "./block-light.ts";
import * as T from "three";
import { indexLevel } from "./index-level.ts";
import { stand, type Footing, type Sole } from "./footing.ts";
import { walkPose } from "./walk-pose.ts";

// Four decimated, fully clothed MakeHuman characters. Positions are in
// 0.1 mm units; UV seams have been split during offline export.
type Actors = {
  body: ArrayBuffer;
  shadows: Uint16Array[];
  shade?: Uint8Array[];
  lighting?: Promise<Uint8Array[]>;
  heads?: Int8Array[];
  detail?: Promise<Int8Array[]>;
};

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
    // Load in parallel. A missing or stalled optional bake must not hold
    // the people back once their meshes and shadow indices are ready.
    const request = new AbortController();
    const extra = (file: string) =>
      fetch("./kokusai/" + file, {
        signal: request.signal,
      })
        .then((r) => (r.ok ? r.arrayBuffer() : undefined))
        .catch(() => undefined);
    const bake = extra("walker-occlusion.bin"),
      relief = extra("walker-skin.bin");
    source = Promise.all([body, depth])
      .then(([body, shadows]) => {
        // Start walking with a valid roughness map even if the extra
        // light and normal records are still in flight. Avoid a permanent loss of detail
        // on a busy phone, and don't gate the first frame on the bake.
        const result: Actors = { body, shadows, shade: [], heads: [] };
        const limit = setTimeout(() => request.abort(), 8000);
        result.lighting = bake.then((data) => {
          return (result.shade = readActorShade(body, data));
        });
        result.detail = relief.then(
          (data) => (result.heads = readHeadDetail(body, data)),
        );
        void Promise.all([bake, relief]).then(() => clearTimeout(limit));
        return result;
      })
      .catch((e) => {
        request.abort();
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
function mesh(
  bytes: DataView,
  start: number,
  map: T.Texture,
  style: number,
  group: T.Group,
  shadow?: Uint16Array,
  shade?: Uint8Array,
  relief?: Int8Array,
) {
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
  fitOutfit(base, kinds, clothes, style);
  relaxHands(base, kinds, arm, style);
  const casting =
    shadow?.[0] === n && shadow[1] < count ? shadow.subarray(2) : undefined;
  const indices = casting ? new Uint16Array(count + casting.length) : original;
  if (casting) {
    indices.set(original);
    indices.set(casting, count);
    g.setDrawRange(0, count);
  }
  g.setIndex(new T.BufferAttribute(original, 1));
  g.setAttribute(
    "headFinish",
    new T.BufferAttribute(headDetail(kinds, relief), 4),
  );
  g.setAttribute("uv", new T.BufferAttribute(uv, 2));
  g.setAttribute("garment", new T.BufferAttribute(clothes, 1));
  g.setAttribute("position", new T.BufferAttribute(base, 3));
  g.setAttribute(
    "finish",
    new T.BufferAttribute(actorSurface(kinds, shade), 2, true),
  );
  // Only the full-resolution pass contributes to the normals.
  g.computeVertexNormals();
  if (casting) g.setIndex(new T.BufferAttribute(indices, 1));
  const contact: Sole[] = [];
  g.morphAttributes.position = Array.from({ length: frames }, (_, frame) => {
    const result = walkPose(base, arm, clothes, style, frame / frames);
    contact.push(...result.contact);
    return new T.BufferAttribute(result.pose, 3);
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
      "attribute float garment; attribute vec2 finish; attribute vec4 headFinish; varying vec3 surface; varying vec4 cut;\n" +
      s.vertexShader
        .replace("#include <morphnormal_vertex>", poseDetail)
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nsurface=vec3(garment,finish);cut=vec4(position,headFinish.w);",
        );
    s.fragmentShader =
      "uniform float fabricY; varying vec3 surface; varying vec4 cut;\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
      // Fragment shaders in r180 receive USE_COLOR for instanced colours.
      #ifdef USE_COLOR
        float cloth=surface.x;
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
        )
        .replace("#include <lights_physical_pars_fragment>", actorDaylight)
        .replace("#include <roughnessmap_fragment>", actorSheen)
        // Only the indirect fill receives the baked contact term. The
        // existing sun, cast shadows and local window lighting stay live.
        .replace(
          "#include <aomap_fragment>",
          `
        #include <aomap_fragment>
        ${eyeReflection}
        reflectedLight.indirectDiffuse*=1.-surface.y;
        reflectedLight.indirectSpecular*=1.-surface.y;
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
  { body: data, shadows, shade: contactShade, lighting, heads, detail }: Actors,
  maps: T.Texture[],
  placed?: (
    style: number,
    phase: number,
    pose: T.Matrix4,
    color: T.Color,
  ) => void,
  invalidate?: () => void,
) {
  const bytes = new DataView(data);
  let start = 0;
  const actors = maps.map((map, i) => {
    const model = mesh(
      bytes,
      start,
      map,
      i,
      group,
      shadows[i],
      contactShade?.[i],
      heads?.[i],
    );
    start = model.end;
    return model;
  });
  if (start !== data.byteLength) throw Error("Unexpected character data");
  function onUpload<TValue extends Int8Array | Uint8Array>(
    promise: Promise<TValue[]>,
    attributeName: string,
    apply: (array: ArrayLike<number>, values: TValue) => boolean,
  ) {
    if (!actors.length) return;
    // One rig is disposed as a unit. A late result must never upload
    // into a closed session or change a different journey's mesh.
    const owner = actors[0].inst.geometry;
    let closed = false;
    const dispose = () => {
      closed = true;
    };
    owner.addEventListener("dispose", dispose);
    void promise.then((values) => {
      owner.removeEventListener("dispose", dispose);
      if (closed || values.length !== actors.length) return;
      let touched = false;
      actors.forEach(({ inst }, i) => {
        const attribute = inst.geometry.getAttribute(attributeName);
        if (apply(attribute.array, values[i])) {
          attribute.needsUpdate = true;
          touched = true;
        }
      });
      if (touched) invalidate?.();
    });
  }
  if (lighting && !contactShade?.length)
    onUpload(
      lighting,
      "finish",
      (a, values) => a instanceof Uint8Array && putActorShade(a, values),
    );
  if (detail && !heads?.length)
    onUpload(
      detail,
      "headFinish",
      (a, values) => a instanceof Int8Array && putHeadDetail(a, values),
    );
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
