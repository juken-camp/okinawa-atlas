import * as T from "three";
import type { Fleet } from "./cabin.ts";
import type { Part } from "./model-parts.ts";
import { wheelPanel, wheelWells } from "./wheel-well.ts";
import { crown } from "./vehicle-surface.ts";

// Keep the steering pivot, circumference and four contact planes from the
// model. The two boxy bodies originally shared wide, nearly flat cylinders.
// Build rounded shoulders in the existing tyre batches. The hatch already
// has open arches and its own curved sidewalls.
function tyres(part: Part, track: number, half: number, rim: number) {
  const hub = part.hub!,
    radius = hub.y;
  const front = !!part.steering;
  const { faces, add, finish, points } = wheelPanel(part, radius);
  // Keep the simplified tyre inside the moulding too. Its existing
  // support ring remains at the same radial coordinates.
  for (const p of points) {
    const side = Math.sign(p.x);
    p.x = side * (track + ((Math.abs(p.x) - track) * half) / 0.419);
  }
  const steps = 24;
  for (const side of front ? [1] : [-1, 1]) {
    const vertex = (
      x: number,
      r: number,
      c: number,
      s: number,
      nx: number,
      nr: number,
    ) =>
      add(
        new T.Vector3(
          side * (track + x * half),
          1 + r * c,
          hub.z / radius + r * s,
        ),
        new T.Vector3(side * nx, nr * c, nr * s).normalize(),
      );
    const face = (a: number, b: number, c: number) =>
      side > 0 ? faces.push(a, b, c) : faces.push(a, c, b);
    const profile = [
      [-1, 0.894, -1, 0.16],
      [-0.77, 1, -0.31, 0.95],
      [0.707, 1, 0.31, 0.95],
      [0.964, 0.911, 0.866, 0.5],
      [1, 0.76, 1, 0],
      [0.706, 0.651 * rim, 0.92, -0.392],
    ];
    // A fan from one perimeter point covers the same flat brake disc
    // in two fewer faces. Spend the saved triangles closing the seams
    // between the arches and doors, without changing the tyre outline.
    const start = points.length;
    const stride = profile.length + 1;
    for (let i = 0; i < steps; i++) {
      const angle = (2 * Math.PI * i) / steps,
        c = Math.cos(angle),
        s = Math.sin(angle);
      const prev = i === 0 ? steps - 1 : i - 1;
      for (let j = 0; j < profile.length; j++) {
        const [x, r, nx, nr] = profile[j];
        const b = vertex(x, r, c, s, nx, nr);
        if (!j) continue;
        const a = start + prev * stride + j;
        face(a - 1, b - 1, b);
        face(a - 1, b, a);
      }
      const disk = vertex(0.792, 0.567 * rim, c, s, 1, 0);
      if (i > 1) face(start + profile.length, disk - stride, disk);
    }
  }
  finish(16);
}

// Recess the spokes towards the hub. Leave the original axle axis and
// spoke pattern in place. Apply to both index ranges so the rims do not
// jump outwards between distances.
function alloy(
  part: Part,
  track: number,
  half: number,
  studs: number,
  rim: number,
) {
  const radius = part.hub!.y;
  const panel = wheelPanel(part, radius);
  const { points, visit, add, faces, finish } = panel;
  const z = part.hub!.z / radius;
  crown(panel, z);
  // A satin silver finish, separate from the original dark window trim.
  // Reuse the standard shader so all highlights, including those
  // on the bevels, follow the actual environment and the rotating axle.
  const metal = part.mesh.material.clone();
  part.mesh.material = metal;
  metal.color.lerp(new T.Color(0.9, 0.92, 0.94), 0.52);
  metal.metalness *= 0.845;
  metal.roughness += 0.042;
  // Keep the hatch’s own cap, fasteners and inset split spokes.
  if (!studs) return panel.finishNormals();
  metal.vertexColors = true;
  const colours: number[] = [];
  const shade = (factor: number) => {
    const l = Math.round(255 * factor);
    colours.push(l, l, l);
  };
  let cap = 0;
  for (const p of points) {
    const r = Math.hypot(p.y - 1, p.z - z);
    const x = Math.abs(p.x) - track;
    const depth =
      r > 0.615
        ? 0.735 + (x - 0.32) * 0.81
        : 0.852 +
          (x - 0.36) * 1.58 +
          0.126 * T.MathUtils.smoothstep(r, 0.24, 0.58);
    p.x = Math.sign(p.x) * (track + half * depth);
    p.y = 1 + (p.y - 1) * rim;
    p.z = z + (p.z - z) * rim;
    if (r < 0.22) cap = Math.max(cap, Math.abs(p.x));
    shade(
      r > 0.615
        ? 0.97
        : 0.54 + 0.46 * T.MathUtils.smoothstep(depth, 0.74, 0.99),
    );
  }
  visit((a, b, c) => faces.push(a, b, c));
  // Seat a ring of hexagonal fasteners on the central cap, in the
  // rotating alloy batch. The original proxy omits this small detail.
  for (const side of part.steering ? [1] : [-1, 1]) {
    for (let i = 0; i < studs; i++) {
      const angle = (i * 2 * Math.PI) / studs;
      const y = 1 + 0.123 * rim * Math.sin(angle);
      const d = z + 0.123 * rim * Math.cos(angle);
      const centre = add(
        new T.Vector3(side * (cap + 0.013), y, d),
        new T.Vector3(side, 0, 0),
      );
      shade(0.095);
      for (let j = 0; j < 6; j++) {
        const t = (Math.PI * j) / 3,
          c = Math.cos(t),
          s = Math.sin(t);
        const a = add(
          new T.Vector3(side * (cap + 0.001), y + 0.034 * c, d + 0.034 * s),
          new T.Vector3(0.64 * side, c, s).normalize(),
        );
        shade(0.29);
        faces.push(centre, a, centre + 1 + ((j + 6 + side) % 6));
      }
    }
  }
  part.mesh.geometry.setAttribute(
    "color",
    new T.Uint8BufferAttribute(colours, 3, true),
  );
  finish(16);
}

