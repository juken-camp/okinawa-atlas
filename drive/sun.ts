import { Vector2, Vector3, type Texture } from "three";

// Assigned by the active scene. Do not capture the daytime texture in a
// material closure: changing weather also changes every reflected sky.
export const reflectedSky = { value: null as Texture | null };
export const sunlight = { value: sunDirection(false, false) };

// The daylight preset is illustrative, not an astronomical ephemeris.
// Keep the visible sun, forward scatter and cast shadows in agreement.
export function sunDirection(pilot: boolean, sunset: boolean) {
  const angle = ((sunset ? 6.06445 : 47.85645) * Math.PI) / 180;
  const v = sunset
    ? new Vector3(2.4, 0, -0.8)
    : pilot
      ? new Vector3(-1.42, 0, 1.53)
      : new Vector3(-1.6, 0, -1.2);
  return v.normalize().multiplyScalar(Math.cos(angle)).setY(Math.sin(angle));
}

// Both upper hemispheres are packed with the sun on the centre meridian.
// A single transform for sky, surface reflections and the cabin glass.
export const skyOffset = { value: new Vector2(0, 0.5) };
export const skyUv = `
  uniform vec2 skyOffset;
  vec2 domeUV(vec3 direction) {
    vec2 sphere=equirectUv(direction);
    return vec2(sphere.x+skyOffset.x,clamp(sphere.y-.5,.002,.498)+skyOffset.y);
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
