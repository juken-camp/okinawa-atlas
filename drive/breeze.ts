import * as T from "three";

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

export function breeze(mesh: T.InstancedMesh, kind: Branch) {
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
    material.customProgramCacheKey = () => key + "-breeze-" + kind;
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
          float seed=dot(instanceMatrix[3].xz,vec2(.6311,.4136));
          float a=windTime*1.36+seed;
          float flutter=sin(1.74*a+12.*position.z*windSpan.y);
          float b=k*windSpan.z*gust;
          transformed.x+=b*(.81*sin(a)+.31*flutter);
          transformed.z+=b*(.42*cos(.77*a)+.13*flutter);
        #endif`,
        );
      if (material === m && kind === "leaf") {
        s.vertexShader =
          "varying vec2 leafTint;\n" +
          s.vertexShader.replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
          leafTint=vec2(0.,.5);
          #ifdef USE_INSTANCING
            leafTint.x=sin(dot(instanceMatrix[3].xz,vec2(179.,117.)));
            leafTint.y=clamp((position.y-windSpan.x)*windSpan.y,0.,1.);
          #endif`,
          );
        s.fragmentShader =
          "varying vec2 leafTint;\n" +
          s.fragmentShader
            .replace(
              "#include <color_fragment>",
              `#include <color_fragment>
            vec3 plantTone=vec3(.61,.725,.415)+leafTint.x*vec3(.086,.072,-.026);
            // Correct colour loss at alpha-tested mip levels. No change to
            // the foliage silhouette or its cutout in the shadow map.
            vec3 leafColour=max(diffuseColor.rgb,vec3(.048,.126,.024));
            diffuseColor.rgb=leafColour*plantTone*mix(.63,1.19,leafTint.y);
          `,
            )
            .replace(
              "#include <normal_fragment_maps>",
              `#include <normal_fragment_maps>
            // Diffuse lobes follow the crown, not the edges of each leaf
            // cluster. A little transmitted skylight reaches the lower face.
            normal=normalize(.45*faceDirection*normal+viewMatrix[1].xyz*.81);
            // Transmission in the upper canopy. Direct sunlight still
            // casts onto both sides, low foliage stays in shadow.
            totalEmissiveRadiance+=diffuseColor.rgb*(.23+.24*leafTint.y)*min(vec3(.57),getAmbientLightIrradiance(ambientLightColor)*2.6);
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
