import * as T from "three";

// Local coordinates are in metres. A cell moves around the camera, but
// each drop lives in world space, independent of the direction of travel.
// Repeating whole cells keeps precision even when several islands away.
const span = new T.Vector3(34, 13, 34);
export const rainCount = 450;

export function rainCell(eye: T.Vector3, into: T.Vector3) {
  return into.set(
    (eye.x * 69) % span.x,
    (eye.y * 69) % span.y,
    (eye.z * 69) % span.z,
  );
}

export function shower() {
  const geometry = new T.BufferGeometry();
  const locations = new Float32Array(rainCount * 6);
  const variety = new Uint16Array(rainCount * 2);
  let seed = 194921;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < rainCount; i++) {
    for (let c = 0; c < 3; c++)
      locations[6 * i + c] = locations[6 * i + c + 3] = random();
    variety[2 * i] = variety[2 * i + 1] = Math.floor(random() * 65536);
  }
  geometry.setAttribute("position", new T.BufferAttribute(locations, 3));
  geometry.setAttribute("sizeSeed", new T.BufferAttribute(variety, 1, true));

  const uniforms = {
    span: { value: span },
    cell: { value: new T.Vector3() },
    elapsed: { value: 0 },
    visibility: { value: 0 },
    eyeHeight: { value: 1.55 },
  };
  const material = new T.ShaderMaterial({
    name: "Wind-blown shower",
    uniforms,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      uniform vec3 span, cell;
      uniform float elapsed, visibility, eyeHeight;
      attribute float sizeSeed;
      varying float brightness;
      void main() {
        // Approximate terminal speeds for overlapping drop sizes. Two
        // vertices share a seed and wrap together, including at corners.
        float end = float(gl_VertexID & 1);
        float speed = mix(5.1,9.15,sizeSeed);
        float gust = .18*sin(.85*elapsed + position.z*1.9);
        vec3 fall = vec3(1.15+.36*sizeSeed,-speed,-.51+.2*position.x);
        vec3 wind = vec3(gust,0.,-.45*gust);
        vec3 base = mod(position*span + fall*elapsed + wind - cell,span)-span*.5;
        vec3 edge = .5*span-abs(base);
        float margin = min(edge.y,min(edge.x,edge.z));
        base.y+=2.35;
        float range = length(base);
        // Fade both ends of the populated volume. No full-height lines
        // when passing very close to the lens or standing under a roof.
        float fades = smoothstep(.05,1.35,margin)*smoothstep(1.,4.4,range)
                      *(1.-smoothstep(13.,21.,range))*smoothstep(-.2,.07,eyeHeight+base.y);
        float exposure = .029+.025*fract(position.x*13.7+sizeSeed);
        vec3 point = base - end*fall*exposure;
        brightness = visibility*fades*(.27+sizeSeed*.38)*mix(1.,.07,end);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(point/69.,1.);
      }
    `,
    fragmentShader: `
      varying float brightness;
      void main() {
        gl_FragColor = vec4(.89,.93,.99,brightness);
        #include <colorspace_fragment>
      }
    `,
  });
  const rain = new T.LineSegments(geometry, material);
  rain.renderOrder = 13;
  rain.frustumCulled = false;
  rain.visible = false;

  function update(
    eye: T.Vector3,
    deck: number,
    visibility: number,
    dt: number,
  ) {
    rain.visible = visibility > 0.002;
    if (!rain.visible) return;
    rainCell(eye, uniforms.cell.value);
    uniforms.eyeHeight.value = (eye.y - deck) * 69;
    uniforms.visibility.value = visibility;
    uniforms.elapsed.value += Math.max(0, Math.min(0.1, dt));
    rain.position.copy(eye);
  }
  return { rain, update };
}
