import * as T from "three";
import { streetImage } from "./drive-assets";

// The metal fixtures in scenery.ts share a batch. Approximate the nearest
// pair's indirect light in metres, including the wall/roof contact corners,
// without allocating two shadow-casting spotlights every ten metres.
// Only the fallback support boxes use this. An independent lining has its
// own materials and illumination. No changes to route surfaces or heights.
export function backdropLight(boxes: T.InstancedMesh, refresh: () => void) {
  let anchor: T.InstancedBufferAttribute | undefined;
  function attach() {
    const tile = (suffix: string, base: string, colour = false) => {
      const t = streetImage(
        "kokusai/concrete_wall_004" + suffix + ".webp",
        base,
        refresh,
        colour,
      );
      t.wrapS = t.wrapT = T.RepeatWrapping;
      return t;
    };
    const finish = new T.MeshStandardMaterial({
      map: tile("Diffuse", "#aba89b", true),
      normalMap: tile("nor_gl", "#8080ff"),
      normalScale: new T.Vector2(0.56, 0.56),
      roughnessMap: tile("arm", "#ffec00"),
      side: T.DoubleSide,
    });
    finish.onBeforeCompile = (shader) => {
      shader.vertexShader =
        "attribute vec2 fixtureAxis; varying vec3 vRoom;\n" +
        shader.vertexShader.replace(
          "#include <uv_vertex>",
          `
          #include <uv_vertex>
          // Box positions are in [-0.5, 0.5]. The z axis is the tangent.
          vec3 localMetres=position*69.*vec3(length(instanceMatrix[0].xyz),
            length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
          float roof=1.-step(.001,abs(fixtureAxis.y));
          vRoom=vec3(localMetres.z+fixtureAxis.x,localMetres.x+fixtureAxis.y,
                     localMetres.y+mix(2.4,5.1,roof));
          vec2 stWall=vec2(vRoom.x, mix(vRoom.z,vRoom.y,roof))/3.25;
          // Never collapse the UVs on a narrow end face or at the portal.
          if(abs(normal.z)>.5)stWall.x+=localMetres.x/3.25;
          if(abs(normal.y)>.5 && roof<.5)stWall.y+=localMetres.x/3.25;
          if(roof>.5 && abs(normal.y)<.5)stWall.y+=localMetres.y/3.25;
          if(fixtureAxis.y<0.)stWall+=vec2(.274,.64);
          vMapUv=stWall;
          vNormalMapUv=stWall;
          vRoughnessMapUv=stWall;
        `,
        );
      shader.fragmentShader =
        "varying vec3 vRoom;\n" +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
          #include <color_fragment>
          float rise=vRoom.z;
          float base=smoothstep(.035,.42,rise);
          float seam=abs(fract(vRoom.x*.1+.13)-.5)*10.;
          float seamAA=max(.003,fwidth(vRoom.x));
          float joint=(1.-smoothstep(.002,.017+seamAA,seam))*(1.-smoothstep(.05,.3,seamAA));
          vec3 scan=diffuseColor.rgb;
          float wash=clamp(.45+.87*dot(scan,vec3(.24,.64,.12)),.46,1.18);
          float tread=1.-smoothstep(.48,.62,rise+(wash-.68)*.5);
          float crown=smoothstep(3.55,4.92,rise);
          vec3 patina=mix(vec3(1.06,1.04,.99),vec3(.38,.34,.29),tread);
          patina*=mix(1.,.41,crown)*mix(.36,1.,base)*(1.-.37*joint);
          diffuseColor.rgb*=patina*.66;
        `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `
          #include <emissivemap_fragment>
          float along=mod(vRoom.x+5.,10.)-5.;
          vec3 gap=vec3(along,abs(vRoom.y)-1.932,rise-4.8);
          float halo=1./(1.+dot(gap,gap)*.113);
          vec3 bounce=vec3(.087,.079,.068) + vec3(.96,.781,.535)*halo*halo;
          totalEmissiveRadiance+=scan*patina*bounce;
        `,
          )
          .replace(
            "#include <lights_fragment_end>",
            `
          #include <lights_fragment_end>
          // Shielded concrete receives little direct sky or sun. Keep lamp
          // bounce separate from the residual outdoor environment.
          reflectedLight.indirectSpecular*=.085;
          reflectedLight.indirectDiffuse*=.32;
          reflectedLight.directSpecular*=.34;
          reflectedLight.directDiffuse*=.84;
        `,
          );
    };
    (boxes.material as T.Material).dispose();
    boxes.material = finish;
    const a = new T.InstancedBufferAttribute(
      new Float32Array(boxes.instanceMatrix.count * 2),
      2,
    );
    boxes.geometry.setAttribute("fixtureAxis", a);
    boxes.userData.instanceField = "fixtureAxis";
    return a;
  }
  return (metres: number, halfSpan: number) => {
    const i = boxes.count;
    if (i + 3 > boxes.instanceMatrix.count) return;
    anchor ??= attach();
    anchor.setXY(i, metres, -halfSpan);
    anchor.setXY(i + 1, metres, halfSpan);
    anchor.setXY(i + 2, metres, 0);
    if (i === 0) anchor.needsUpdate = true;
  };
}
