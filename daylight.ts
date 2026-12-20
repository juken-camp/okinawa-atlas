import * as T from "three";

// Local, plan-view approximation of occluded sky. Unlike screen-space AO,
// it survives camera turns and has no full-screen depth/normal pass.
// One field is shared by all paved surfaces in the active neighbourhood.
const extent = 180;
const origin = { value: new T.Vector2() };
const contact = { value: null as T.CanvasTexture | null };
export function bakeContact(
  ox: number,
  oz: number,
  walls: number[],
  trees: number[],
  lots: number[][],
) {
  if (!contact.value) {
    const c = document.createElement("canvas");
    c.width = c.height = innerWidth < 800 ? 384 : 512;
    contact.value = new T.CanvasTexture(c);
    contact.value.flipY = false;
    contact.value.generateMipmaps = false;
    contact.value.minFilter = T.LinearFilter;
  }
  const canvas = contact.value.image as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  const scale = canvas.width / extent;
  origin.value.set(ox / 69, oz / 69);
  ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
  ctx.fillStyle = "white";
  ctx.fillRect(-extent / 2, -extent / 2, extent, extent);
  let visible = 0;
  for (const ring of lots) {
    // OSM gives the boundary, not the stalls. Align illustrative 2.5 m bays
    // along a long side, keeping a clear aisle between rows.
    let longest = 0,
      angle = 0,
      index = 0;
    let xmin = Infinity,
      zmin = Infinity,
      xmax = -Infinity,
      zmax = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      const x = ring[i] - ox,
        z = ring[i + 1] - oz;
      xmin = Math.min(xmin, x);
      xmax = Math.max(xmax, x);
      zmin = Math.min(zmin, z);
      zmax = Math.max(zmax, z);
      const j = (i + 2) % ring.length,
        dx = ring[j] - ring[i],
        dz = ring[j + 1] - ring[i + 1];
      if (dx * dx + dz * dz > longest) {
        longest = dx * dx + dz * dz;
        angle = Math.atan2(dz, dx);
        index = i;
      }
    }
    if (xmin > 90 || xmax < -90 || zmin > 90 || zmax < -90) continue;
    visible++;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < ring.length; i += 2)
      ctx.lineTo(ring[i] - ox, ring[i + 1] - oz);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = "#f00";
    ctx.fillRect(xmin, zmin, xmax - xmin, zmax - zmin);
    if (longest > 55 && xmax - xmin > 6 && zmax - zmin > 6) {
      const cx = (xmin + xmax) / 2,
        cz = (zmin + zmax) / 2;
      const heading =
        (cx - ring[index] + ox) * -Math.sin(angle) +
        (cz - ring[index + 1] + oz) * Math.cos(angle);
      ctx.translate(ring[index] - ox, ring[index + 1] - oz);
      ctx.rotate(angle);
      ctx.scale(1, heading < 0 ? -1 : 1);
      ctx.lineWidth = 0.16;
      ctx.lineCap = "butt";
      ctx.strokeStyle = "#f0f";
      ctx.beginPath();
      for (let x = 0.75; x < Math.sqrt(longest) - 0.35; x += 2.5) {
        ctx.moveTo(x, 0.65);
        ctx.lineTo(x, 5.45);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.beginPath();
  ctx.lineCap = "round";
  for (let i = 0; i < walls.length; i += 4) {
    ctx.moveTo(walls[i], walls[i + 1]);
    ctx.lineTo(walls[i + 2], walls[i + 3]);
  }
  for (let i = 0; i < trees.length; i += 2) {
    ctx.moveTo(trees[i], trees[i + 1]);
    ctx.lineTo(trees[i] + 0.01, trees[i + 1]);
  }
  // Broad ambient falloff and a tighter contact band at the wall.
  for (const w of [11, 8, 6, 4, 3, 2, 1.4, 0.9, 0.58]) {
    ctx.lineWidth = w;
    ctx.strokeStyle =
      w > 4
        ? "rgba(0,0,0,.044)"
        : w > 1
          ? "rgba(0,0,0,.095)"
          : "rgba(0,0,0,.22)";
    ctx.stroke();
  }
  contact.value.needsUpdate = true;
  return visible;
}

export function groundContact(s: T.WebGLProgramParametersWithUniforms) {
  Object.assign(s.uniforms, { streetContact: contact, streetOrigin: origin });
  s.vertexShader =
    "uniform vec2 streetOrigin;varying vec2 contactUV;\n" +
    s.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
    contactUV=((modelMatrix*vec4(position,1.)).xz-streetOrigin)*(69./${extent}.)+.5;`,
    );
  s.fragmentShader =
    "uniform sampler2D streetContact;varying vec2 contactUV;\n" +
    s.fragmentShader.replace(
      "#include <opaque_fragment>",
      `vec2 contactEdge=abs(contactUV-.5);
    float shade=texture2D(streetContact,contactUV).r;
    outgoingLight*=mix(vec3(.99,.995,1.)*shade,vec3(1.),smoothstep(.32,.5,max(contactEdge.x,contactEdge.y)));
    #include <opaque_fragment>`,
    );
}