// The hatch export lost three pairs of adjacent tread samples on one
// wheel. Stagger the inner contact ring by one of its original 32 sectors.
// Its surviving points then support the missing outer angles. Leave the
// visible sidewall, brake disk and lug nuts in their original positions.
function staggerTread(part: Part, track: number) {
  const hub = part.hub!;
  const { points, normals, faces, visit, finish } = wheelPanel(part, hub.y);
  const axis = new T.Vector3(1, 0, 0);
  const z = hub.z / hub.y;
  for (const [i, p] of points.entries()) {
    const r = Math.hypot(p.y - 1, p.z - z);
    if (r < 0.65) continue;
    const u = Math.abs(p.x) - track;
    const angle =
      (Math.PI / 16) *
      (1 - T.MathUtils.smoothstep(u, -0.26, 0.11)) *
      T.MathUtils.smoothstep(r, 0.65, 0.91);
    p.y -= 1;
    p.z -= z;
    if (r > 0.99) {
      p.y /= r;
      p.z /= r;
    }
    p.applyAxisAngle(axis, angle);
    p.y += 1;
    p.z += z;
    normals[i].applyAxisAngle(axis, angle);
  }
  visit((a, b, c) => faces.push(a, b, c));
  finish(16);
}

// A loaded tyre pushes its shoulder outwards near the contact patch.
// Project each axle-relative vector onto up after instance rotation; a
// fixed stain or bulge in model space would rotate with the spokes.
function sidewall(
  part: Part,
  track: number,
  half: number,
  rim: number,
  wet: { value: number },
) {
  const { geometry } = part.mesh;
  const hub = part.hub!;
  const matrix = new T.Matrix4()
    .makeScale(1 / hub.y, 1 / hub.y, 1 / hub.y)
    .multiply(part.base);
  const back = matrix.clone().invert();
  const spread = new T.Vector3(0.018, 0, 0)
    .applyMatrix4(back)
    .sub(new T.Vector3().applyMatrix4(back));
  const attr = geometry.attributes.position;
  const profile = new T.Int8BufferAttribute(attr.count * 4, 4, true);
  const radial = new T.Vector3();
  for (let i = 0; i < attr.count; i++) {
    radial.fromBufferAttribute(attr, i).applyMatrix4(matrix);
    // Rear wheels share one axle mesh. Both shoulders move away from
    // their own centreline, including the inner face of each tyre.
    const width = (radial.x - Math.sign(radial.x) * track) / half;
    radial.set(0, radial.y - 1, radial.z - hub.z / hub.y);
    const distance = radial.length();
    radial.transformDirection(back).multiplyScalar(Math.min(1, distance));
    profile.setXYZW(
      i,
      radial.x,
      radial.y,
      radial.z,
      T.MathUtils.clamp(width, -1, 1),
    );
  }
  geometry.setAttribute("tyreSection", profile);
  // Interpolate the radial vector through the disc, not the radius.
  // A fan without a centre vertex would otherwise shade the entire
  // surface as if it were the outer edge.
  const tyre = part.mesh.material.clone();
  part.mesh.material = tyre;
  tyre.onBeforeCompile = (shader) => {
    shader.uniforms.shoulderSpread = { value: spread };
    shader.uniforms.beadScale = { value: rim };
    shader.uniforms.tyreWet = wet;
    shader.vertexShader =
      "attribute vec4 tyreSection; uniform vec3 shoulderSpread; varying vec3 rubber, spindle;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      spindle=tyreSection.xyz;
      rubber=vec3(length(spindle),1.,tyreSection.w);
      #ifdef USE_INSTANCING
        vec3 up=normalize(vec3(instanceMatrix[0].y,instanceMatrix[1].y,instanceMatrix[2].y));
        float height=dot(tyreSection.xyz,up);
        float shoulder=smoothstep(.69,.88,rubber.x)*(1.-smoothstep(.916,.996,rubber.x));
        transformed+=shoulderSpread*sign(rubber.z)*shoulder*smoothstep(.68,.9,-height);
        rubber.y-=.67*smoothstep(.24,.95,height)+.5*smoothstep(.49,.99,-height);
      #endif
    `,
      );
    shader.fragmentShader =
      "uniform float beadScale,tyreWet; varying vec3 rubber, spindle;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
      #include <color_fragment>
      float r=length(spindle), stepSize=fwidth(r);
      float metal=r/beadScale;
      float ribs=1.-smoothstep(.002,.009+stepSize,min(abs(r-.721),abs(r-.868)));
      ribs*=1.-smoothstep(.018,.057,stepSize);
      float wall=smoothstep(.62,.69,metal)*(1.-smoothstep(.93,1.,r));
      float tread=abs(rubber.z),footprint=fwidth(rubber.z);
      float groove=1.-smoothstep(.026,.057+footprint,min(tread,abs(tread-.37)));
      groove*=smoothstep(.969,.998,r)*(1.-smoothstep(.05,.21,footprint));
      diffuseColor.rgb*=rubber.y*(2.16+wall*(1.93+2.13*ribs)-1.22*groove);
      float chalk=wall*(.67+.33*smoothstep(.66,.92,r))*(1.-.86*tyreWet);
      diffuseColor.rgb+=vec3(.046,.046,.036)*chalk*rubber.y;
      float rotor=(1.-smoothstep(.566,.607,metal))*smoothstep(.43,.71,tread);
      float track=smoothstep(.206,.238,metal)*(1.-smoothstep(.423,.45,metal));
      vec3 steel=mix(vec3(.028,.023,.02),vec3(.183,.176,.17),track);
      diffuseColor.rgb=mix(diffuseColor.rgb,steel*mix(.69,.4,smoothstep(.4,.63,metal)),rotor);
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor-.19*tyreWet,.58-.22*track,rotor);`,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `#include <metalnessmap_fragment>
      metalnessFactor=mix(metalnessFactor,.38+.21*track,rotor);`,
        );
  };
}

