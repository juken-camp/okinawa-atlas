import type { Matrix4, Color, WebGLProgramParametersWithUniforms } from "three";

// One feed per tour iframe, cleared on every actual scenery update. These
// are the real animated instances, not a second flow of decorative traffic.
const capacity = 6;
// A car subtends more of a pane than a pedestrian at the same range.
// We use a fixed area ratio so turning a corner cannot reorder the feed.
const carArea = 3.25;
export function movingMirrors() {
  const data = new Float32Array(capacity * 8);
  const scores = new Float32Array(capacity);
  const cutoff = { value: 0 };
  const count = { value: 0 };
  let cx = 0,
    cy = 0,
    cz = 0;
  function begin(x: number, y: number, z: number) {
    cx = x;
    cy = y;
    cz = z;
    count.value = 0;
    cutoff.value = 0;
  }
  function add(
    x: number,
    y: number,
    z: number,
    kind: number,
    yaw: number,
    phase: number,
    tint: number,
    scale: number,
  ) {
    x -= cx;
    y -= cy;
    z -= cz;
    const d2 = x * x + y * y + z * z;
    if (
      !(d2 < 34 * 34) ||
      !(scale > 0) ||
      Math.abs(y) > 9 ||
      !Number.isFinite(yaw + phase + scale + tint) ||
      tint < 0 ||
      tint > 0xffffff ||
      !Number.isInteger(kind) ||
      kind < 0 ||
      kind > 6
    )
      return;
    const score = d2 / (kind < 3 ? carArea : 1);
    let i = count.value;
    if (i === capacity) {
      i = 0;
      for (let j = 1; j < capacity; j++) if (scores[j] > scores[i]) i = j;
      // Fade the last visible pose before another one takes its place.
      // Track the best omitted candidate regardless of submission order.
      const omitted = Math.max(score, scores[i]);
      cutoff.value = Math.max(cutoff.value, 1 / Math.max(omitted, 0.01));
      if (score >= scores[i]) return;
    } else count.value++;
    scores[i] = score;
    const k = i * 8;
    data[k] = x;
    data[k + 1] = y;
    data[k + 2] = z;
    data[k + 3] = kind;
    data[k + 4] = yaw;
    data[k + 5] = phase;
    data[k + 6] = tint;
    data[k + 7] = scale;
  }
  function walker(
    index: number,
    phase: number,
    matrix: Matrix4,
    color: Color,
    ox: number,
    oz: number,
  ) {
    const m = matrix.elements;
    add(
      m[12] + ox,
      m[13],
      m[14] + oz,
      3 + index,
      Math.atan2(m[8], m[10]),
      phase,
      color.getHex(),
      m[5],
    );
  }
  return { data, count, cutoff, begin, add, walker };
}
export const motion = movingMirrors();

