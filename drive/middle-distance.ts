import * as T from "three";
import { vegetationAt, landRevision, coverAt } from "./relief.ts";
import { streetImage } from "./drive-assets.ts";

import { settlement, type Neighbours } from "./distant-houses.ts";

type Height = (x: number, z: number) => number;
type Route = {
  length: number;
  t: number;
  at: (fraction: number) => { x: number; z: number };
};
export function streetHorizon(
  scene: T.Scene,
  height: Height,
  redraw: () => void,
) {
  const shell = new T.Mesh(
    new T.BufferGeometry(),
    new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
  );
  shell.material.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying vec3 metric;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `
  #include <begin_vertex>
  metric=position*69.;
  `,
      );
    s.fragmentShader =
      "varying vec3 metric;\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
   #include <color_fragment>
   vec2 rows=vec2((metric.x+metric.z)*.33,metric.y*.3);
   vec2 footprint=fwidth(rows);
   vec2 uv=abs(fract(rows)-.5);
   vec2 edge=smoothstep(vec2(.26)-.37*footprint,vec2(.305)+.37*footprint,uv);
   float mask=(1.-edge.x)*(1.-edge.y);
   float detail=1.-smoothstep(.3,1.2,length(footprint));
   diffuseColor.rgb*=1.-.53*mix(.33,mask,detail)*(1.-smoothstep(.44,.76,abs(dot(normalize(vNormal),viewMatrix[1].xyz))));
  `,
        )
        .replace(
          "#include <fog_fragment>",
          `
       #ifdef USE_FOG
        float amount=1.-exp(-(.145+max(0.,fogDensity-.15)*1.42)*fogDensity*vFogDepth);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,amount);
       #endif`,
        );
  };
  shell.frustumCulled = false;
  shell.visible = false;
  scene.add(shell);
  let cull: ((cam: T.Camera) => void) | undefined;
  let stamp = "",
    plants = "",
    houses = 0;
  const mobile = innerWidth < 800;
  // Spatially anchored clusters occupy only cells supported by actual canopy
  // cover. They supplement the close-up plants past the local 3D budget.
  const capacity = mobile ? 3400 : 5700;
  const g = new T.InstancedBufferGeometry();
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  const roots = new T.InstancedBufferAttribute(
    new Float32Array(4 * capacity),
    4,
  );
  g.setAttribute("root", roots);
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = 0;
  const groves = new T.Mesh(
    g,
    new T.ShaderMaterial({
      uniforms: {
        grove: { value: streetImage("street/grove.webp", "#627455", redraw) },
        air: { value: new T.Color() },
        mist: { value: 0.15 },
        strength: { value: 1 },
      },
      vertexShader: `
     attribute vec4 root;
     varying vec2 leafUV;
     varying float brightness,eyeD;
     void main(){
       vec3 ray=root.xyz-cameraPosition;
       eyeD=length(ray.xz);
       float seed=fract(root.w);
       float size=floor(root.w)/690.;
       vec3 right=vec3(-ray.z,0.,ray.x)/max(.01,eyeD);
       vec3 v=root.xyz+right*position.x*size*.83;
       v.y+=size*(position.y*1.38-.28);
       vec2 local=vec2(.5+position.x*(seed<.44?-.49:.49),position.y*.984+.009);
       float tree=floor(fract(seed*7.)*3.);
       float shrub=step(.57,seed);
       leafUV=vec2((local.x+mix(tree,min(1.,tree),shrub))/3.,.5*(1.-shrub)+.5*local.y);
       brightness=(.69+seed*.52)*(.17+.83*position.y);
       gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);
     }`,
      fragmentShader: `
     uniform sampler2D grove;
     uniform vec3 air;
     uniform float mist,strength;
     varying vec2 leafUV;
     varying float brightness,eyeD;
     void main(){
       vec4 leaf=texture2D(grove,leafUV,-.45);
       float band=smoothstep(1.81,2.45,eyeD)*(1.-smoothstep(7.7,9.35,eyeD));
       if(band*leaf.a<.23)discard;
       vec3 canopy=mix(leaf.rgb*vec3(.73,1.2,.82),vec3(.03,.082,.041),.32)*brightness*strength;
       float clarity=.984*exp(-eyeD*mist*(.103+max(0.,mist-.15)*1.56));
       gl_FragColor=vec4(mix(air*.78,canopy,clarity),1.);
       #include <tonemapping_fragment>
       #include <colorspace_fragment>
     }`,
    }),
  );
  groves.frustumCulled = false;
  scene.add(groves);
  let leg: Route["at"] | undefined;
  const field = new Float32Array(4 * capacity);
  const clip = new T.Frustum(),
    pv = new T.Matrix4();
  const crown = new T.Sphere(new T.Vector3(), 0.29);
  let stands = 0;
  function populate(x: number, z: number, route: Route) {
    // An approximate crown must never cover the known path. Use a spatial
    // set instead of querying the entire trip for every distant cluster.
    const avoid = new Set<number>();
    for (let i = -725; i <= 725; i += 6) {
      const t = route.t + i / route.length;
      if (t < 0 || t > 1) continue;
      const a = route.at(t);
      const u = Math.floor(a.x * 6),
        v = Math.floor(a.z * 6);
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++) avoid.add((u + dx) * 131072 + v + dz);
    }
    let count = 0;
    const cx = Math.round(x * 6),
      cz = Math.round(z * 6);
    // Walk outward on the grid to keep nearest stands under pressure.
    for (let r = 7; r <= 62 && count < capacity; r++) {
      for (let k = -r; k < r && count < capacity; k++) {
        for (let face = 0; face < 4 && count < capacity; face++) {
          const i =
              cx + (face === 0 ? k : face === 1 ? r : face === 2 ? -k : -r),
            j = cz + (face === 0 ? -r : face === 1 ? k : face === 2 ? r : -k);
          const seed = (Math.imul(i, 29508177) ^ Math.imul(j, 63284231)) >>> 0;
          const u = (i + 0.12 + (seed % 83) * 0.0092) / 6,
            v = (j + 0.15 + ((seed >>> 11) % 71) * 0.0098) / 6;
          const d = (u - x) ** 2 + (v - z) ** 2;
          if (d < 1.12 ** 2 || d > 10 ** 2 || avoid.has(i * 131072 + j))
            continue;
          const cover = coverAt(u, v);
          if (cover !== 10 && cover !== 95 && cover !== 20) continue;
          const use = vegetationAt(u, v);
          if (use !== 2 && !(cover === 20 && use === 1)) continue;
          const h = cover === 20 ? 28 + (seed % 26) : 60 + (seed % 73);
          roots.setXYZW(
            count++,
            u,
            height(u, v),
            v,
            h + ((seed >>> 6) % 1000) / 1000,
          );
        }
      }
    }
    stands = count;
    field.set(roots.array.subarray(0, count * 4));
  }
  function select(cam: T.Camera) {
    clip.setFromProjectionMatrix(
      pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    let count = 0;
    for (let i = 0; i < 4 * stands; i += 4) {
      crown.center.set(field[i], field[i + 1], field[i + 2]);
      if (clip.intersectsSphere(crown)) {
        roots.setXYZW(
          count++,
          field[i],
          field[i + 1],
          field[i + 2],
          field[i + 3],
        );
      }
    }
    g.instanceCount = count;
    roots.clearUpdateRanges();
    if (count) roots.addUpdateRange(0, count * 4);
    roots.needsUpdate = true;
  }
  return (
    cam: T.Camera,
    canvas: HTMLCanvasElement,
    spread: Neighbours,
    sun: T.DirectionalLight,
  ) => {
    const { x, z } = cam.position;
    const local = [Math.floor(x / 4), Math.floor(z / 4), spread.revision].join(
      "/",
    );
    if (stamp !== local) {
      stamp = local;
      const { geometry, count, select } = settlement(
        x,
        z,
        spread,
        height,
        mobile ? 380 : 720,
      );
      shell.geometry.dispose();
      shell.geometry = geometry;
      shell.visible = count > 0;
      houses = count;
      cull = select;
    }
    cull?.(cam);
    const route = cam.userData.road as Route;
    const key = Math.round(x) + ":" + Math.round(z) + ":" + landRevision;
    if (route && (plants !== key || leg !== route.at)) {
      leg = route.at;
      plants = key;
      populate(x, z, route);
    }
    select(cam);
    if (scene.fog instanceof T.FogExp2) {
      groves.material.uniforms.air.value.copy(scene.fog.color);
      groves.material.uniforms.mist.value = scene.fog.density;
    }
    groves.material.uniforms.strength.value = 0.14 + 0.22 * sun.intensity;
    groves.visible = g.instanceCount > 0;
    if (canvas.dataset.farHouses !== String(houses))
      canvas.dataset.farHouses = String(houses);
    if (canvas.dataset.farGroves !== String(g.instanceCount))
      canvas.dataset.farGroves = String(g.instanceCount);
  };
}