export function fitWheels(parts: Part[], name: Fleet, wet = { value: 0 }) {
  const front = parts.find(
    (p) => p.steering && p.mesh.material.name === "Tyre",
  )?.hub;
  const rear = parts.find(
    (p) => p.hub && !p.steering && p.mesh.material.name === "Tyre",
  )?.hub;
  const paint = parts.find((p) => p.mesh.material.name === "Paint");
  const trim = parts.find((p) => !p.hub && p.mesh.material.name === "Tyre");
  if (!front || !rear || !paint || !trim) return;
  const track = front.x / front.y;
  // Half widths in radii. At the travelling scales these are about
  // 168 and 198 mm across, including the bulge of the sidewall.
  const half = name === "street/kei" ? 0.26 : 0.307;
  // The little wagon shares the sedan casting. Seat a smaller wheel in
  // a taller sidewall, preserving the original tyre radius and contact.
  const rim = name === "street/kei" ? 0.89 : 1;
  if (
    name !== "street/hatch" &&
    !wheelWells(
      paint,
      trim,
      front.y,
      track,
      [front.z / front.y, rear.z / front.y],
      parts.find((p) => p.mesh.material.name === "Smoked glass"),
    )
  )
    return;
  for (const part of parts)
    if (part.hub) {
      if (part.mesh.material.name === "Tyre") {
        if (name === "street/hatch") staggerTread(part, track);
        else tyres(part, track, half, rim);
        sidewall(part, track, half, rim, wet);
      } else if (part.mesh.material.name === "Trim") {
        const studs =
          name === "street/hatch" ? 0 : name === "street/kei" ? 4 : 5;
        alloy(part, track, half, studs, rim);
      }
    }
}
