import * as T from "three";
import { leafResponse } from "./canopy-light.ts";
import { indexLevel } from "./index-level.ts";

// Wind is local scene time: independent of route scrubbing and accelerated
// replay. No idle redraws or autonomous timers. The depth pass sees the
// exact same deformation as the colour pass.
export const windClock = { value: 0 };
const gust = { value: 1 };
export function nextGust(seconds: number, rain: boolean) {
  windClock.value += seconds;
  gust.value = rain ? 1.85 : 1;
}
type Branch = "palm" | "leaf" | "hedge";
const prepared = new WeakSet<T.Material>();

export function breeze(
  mesh: T.InstancedMesh,
  kind: Branch,
  recentered = false,
) {
  // The leaf hue and wind phase stay anchored when retiling changes the
  // local origin. Pilot meshes already have their own metre coordinates.
  const base = recentered
    ? "(instanceMatrix[3].xz+modelMatrix[3].xz)"
    : "instanceMatrix[3].xz";
  const original = mesh.material as T.MeshStandardMaterial;
  const leaves = kind === "leaf";
  // A crown can cover the same pixel many times. These nonmetallic
  // cutouts scatter skylight on both sides of the leaf instead of doing
  // a glossy PMREM lookup per overlapping leaf. Bark retains full PBR.
  const m = leaves
    ? new T.MeshLambertMaterial({
        map: original.map,
        side: original.side,
        color: original.color,
        alphaTest: original.alphaTest,
        name: original.name,
      })
    : original;
  if (leaves) {
    mesh.material = m;
    mesh.addEventListener("dispose", () => m.dispose());
  }
  const g = mesh.geometry;
  if (kind === "palm" && g.userData.fine && g.userData.proxy)
    indexLevel(mesh, g.userData.fine, g.userData.proxy, 113);
  if (!g.boundingBox) g.computeBoundingBox();
  const box = g.boundingBox!;
  const h = Math.max(1e-7, box.max.y - box.min.y);
  // The loaded GLBs use KHR_mesh_quantization. Scale movement to the
  // mesh's original attribute range, not to its metre-space bounding box.
  const range = {
    value: new T.Vector3(
      box.min.y,
      1 / h,
      h * (kind === "leaf" ? 0.011 : kind === "palm" ? 0.009 : 0.023),
    ),
  };
  function attach(material: T.Material) {
    const key = material.customProgramCacheKey();
    const previous = material.onBeforeCompile.bind(material);
    material.customProgramCacheKey = () => key + "-breeze-" + kind + (recentered ? "-local" : "");
    material.onBeforeCompile = (s, renderer) => {
      previous(s, renderer);
      Object.assign(s.uniforms, { windSpan: range, windTime: windClock, gust });
      s.vertexShader =
        "uniform vec3 windSpan; uniform float windTime, gust;\n" +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float k=smoothstep(${kind === "palm" ? ".52" : ".02"},1.,(position.y-windSpan.x)*windSpan.y);
          float seed=dot(${base},vec2(.6311,.4136));
          float a=windTime*1.36+seed;
          float flutter=sin(1.74*a+12.*position.z*windSpan.y);
          float b=k*windSpan.z*gust;
          transformed.x+=b*(.81*sin(a)+.31*flutter);
          transformed.z+=b*(.42*cos(.77*a)+.13*flutter);
          ${
            kind === "palm"
              ? `
          // Elastic pinnae. Use the real position in both the shadow
          // and the colour pass so the same frond bends at its base.
          float fan=smoothstep(.21,2.2,length(position.xz-vec2(.06,.16)));
          float frond=dot(position.xz,vec2(1.31,1.04));
          float habit=sin(11.83*seed+frond);
          float sway=(.75*sin(2.*a+frond)+.25*sin(a*3.2+position.y*4.7))*gust;
          transformed.y+=fan*(.19*habit+.071*sway);
          transformed.xz+=fan*(position.xz*.034*habit+vec2(.038,-.023)*sway);`
              : ""
          }
        #endif`,
        );
      if (material === m) leafResponse(s);
      if (material === m && kind === "leaf") {
        // Evaluate the approximate volume at vertices in the GLB's own
        // (possibly quantised) attribute space. Static pivots mean shadows
        // and colour are not relit with every tiny gust.
        const pivot = box.getCenter(new T.Vector3());
        const scale = box.getSize(new T.Vector3());
        scale.set(
          2 / Math.max(1e-7, scale.x),
          2 / h,
          2 / Math.max(1e-7, scale.z),
        );
        s.uniforms.leafPivot = { value: pivot };
        s.uniforms.leafScale = { value: scale };
        s.vertexShader =
          "uniform vec3 leafPivot, leafScale; varying vec2 leafTint; varying vec4 radialLeaf;\n" +
          s.vertexShader.replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
          leafTint=vec2(0.,.5);
          radialLeaf=vec4(0.);
          #ifdef USE_INSTANCING
            leafTint.x=sin(dot(${base},vec2(179.,117.)));
            leafTint.y=clamp((position.y-windSpan.x)*windSpan.y,0.,1.);
            vec3 centreOut=(position-leafPivot)*leafScale;
            float rim=clamp(length(centreOut),0.,1.);
            centreOut.y=max(-.22,.69*centreOut.y);
            vec3 slope=mat3(modelViewMatrix)*mat3(instanceMatrix)*centreOut;
            radialLeaf=vec4(slope*(rim/max(1e-7,length(slope))),rim);
          #endif`,
          );
        s.fragmentShader =
          "varying vec2 leafTint; varying vec4 radialLeaf;\n" +
          s.fragmentShader
            .replace(
              "#include <color_fragment>",
              `#include <color_fragment>
            vec3 plantTone=vec3(.52,.722,.52)+leafTint.x*vec3(.084,.069,-.045);
            // Correct colour loss at alpha-tested mip levels. No change to
            // the foliage silhouette or its cutout in the shadow map.
            vec3 leafColour=max(diffuseColor.rgb,vec3(.048,.126,.024));
            float cavity=mix(.46,1.04,smoothstep(.14,.94,radialLeaf.w));
            diffuseColor.rgb=leafColour*plantTone*mix(.65,1.18,leafTint.y)*cavity;
          `,
            )
            .replace(
              "#include <normal_fragment_maps>",
              `#include <normal_fragment_maps>
            // Diffuse lobes follow the crown, not the edges of each leaf
            // cluster. A little transmitted skylight reaches the lower face.
            normal=normalize(.32*faceDirection*normal+viewMatrix[1].xyz*.73+.64*radialLeaf.xyz);
            // Transmission in the upper canopy. Direct sunlight still
            // casts onto both sides, low foliage stays in shadow.
            totalEmissiveRadiance+=diffuseColor.rgb*(.21+.22*leafTint.y)*(1.-.698*leafNight)*min(vec3(.57),getAmbientLightIrradiance(ambientLightColor)*2.6);
          `,
            );
      }
    };
  }
  if (!prepared.has(m)) {
    attach(m);
    prepared.add(m);
  }
  const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  attach(depth);
  mesh.customDepthMaterial = depth;
  mesh.addEventListener("dispose", () => depth.dispose());
}
