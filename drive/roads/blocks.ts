// surface=paving_stones provides the surface family, not a laying plan.
// Render a 100 x 200 mm module in running bond. Both directions of a
// painted stroke can share the eight metre phase. Evaluate the joints
// in metres and integrate across a pixel before lighting the bevel.
export const pavingStones = `
 vec4 paverFinish(vec2 p,vec2 footprint){
   vec2 size=vec2(.1,.2);
   vec2 span=max(footprint,vec2(.0005));
   vec2 uv=p/size;
   float shift=mod(floor(uv.x),2.)*.5;
   uv.y+=shift;
   vec2 cell=floor(uv);
   vec2 local=fract(uv)-.5;
   // Mirror the stone numbers around the ends of a stroke. Reversing
   // its direction must not darken a different set of pavers.
   float brick=abs(mod(cell.y+.5-shift,40.)-20.);
   vec3 seed=fract(vec3(cell.x,brick,cell.x)*vec3(.1031,.103,.0973));
   seed+=dot(seed,seed.yzx+33.33);
   float shade=fract((seed.x+seed.y)*seed.z)-.5;
   vec2 gap=(.5-abs(local))*size;
   vec2 area=clamp(.5+(.002-gap)/span,0.,1.)-clamp(.5+(-.002-gap)/span,0.,1.);
   vec2 fine=1.-smoothstep(.16*size,.74*size,span);
   vec2 joint=mix(.004/size,area,fine);
   float seam=joint.x+joint.y*(1.-joint.x);
   vec2 bevel=sign(local)*(1.-smoothstep(vec2(.002),vec2(.007)+span*.32,gap))
               *fine*min(vec2(1.),.006/span);
   float tone=(1.+shade*.13*min(fine.x,fine.y))*(1.-.48*seam);
   return vec4(tone,.82+.11*seam+.09*shade*min(fine.x,fine.y),.47*bevel);
 }
`;
