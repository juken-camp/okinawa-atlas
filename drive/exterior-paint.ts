import { inferredUse, type appearance } from "./frontage.ts";

// Illustrative paint on unrecorded plaster only. These are multipliers
// in linear light, relative to the same weathered wall, not RGB photos.
const lime = [
  [1.49, 1.56, 1.61], [1.28, 1.36, 1.44], [.94, 1.27, 1.24], [1.28, 1.07, .91],
  [1.09, 1.12, 1.17], [1.25, 1.18, 1.58], [1.54, 1.54, 1.47], [1.01, 1.17, 1.3],
] as const;
export function exteriorPaint(
  b: number[], style: ReturnType<typeof appearance>, seed: number, wall = -1,
) {
  if (wall >= 0 || style.schoolArea || style.industrial || style.parapet ||
      (style.entrance !== 2 && style.entrance !== 4) || !inferredUse(b)) return;
  // Same key as the wall, including physical piers and balustrades. Never
  // choose a different colour at a corner, at night or on a tile reload.
  return lime[((seed >>> 6) % 127) & 7];
}

// The colour pass still has one exact bit free on its positive IDs.
// At each vertex move it into the unused Z for positive panels, before
// the office, gallery and room IDs are decoded or rounded.
export const paintBit = 8388608;
const paintable = "renderMask*(1.-hasEntry)*(1.-smoothstep(.0,.09,pane))";
// Restore some sun visibility on the render where the real overhang
// already casts a shadow. The sky still sees the recess. On a photograph
// the ledge is shaded in the source too, so reduce the broad wash there.
// Keep the contact and the narrow drains at the window corners.
export const paintExposure = `
          float lipWash=1.;
          if(wallCoord.z>.5){
            float overlap=${paintable}*smoothstep(.001,.037,facade.y);
            float prelit=!curtain&&role<4.5?1.:0.;
            float skyAO=mix(ao,1.,overlap*(.26+.24*prelit));
            ao=mix(ao,1.,overlap*(.76-.08*corner));
            paintSky=skyAO/max(.001,ao);
            lipWash-=overlap*(.32+.32*prelit+.14*under);
          }
`;
export const paintedPlaster = `
          if(wallCoord.z>.5){
            const vec3 finish[8]=vec3[8](
              ${lime.map(rgb => "vec3("+rgb.join(",")+")").join(", ")}
            );
            vec3 pigment=finish[int(mod(floor(mod(packedFace,512.)*.25),8.))];
            // Exclude openings, doors, fittings, buried cement, and damp
            // runs. As a coating ages, the aggregate shows through.
            float cover=${paintable}
              *smoothstep(.0,.055,facade.y)*(1.-.59*porousFilm);
            float film=cover*(1.-.38*salt);
            vec3 coated=min(vec3(.945),diffuseColor.rgb*pigment);
            diffuseColor.rgb=mix(diffuseColor.rgb,coated,film);
            sealedFace=film*smoothstep(.97,1.49,dot(pigment,vec3(.26,.62,.12)));
          }
`;