export function movingGlass(shader: WebGLProgramParametersWithUniforms) {
  Object.assign(shader.uniforms, {
    motionCount: motion.count,
    motionCutoff: motion.cutoff,
    motionViews: { value: motion.data },
  });
  // The moving poses use the lower part of the tree atlas. Insert the
  // helpers *after* its sampler declaration. A cached 384 x 288 tree-only
  // atlas must still show its trees, with no substitute image on failure.
  shader.fragmentShader = shader.fragmentShader.replace(
    "uniform float treeCount;",
    `uniform float treeCount;
    uniform int motionCount;
    uniform float motionCutoff;
    uniform vec4 motionViews[${capacity * 2}];

    vec4 driftView(float kind,float view,float phase,vec2 metres){
      bool walking=kind>2.5;
      // A 96 x 48 strip has 4 columns and 9 rows, a 24 x 48 strip has
      // 16 columns and 12 rows. In both cases each pixel is square.
      float width=walking?24.:96.;
      float col,row;
      if(walking){
        col=mod(phase,2.)*8.+view;
        row=(kind-3.)*3.+floor(.5*phase);
      }else{
        col=mod(view,4.);
        row=kind*3.+floor(view*.25);
      }
      vec2 texel=vec2(width*(col+.5), (walking?720.:288.) + 48.*(row+.5));
      texel+=metres*vec2(1.,-1.)*(walking?24./1.12:96./5.8);
      return textureLod(speciesImages,vec2(texel.x/384.,1.-texel.y/1296.),0.);
    }
    vec3 crossingImage(vec3 eye,vec3 ray,inout float stopAt,vec3 sceneColor){
      float eyeM=length(eye)*69.;
      if(motionCount==0 || eyeM>34. || abs(ray.y)>.68 ||
         textureSize(speciesImages,0).y!=1296)return sceneColor;
      vec3 surface=vec3(vec4(eye,0.)*viewMatrix)*69.;
      // Reflect the observer across the local pane. The same car must
      // keep its aspect ratio even when the viewer walks past the window.
      vec2 virtualEye=surface.xz-ray.xz*eyeM;
      vec3 result=sceneColor;
      float closeBy=stopAt;
      for(int i=0;i<${capacity};i++){
        if(i>=motionCount)break;
        vec4 place=motionViews[2*i];
        bool walking=place.w>2.5;
        float occupancy=motionCutoff*dot(place.xyz,place.xyz)/(walking?1.:${carArea});
        if(occupancy>=1.)continue;
        vec3 d=place.xyz-surface;
        float distanceM=dot(d.xz,ray.xz)/dot(ray.xz,ray.xz);
        if(distanceM<.02||distanceM>min(closeBy+3.,34.))continue;
        vec2 delta=d.xz-ray.xz*distanceM;
        if(dot(delta,delta)>(walking?.52:8.42))continue;
        vec2 normal=place.xz-virtualEye;
        float n2=dot(normal,normal);
        if(n2<.01)continue;
        normal*=inversesqrt(n2);
        float depth=dot(d.xz,normal)/max(.05,dot(ray.xz,normal));
        if(depth<.05 || depth>=min(closeBy,31.))continue;
        vec4 state=motionViews[2*i+1];
        vec2 p=vec2(dot(d.xz-ray.xz*depth,vec2(normal.y,-normal.x)),ray.y*depth-d.y);
        if(walking){
          p/=state.w;
          p.y-=.9;
        }else p.y-=.5*state.w;
        if(abs(p.x)>(walking?.536:2.83)||abs(p.y)>1.96)continue;
        float bearing=atan(normal.x,normal.y)-state.x;
        if(!walking)p.y+=p.x*sin(bearing)*state.y;
        if(abs(p.y)>(walking?1.07:1.38))continue;
        float view=fract(bearing*.159154943092)*(walking?8.:12.);
        float cycle=walking?mod(state.y*.5,6.):view;
        float from=walking?mod(floor(view+.5),8.):floor(view);
        float to=walking?from:mod(from+1.,12.);
        float stepA=walking?floor(cycle):0.;
        vec4 first=driftView(place.w,from,stepA,p);
        vec4 second=driftView(place.w,to,mod(stepA+1.,6.),p);
        float blend=walking?smoothstep(.06,.94,fract(cycle)):smoothstep(.26,.74,fract(cycle));
        vec4 pixel=mix(first,second,blend);
        if(pixel.a<.055)continue;
        float alpha=pixel.a*(1.-smoothstep(21.,31.,depth))*(1.-smoothstep(21.,34.,eyeM))
                   *(1.-smoothstep(27.,34.,length(place.xyz)))*smoothstep(.05,.46,depth);
        alpha*=1.-smoothstep(.66,1.,occupancy);
        if(alpha<.01)continue;
        vec3 paint=mod(floor(state.z/vec3(65536.,256.,1.)),256.)/255.;
        paint=pow(paint,vec3(2.2));
        // Blender's green channel stores coloured paint or shirt intensity.
        // Preserve hair, faces, trousers, wheels, glass and headlamps.
        vec3 base=pixel.rgb;
        float cloth=max(0.,base.g-max(base.r,base.b)-.002);
        base.g-=cloth;
        base+=cloth*paint*(walking?1.79:1.18);
        base=base*vec3(.91,.98,1.04)+vec3(.007,.009,.012);
        result=mix(sceneColor,base,alpha*.96);
        closeBy=depth;
      }
      stopAt=closeBy;
      return result;
    }
    `,
  );
}
