import * as T from "three";
import type { Station } from "./openings.ts";
import { wet } from "../light";

// Fine vertical steel members between solid posts. An oblique view of a
// narrow bar shows its side as well as the face. Integrate that area over
// the pixel footprint; a hard discard flashes badly in the distance.
export function pickets(scene: T.Scene) {
  const material = new T.MeshStandardMaterial({
    color: 0xbac4c5,
    roughness: 0.62,
    metalness: 0.15,
    flatShading: true,
    side: T.DoubleSide,
    transparent: true,
    forceSinglePass: true,
    depthWrite: false,
  });
  material.onBeforeCompile = (s) => {
    s.uniforms.wet = wet;
    s.vertexShader =
      "varying vec2 bar;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nbar=uv;",
      );
    s.fragmentShader =
      "varying vec2 bar; uniform float wet;\n" +
      s.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `
    #include <roughnessmap_fragment>
    vec2 bdx=dFdx(bar),bdy=dFdy(bar);
    vec3 face=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
    float cosA=abs(dot(face,normalize(vViewPosition)));
    float pitch=dot(vec2(bdx.x,bdy.x),vec2(bdx.x,bdy.x));
    float c=clamp(.155+.115*sqrt(max(0.,1.-cosA*cosA))/max(.16,cosA),.155,.84);
    float px=clamp(sqrt(pitch),.002,1.);
    float d=abs(fract(bar.x)-.5);
    float a=clamp((.5*c-d)/px+.5,0.,1.)*min(1.,c/px);
    diffuseColor.a*=mix(a,c,smoothstep(.34,.96,px));
    diffuseColor.rgb*=mix(.64,1.,smoothstep(.02,.22,bar.y))*(.88+.12*cosA);
    roughnessFactor-=.16*wet;`,
      );
  };
  const mesh = new T.Mesh(new T.BufferGeometry(), material);
  mesh.name = "bridge-pickets";
  mesh.scale.setScalar(1 / 69);
  mesh.renderOrder = 12;
  mesh.visible = false;
  scene.add(mesh);
  const position: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  return {
    edge(
      s: Station,
      ox: number,
      oz: number,
      y: number,
      r: number,
      start: boolean,
    ) {
      const k = position.length / 3;
      const x = (s.x - ox) * 69 + s.nx * r,
        z = (s.z - oz) * 69 + s.nz * r;
      position.push(x, y + 0.31, z, x, y + 1.17, z);
      // Along a bridge the phase is fixed to the structure, including
      // after a seek or a trip in the opposite direction.
      const t = (s.span?.m ?? s.m) / 0.16667;
      uv.push(t, 0, t, 1);
      if (!start) idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
    },
    finish(x: number, z: number) {
      if (!idx.length && !mesh.visible) return;
      mesh.geometry.dispose();
      const g = (mesh.geometry = new T.BufferGeometry());
      g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
      g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      mesh.position.set(x, 0, z);
      mesh.visible = !!idx.length;
      position.length = uv.length = idx.length = 0;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
export type Pickets = ReturnType<typeof pickets>;
