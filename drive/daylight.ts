import { paintAprons, type Apron } from "./plinth.ts";
import { paintRoots, type Root } from "./root-contact";
import { drawSurvey, type Area } from "./road-areas";
import { tyreContacts, type ParkBody } from "./parked-pose";
import { paintEntries, type EntryLight } from "./entry-light";
import { lotRow } from "./parking";
import {
  chooseCars,
  type Bay,
  type ParkFrame,
  type ParkingLookup,
} from "./parking-layout";
import * as T from "three";

// Local, plan-view approximation of occluded sky. Unlike screen-space AO,
// it survives camera turns and has no full-screen depth/normal pass.
// One field is shared by all paved surfaces in the active neighbourhood.
const extent = 180;
const closeExtent = 40;
// A second square in the same texture gives walking distance an extra
// 4.5x linear detail without another shader sampler or overlapping planes.
function dividers(
  ctx: CanvasRenderingContext2D,
  stripes: number[],
  ox: number,
  oz: number,
) {
  ctx.beginPath();
  for (let i = 0; i < stripes.length; i += 4) {
    ctx.moveTo(stripes[i] - ox, stripes[i + 1] - oz);
    ctx.lineTo(stripes[i + 2] - ox, stripes[i + 3] - oz);
  }
  ctx.stroke();
}
function closeParking(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oz: number,
  plans: number[][],
  bays: Bay[],
  roots: Root[],
  strips: Apron[],
  lots: number[][],
) {
  const side = ctx.canvas.width;
  const scale = side / closeExtent;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(0, side, side, side);
  ctx.clip();
  ctx.fillStyle = plans.length ? "#00f" : "#000";
  ctx.fillRect(0, side, side, side);
  ctx.setTransform(scale, 0, 0, scale, side * 0.5, side * 1.5);
  paintAprons(ctx, strips, lots, ox, oz, !!plans.length);
  if (plans.length) {
    // Signs of use, not the current occupancy. A deterministic minority
    // of stalls gets short, offset tyre marks or dark oil drips.
    for (const { x, z, yaw, seed } of bays) {
      if (
        Math.abs(x - ox) > 22 ||
        Math.abs(z - oz) > 22 ||
        (seed >>> 9) % 3 === 0
      )
        continue;
      ctx.save();
      ctx.translate(x - ox, z - oz);
      ctx.rotate(-yaw);
      const y = ((seed >>> 7) % 128) * 0.007 - 0.52;
      ctx.fillStyle = "rgba(0,220,255,.55)";
      for (const w of [-0.68, 0.68]) {
        ctx.fillRect(
          w - 0.11,
          y - 1.09,
          0.235,
          0.85 + ((seed >>> 11) % 17) * 0.1,
        );
        ctx.fillRect(w - 0.075, y + 0.84, 0.16, 0.64);
      }
      if ((seed >>> 16) % 5 < 2) {
        ctx.scale(0.36 + ((seed >>> 12) % 9) * 0.043, 0.65);
        const stain = ctx.createRadialGradient(0, -1.6, 0.035, 0, -1.6, 0.95);
        stain.addColorStop(0, "#0ff");
        stain.addColorStop(0.36, "rgba(0,225,255,.68)");
        stain.addColorStop(1, "rgba(0,255,255,0)");
        ctx.fillStyle = stain;
        ctx.fillRect(-1, -2.57, 2, 2);
      }
      ctx.restore();
    }
    ctx.strokeStyle = "#f0f";
    ctx.lineCap = "butt";
    ctx.lineWidth = 0.148;
    for (const marks of plans) dividers(ctx, marks, ox, oz);
  }
  if (roots.length) {
    ctx.setTransform(scale, 0, 0, scale, side * .5, side * 1.5);
    paintRoots(ctx, roots);
  }
  ctx.restore();
}
export const parkingDetail = `
  vec2 rel=(contactUV-.5)*${extent / closeExtent};
  float focus=1.-smoothstep(.33,.495,max(abs(rel.x),abs(rel.y)));
  float rootFoot=0.;
  vec2 slab=vec2(0.);
  if(focus>.001){
  vec4 closeLot=textureLod(streetContact,vec2(.5+rel.x,.75+.5*rel.y),0.);
  rootFoot=focus*(1.-closeLot.a);
  slab=focus*max(closeLot.rg-closeLot.bb,vec2(0.));
  focus*=closeLot.b;
  float wear=focus*asphalt*closeLot.g*(1.-smoothstep(.17,.55,street.r));
  white=mix(white,smoothstep(.1,.86,closeLot.r)*(.76+.17*smoothstep(.2,.45,street.r)),focus*asphalt);
  groundColor*=1.-.43*wear;
  }
`;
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
  park: (
    x: number,
    z: number,
    yaw: number,
    seed: number,
    background: boolean,
    compact: boolean,
  ) => ParkBody | false,
  entries: EntryLight[] = [],
  parking?: ParkingLookup,
  stop?: (x: number, z: number, yaw: number, seed: number) => boolean,
  capacity = 0,
  previous?: ParkFrame,
  beds: readonly T.Vector2[][] = [],
  roots: Root[] = [],
  aprons: Apron[] = [],
) {
  if (!contact.value) {
    const c = document.createElement("canvas");
    c.width = innerWidth < 800 ? 384 : 512;
    c.height = c.width * 2;
    contact.value = new T.CanvasTexture(c);
    contact.value.flipY = false;
    contact.value.generateMipmaps = false;
    contact.value.minFilter = T.LinearFilter;
  }
  const canvas = contact.value.image as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  const scale = canvas.width / extent;
  origin.value.set(ox / 69, oz / 69);
  ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.width / 2);
  ctx.fillStyle = "white";
  ctx.fillRect(-extent / 2, -extent / 2, extent, extent);
  // Cyan encodes the transition to unsealed soil at a greenhouse base.
  // Plot it first. Driveways, actual parking and the right of way win.
  // Draw all rings as a single path, including contiguous blocks.
  if (beds.length) {
    ctx.save();
    ctx.beginPath();
    for (const ring of beds) {
      ctx.moveTo(ring[0].x, ring[0].y);
      for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
      ctx.closePath();
    }
    ctx.lineJoin = "round";
    for (const width of [10, 7, 5, 3, 1.5]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = width > 7 ? "#f5ffff" : width > 3 ? "#e9ffff" : "#ceffff";
      ctx.stroke();
    }
    ctx.restore();
  }
  const surveyed = drawSurvey(ctx, areas, ox, oz);
  const candidates: Bay[] = [];
  const detail: number[][] = [];
  const guard: number[][] = [];
  const buffers: typeof candidates = [];
  let visible = 0,
    mapped = 0,
    guided = 0,
    inferred = 0,
    plain = 0,
    stoppers = 0;
  for (const ring of lots) {
    const plan = parking?.(ring);
    const row = lotRow(ring, !plan);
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
    visible++;
    // Reuse the lot bounds. The close material is only 40 m across and
    // never needs outlines from the rest of the parking survey.
    const edge = closeExtent * .5 + .6;
    if (aprons.length && xmin <= edge && xmax >= -edge && zmin <= edge && zmax >= -edge)
      guard.push(ring);
    if (plan?.unpainted) {
      plain++;
      continue;
    }
    candidates.push(...(plan?.bays ?? row.bays));
    if (plan) {
      mapped += plan.mapped;
      guided += plan.guided;
      inferred += plan.inferred;
      buffers.push(...plan.stops);
    }
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < ring.length; i += 2)
      ctx.lineTo(ring[i] - ox, ring[i + 1] - oz);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = "#f00";
    ctx.fillRect(xmin, zmin, xmax - xmin, zmax - zmin);
    if (plan) {
      if (
        plan.stripes.length &&
        xmin < 21 &&
        xmax > -21 &&
        zmin < 21 &&
        zmax > -21
      )
        detail.push(plan.stripes);
      ctx.lineWidth = 0.17;
      ctx.strokeStyle = "#f0f";
      dividers(ctx, plan.stripes, ox, oz);
      // Let the original terrain show through the estimated planted
      // islands, with a short soft shadow where the trunk meets it.
      for (const { x, z, radius } of plan.garden) {
        ctx.beginPath();
        ctx.arc(x - ox, z - oz, radius, 0, Math.PI * 2);
        ctx.fillStyle = "#999";
        ctx.fill();
      }
    } else if (row.length > 7.42 && xmax - xmin > 6 && zmax - zmin > 6) {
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
  if (stop) {
    const cap = innerWidth < 800 ? 12 : 21;
    for (const slot of buffers.sort((a, b) => distance(a) - distance(b))) {
      if (stoppers >= cap || distance(slot) > 28 ** 2) break;
      const { x, z, yaw, seed } = slot;
      if (!stop(x - ox, z - oz, yaw, seed)) continue;
      stoppers++;
      ctx.save();
      ctx.translate(x - ox, z - oz);
      ctx.rotate(-yaw);
      ctx.fillStyle = "rgba(0,0,0,.29)";
      for (const w of [-0.7, 0.7]) ctx.fillRect(w - 0.34, -0.155, 0.68, 0.31);
      ctx.restore();
    }
  }
  const occupied: typeof candidates = [];
  function occupy(slot: Bay, far: boolean) {
    const { x, z, yaw, seed } = slot;
    if (
      occupied.some(
        (p) =>
          Math.hypot(p.x - x, p.z - z) <
          (Math.abs(Math.sin(yaw - p.yaw)) < 0.05 ? 2.4 : 4.4),
      )
    )
      return false;
    const body = park(x - ox, z - oz, yaw, seed, far, !!slot.compact);
    if (!body) return false;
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
    return true;
  }
  const { distant, frame } = chooseCars(
    candidates,
    ox,
    oz,
    innerWidth < 800 ? 3 : 6,
    capacity,
    occupy,
    previous,
  );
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
  closeParking(ctx, ox, oz, detail, candidates, roots, aprons, guard);
  contact.value.needsUpdate = true;
  return {
    frame,
    inlay: detail.length,
    visible,
    surveyed,
    parked: occupied.length,
    distant,
    mapped,
    guided,
    inferred,
    plain,
    stoppers,
  };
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
    float shade=texture2D(streetContact,contactUV*vec2(1.,.5)).r;
    outgoingLight*=mix(vec3(.99,.995,1.)*shade,vec3(1.),smoothstep(.32,.5,max(contactEdge.x,contactEdge.y)));
    #include <opaque_fragment>`,
    );
}
