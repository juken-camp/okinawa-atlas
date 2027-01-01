import { Vector2, Vector3, Vector4, type Texture } from "three";

// Elevation of the sun in the daylight panorama.
const highSun = 47.85645;

// Assigned by the active scene. Do not capture the daytime texture in a
// material closure: changing weather also changes every reflected sky.
export const reflectedSky = { value: null as Texture | null };
export const sunlight = { value: sunDirection(false, false) };

// The daylight preset is illustrative, not an astronomical ephemeris.
// Keep the visible sun, forward scatter and cast shadows in agreement.
export function sunDirection(pilot: boolean, sunset: boolean) {
  const v = sunset
    ? new Vector3(-2.4, 0, 0.8) // WSW in the Okinawan evening (+x east, -z north).
    : pilot
      ? new Vector3(-1.42, 0, 1.53)
      : new Vector3(-12, 0, -1);
  // At this elevation, 274.76° is near the northernmost afternoon bearing
  // attainable across the islands in summer. Preserve the pilot's lighting.
  return elevated(v, sunset ? 6.06445 : highSun);
}

// Overcast and nocturnal fill have no visible solar disc. Retain the
// calibrated orientation of their environment and their soft shadows.
export function fillDirection(pilot: boolean) {
  return pilot
    ? sunDirection(true, false)
    : elevated(new Vector3(-1.6, 0, -1.2), highSun);
}

function elevated(v: Vector3, degrees: number) {
  const angle = (degrees * Math.PI) / 180;
  return v.normalize().multiplyScalar(Math.cos(angle)).setY(Math.sin(angle));
}

// Both upper hemispheres are packed with the sun on the centre meridian.
// A single transform for sky, surface reflections and the cabin glass.
export const skyOffset = { value: new Vector2(0, 0.5) };
// xyz is the actual sun direction even at night. w is negative in the
// four original weather presets, or the daylight disc visibility [0..1].
export const solarRay = { value: new Vector4(0, 1, 0, -1) };
// green/red and blue/red transmission, lit upper cloud and golden-hour weight.
export const lowSun = { value: new Vector4(1, 1, 1, 0) };
export const skyUv = `
  uniform vec4 solarRay,lowSun;
  uniform vec2 skyOffset;
  vec2 domeUV(vec3 direction) {
    vec2 sphere=equirectUv(direction);
    return vec2(sphere.x+skyOffset.x,clamp(sphere.y-.5,.002,.498)+skyOffset.y);
  }
  vec4 streetSky(sampler2D atlas,vec3 dir,float lod) {
    vec2 uv=domeUV(dir);
    vec4 base=textureLod(atlas,uv,lod);
    bool eveningPlate=solarRay.w<0.;
    if(eveningPlate&&skyOffset.y>.25)return base;
    // The sunset panorama records the low haze and solar aureole. Use
    // the daylight half of the same atlas for the cloud structure, in
    // the same world bearings as clock mode. No sampler or extra pass.
    vec3 mist=base.rgb;
    if(eveningPlate){
      uv+=vec2(-skyOffset.x,.5);
      base=textureLod(atlas,uv,lod);
    }

    // The radiance-compressed daylight plate has a fixed sun at 47.86°.
    // Use the opposite cloud field to cover it, keeping cloud bearings
    // fixed through a near-zenith solar transit on the southern islands.
    float source=dot(dir,vec3(.67099,.74146,0.));
    if(source>.80)
      base=mix(base,textureLod(atlas,uv+vec2(.5,0.),lod),smoothstep(.80,.957,source));

    if(lowSun.w<=0.)return base;
    float altitude=max(dir.y,0.);
    // Preserve blue sky and the cloud structure from the source panorama.
    // Use the red-channel excess above the clear sky to isolate the cloud
    // bodies. Warm light grazes their edges and the long paths near sea level.
    float path=exp(-5.6*altitude);
    float cloud=smoothstep(.083+.239*path,.74,base.r);
    float towards=max(0.,dot(dir,solarRay.xyz));
    float facing=towards*towards;
    float mantle=lowSun.z*(.78+.22*facing);
    vec3 lightPath=vec3(1.,lowSun.xy);
    vec3 clear=mix(vec3(.037,.093,.192),vec3(.162,.265,.417),path);
    clear*=.87+.52*base.b;
    // The opposite horizon stays cool. Forward scattering is directional:
    // progressively longer paths redden low elevations before the zenith.
    vec3 bank=mix(vec3(.49,.393,.379),vec3(1.64,1.14,.73)*(.135+.865*lightPath),facing);
    float haze=path*(.27+1.47*facing);
    clear=mix(clear,bank,min(1.,haze)*mantle);
    vec3 cloudBody=vec3(.18,.228,.313)*(.51+.58*base.b);
    vec3 rim=vec3(1.,.867,.768)*(.24+.76*lightPath);
    cloudBody+=rim*mantle*(.27+.87*facing)*(.28+1.03*path)*(.45+.74*base.r);
    vec3 air=mix(clear,cloudBody,cloud);
    air+=vec3(.056,.067,.072)*(base.rgb-vec3(.45));
    if(eveningPlate){
      vec3 tint=mix(vec3(.79,.69,.81),vec3(1.2,.69,.42),facing);
      air=mix(air,mist*tint,(.13+.42*path)*(1.-.65*cloud));
    }
    return vec4(mix(base.rgb,air,lowSun.w),base.a);
  }
  vec3 glassClouds(sampler2D atlas,vec3 dir,float lod) {
    vec3 c=streetSky(atlas,dir,lod).rgb;
    if(solarRay.w<=0.)return c;
    float gap=length(dir-solarRay.xyz);
    // A broad warm bloom on rough glazing. All reflection shaders
    // receive precisely the same ephemeris as the direct light.
    return c+vec3(1.,lowSun.xy)*solarRay.w*
      (.35*exp(-gap*11.)+1.25*exp(-gap*36.));
  }
`;
// Stabilise the orthographic shadow grid in light space. On a phone
// a single texel at street level covers ~15 cm. Following the unsnapped
// eye makes thin railings and palms sparkle even on straight sections.
export function lightGrid() {
  const x = new Vector3(),
    y = new Vector3();
  return (target: Vector3, direction: Vector3, texel: number) => {
    x.set(direction.z, 0, -direction.x).normalize();
    y.crossVectors(direction, x);
    const u = target.dot(x),
      v = target.dot(y);
    return target
      .addScaledVector(x, Math.round(u / texel) * texel - u)
      .addScaledVector(y, Math.round(v / texel) * texel - v);
  };
}
