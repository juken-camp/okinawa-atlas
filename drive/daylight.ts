import { drawSurvey, type Area } from "./road-areas";
import { tyreContacts, type ParkBody } from "./parked-pose";
import { paintEntries, type EntryLight } from "./entry-light";
import { lotRow } from "./parking";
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
  shrubs: number[],
  lots: number[][],
  areas: Area[],
  park: (x: number, z: number, yaw: number, seed: number) => ParkBody | false,
  entries: EntryLight[] = [],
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
  const surveyed = drawSurvey(ctx, areas, ox, oz);
  const candidates: ReturnType<typeof lotRow>["bays"] = [];
  let visible = 0;
  for (const ring of lots) {
    const row = lotRow(ring);
    if (
      row.xmin > ox + 90 ||
      row.xmax < ox - 90 ||
      row.zmin > oz + 90 ||
      row.zmax < oz - 90
    )
      continue;
    const xmin = row.xmin - ox,
      xmax = row.xmax - ox,
      zmin = row.zmin - oz,
      zmax = row.zmax - oz;
    candidates.push(...row.bays);
    visible++;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < ring.length; i += 2)
      ctx.lineTo(ring[i] - ox, ring[i + 1] - oz);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = "#f00";
    ctx.fillRect(xmin, zmin, xmax - xmin, zmax - zmin);
    if (row.length > 7.42 && xmax - xmin > 6 && zmax - zmin > 6) {
      ctx.translate(row.x - ox, row.z - oz);
      ctx.rotate(row.angle);
      ctx.scale(1, row.sign);
      ctx.lineWidth = 0.16;
      ctx.lineCap = "butt";
      ctx.strokeStyle = "#f0f";
      ctx.beginPath();
      for (let x = 0.75; x < row.length - 0.35; x += 2.5) {
        ctx.moveTo(x, 0.65);
        ctx.lineTo(x, 5.45);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  const distance = (p: { x: number; z: number }) =>
    (p.x - ox) ** 2 + (p.z - oz) ** 2;
  const occupied: typeof candidates = [];
  for (const slot of candidates.sort((a, b) => distance(a) - distance(b))) {
    if (
      occupied.length >= (innerWidth < 800 ? 3 : 6) ||
      distance(slot) > 65 ** 2
    )
      break;
    const { x, z, yaw, seed } = slot;
    if (
      occupied.some(
        (p) =>
          Math.hypot(p.x - x, p.z - z) <
          (Math.abs(Math.sin(yaw - p.yaw)) < 0.05 ? 2.4 : 4.4),
      )
    )
      continue;
    const body = park(x - ox, z - oz, yaw, seed);
    if (!body) continue;
    occupied.push(slot);
    // Bake occlusion on the terrain itself so the shadow follows the grade.
    ctx.save();
    ctx.translate(x - ox, z - oz);
    ctx.rotate(-yaw);
    ctx.beginPath();
    for (const [u, v] of tyreContacts(body)) {
      ctx.moveTo(u + 0.204, v);
      ctx.ellipse(u, v, 0.204, 0.305, 0, 0, Math.PI * 2);
    }
    ctx.fillStyle = "rgba(0,0,0,.68)";
    ctx.fill();
    ctx.scale(body === "hatch" ? 1.48 : 1.34, body === "hatch" ? 2.62 : 2.26);
    const shadow = ctx.createRadialGradient(0, 0, 0.27, 0, 0, 1);
    shadow.addColorStop(0, "rgba(0,0,0,.84)");
    shadow.addColorStop(0.58, "rgba(0,0,0,.53)");
    shadow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = shadow;
    ctx.fillRect(-1, -1, 2, 2);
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
  // A knee-high shrub does not cast the long, almost black ambient band
  // of a masonry wall. Project its footprint onto the same sloping surface.
  if (shrubs.length) {
    for (const radius of [1.14, 0.8, 0.53, 0.34]) {
      ctx.beginPath();
      for (let i = 0; i < shrubs.length; i += 3) {
        const x = shrubs[i],
          z = shrubs[i + 1],
          r = radius * shrubs[i + 2];
        ctx.moveTo(x + r, z);
        ctx.arc(x, z, r, 0, Math.PI * 2);
      }
      ctx.fillStyle = radius > 0.6 ? "rgba(0,0,0,.086)" : "rgba(0,0,0,.23)";
      ctx.fill();
    }
  }
  paintEntries(ctx, entries);
  contact.value.needsUpdate = true;
  return { visible, surveyed, parked: occupied.length };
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
