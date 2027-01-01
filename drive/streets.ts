import {shelter} from "./open-sided.ts";
import {openShell} from "./open-shell.ts";
import { courtMesh, courtShader, entranceCourt, lobbyScreen, type LobbyScreen } from "./entrance-court";
import { podiumMesh, podiumPlan } from "./podium.ts";
import { regionalHeight } from "./settlements.ts";
import { structure } from "./structure-use.ts"
import { workMaterial } from "./work-material.ts"
import { loadSheets, sheets, sheetSampling } from "./surface-array.ts"
import { serviceDetail } from "./service-detail.ts";
import { serviceID, workShell } from "./work-shell.ts"
import { readLand, type LandLevel } from "./land-contact";
import { terrainView } from "./terrain-view";
import { reflectedSky, skyUv } from "./sun";
import { receiveFacadeSun } from "./receiver-plane.ts";
import { reflectedStreet, shareGlazing } from "./reflected-street";
import { buildingView, shellRange, type Shell } from "./building-view";
import { patchSamples, cropColour, shoreWeights, littoral, shoreFinish, lagoonResponse } from "./island-surface";
import { shoreRange } from "./coast";
import { plotUniforms, plotUV } from "./plot-layer";
import { receiveBlockLight } from "./block-light.ts";
import { packed } from "../locality.ts";
import { windowBays } from "./facade-shader";
import { exteriorPaint, paintedPlaster, paintBit, paintExposure } from "./exterior-paint.ts";
import { gallery, galleryShader } from "./gallery";
import { bandAboveBase, bandThickness, entranceCut, facadeId, galleryPier, galleryType, hasBands } from "./gallery-plan";
import { buildingSeed, elevation, shellHeight } from "./elevations";
import { roofFinish } from "./roof-finish";
import { emitPitch, roofPlan } from "./roof-pitch";
import { roofFinishShader } from "./roof-shader";
import { appearance, district, primaryFacades } from "./frontage";
import { coverKey } from "./cover.ts";
import { apronMaterial } from "./plinth";
import { rootMaterial } from "./root-contact";
import { groundContact, parkingDetail } from "./daylight";
import { streetGrid } from "./verge";
import { bounds, overlaps, supplement } from "./infill";
import { landColour, groundSources, streetPhoto, updateStreetPhoto, coverAt, colourAt } from "./relief";
import { streetImage, preparing } from "./drive-assets";
import { light as natural, night, wet, evening } from "./light";
import { groundEntry, interiorLighting, roomShading } from "./room-light";
import { swatch, groundTexture, soilTextures, soilSamples, soilResponse, soilNormals } from "./materials";
import * as T from "three";
import index from "../map-index.json";
type Features = { data: Record<string, number[][]>; build: number[][] };
type Height = (x: number, z: number) => number;
const areas: Record<string, string> = {
  wood: "#aedfa7",
  grass: "#c5eaae",
  farmland: "#e4efc1",
  residential: "#f5f2eb",
  military: "#e0e9d1",
  industrial: "#eae9ef",
  commercial: "#ffebcd",
  retail: "#ffe2cd",
  school: "#ffe8bc",
  university: "#fde6bc",
  pitch: "#aaddb2",
  hospital: "#f9dcdf",
  sand: "#fff0c6",
  water: "#99e3f6",
};
const tourSize = 2049;
const roads: [string, string, number, string?][] = [
  ["river", "#83d5ee", 2],
  ["runway", "#acbbc2", 6],
  ["lane", "#ffffff", 1.1],
  ["local", "#ffffff", 2.1, "#dedbd3"],
  ["minor", "#ffffff", 2.3, "#dedbd3"],
  ["tertiary", "#ffffff", 3.4, "#dbd4c2"],
  ["secondary", "#fff3b8", 4, "#e3c281"],
  ["primary", "#ffcb74", 5, "#e6ad58"],
  ["trunk", "#ffbb70", 5.4, "#ea9952"],
  ["motorway", "#ff976f", 5.8, "#ed8265"],
  ["rail", "#7f879f", 2.4],
  ["mono", "#736d9c", 2.8],
];
const lineBounds = new WeakMap<number[], number[]>();
export function paint(
  { data, build }: Features,
  size: number,
  tileSize = size,
  x = 0,
  y = 0,
  target?: HTMLCanvasElement,
) {
  const inset = !!target;
  const canvas = target ?? document.createElement("canvas");
  if (!inset) canvas.width = canvas.height = tileSize;
  const c = canvas.getContext("2d")!;
  c.fillStyle = inset ? "#e6ede9" : size === tourSize ? "#ecece8" : "#fffbed";
  c.fillRect(0, 0, tileSize, tileSize);
  const scale = size / 4096;
  // Inset pixels cover only a small part of the 8.8 km square tile.
  const pad = 12 + 16 / scale;
  const x0 = x / scale - pad,
    z0 = y / scale - pad,
    x1 = (x + tileSize) / scale + pad,
    z1 = (y + tileSize) / scale + pad;
  function trace(lines: number[][], factor = 1, offset = 0) {
    c.beginPath();
    for (const line of lines) {
      if (inset) {
        let bounds = lineBounds.get(line);
        if (!bounds) {
          let a = Infinity,
            b = Infinity,
            d = -Infinity,
            e = -Infinity;
          for (let i = offset; i < line.length; i += 2) {
            a = Math.min(a, line[i]);
            b = Math.min(b, line[i + 1]);
            d = Math.max(d, line[i]);
            e = Math.max(e, line[i + 1]);
          }
          bounds = [a * factor, b * factor, d * factor, e * factor];
          lineBounds.set(line, bounds);
        }
        if (
          bounds[2] < x0 ||
          bounds[3] < z0 ||
          bounds[0] > x1 ||
          bounds[1] > z1
        )
          continue;
      }
      c.moveTo(line[offset] * factor, line[offset + 1] * factor);
      for (let i = offset + 2; i < line.length; i += 2)
        c.lineTo(line[i] * factor, line[i + 1] * factor);
    }
  }
  c.translate(-x, -y);
  c.scale(scale, scale);
  for (const [k, col] of Object.entries(areas)) {
    if (!data[k]) continue;
    c.fillStyle =
      !inset &&
      size === tourSize &&
      [
        "residential",
        "industrial",
        "retail",
        "commercial",
        "school",
        "university",
        "hospital",
      ].includes(k)
        ? "#e4e6e4"
        : inset && k === "residential"
          ? "#e6ede9"
          : col;
    trace(data[k]);
    c.fill();
  }
  if (size >= 768) {
    trace(build, 0.25, 1);
    c.fillStyle = inset ? "#cedbd8" : "#dadcda";
    c.fill();
  }
  c.lineJoin = c.lineCap = "round";
  for (const [k, col, width, edge] of roads) {
    if (
      !data[k] ||
      (k === "lane" && size < 1024) ||
      (k === "local" && size < 768)
    )
      continue;
    const street =
      !inset && size === tourSize && !["mono", "rail", "river"].includes(k);
    const w =
      width *
      (inset ? 2.15 / scale ** 0.66 : street ? 1.4 : 1.55 / scale ** 0.68);
    trace(data[k], ["local", "lane", "mono"].includes(k) ? 0.25 : 1);
    if (edge) {
      c.lineWidth = w + 1.8 / scale;
      c.strokeStyle =
        inset && width < 3.5 ? "#bfcece" : street ? "#e9e7e1" : edge;
      c.stroke();
    }
    c.lineWidth = w;
    c.strokeStyle = street ? "#909ea5" : col;
    c.stroke();
    if (k === "mono" || k === "rail") {
      c.setLineDash([5 / scale, 4 / scale]);
      c.strokeStyle = "white";
      c.lineWidth = w * 0.52;
      c.stroke();
      c.setLineDash([]);
    }
  }
  return canvas;
}
function raster(features: Features, size: number) {
  const tex = new T.CanvasTexture(paint(features, size));
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
let doors: T.Texture | undefined;
let concrete: T.Texture, plasterNormals: T.Texture, mineral: T.Texture;
let facadeMap: T.Texture | undefined;
// Batched walls and triangulated roofs. Heights in the vector source include estimates.
function city(
  build: number[][],
  left: number,
  top: number,
  height: Height,
  tour: boolean,
) {
  const vertices: number[] = [],
    colors: number[] = [];
  const uv: number[] = [];
  const walls: number[] = [];
  const shells: Shell[] = [];
  const screens: LobbyScreen[] = [];
  const roof = new T.Color("#fffdf7"),
    shade = new T.Color("#92aabe"),
    light = new T.Color("#ccdce5"),
    plaster = new T.Color(),
    reveal = new T.Color();
  function push(x: number, y: number, z: number, col: T.Color) {
    vertices.push(x, y, z);
    colors.push(col.r, col.g, col.b);
  }
  let shelterCount=0, plateauShelters=0;
  let gsiCount = 0, schoolCount = 0, plateauCount = 0, regionalCount = 0;
  for (const b of build) {
    const first = vertices.length/3;
    const trim: number[] = [];
    const shape: T.Vector2[] = [];
    for (let i = 1; i < b.length; i += 2)
      shape.push(new T.Vector2(b[i] / 128, b[i + 1] / 128));
    const anchor = shape[0],
      ground = height(left + anchor.x, top + anchor.y);
    const buildingMetres = regionalHeight(b);
    const observed = tour ? roofFinish(b) : undefined;
    const pitch = observed && roofPlan(b,observed);
    const high =
      ground +
      (tour
        ? (shellHeight(buildingMetres)-(pitch?.rise??0)) / 69
        : 0.18 + Math.min(120, buildingMetres) * 0.06);
    const variant = buildingSeed(b);
    const style = appearance(b, variant);
    if (style.surveyed) gsiCount++;
    if (style.schoolArea) schoolCount++;
    if (style.plateau) plateauCount++;
    if (style.regional) regionalCount++;
    let longestEdge = 0, galleries = 0, lobby = false;
    let ux = 1,
      uz = 0;
    if (tour) {
      let longest = 0;
      for (let i = 0; i < shape.length; i++) {
        const a = shape[i],
          d = shape[(i + 1) % shape.length],
          w = a.distanceTo(d);
        if (w > longest) {
          ux = (d.x - a.x) / w;
          uz = (d.y - a.y) / w;
          longest = w;
          longestEdge = i;
        }
      }
      const palette = [
        "#fff8eb", "#f2f3ef", "#fbe7d7", "#fbfaf4", "#e8f1f0",
        "#efe4ce", "#ebebea", "#ffe7c6", "#fafaf2", "#e8e5d6"
      ];
      light.set(observed && observed.wall >= 0 ? observed.wall : palette[variant % palette.length]);
      shade.copy(light).multiplyScalar(0.73);
      // Weathered concrete, waterproof membranes and occasional oxide finishes.
      const finish = [
        "#a69e8f",
        "#a5a9a7",
        "#bfb7aa",
        "#b1b9b6",
        "#908f85",
        "#d9d5c7",
        "#aba596",
        "#bdc6c2",
      ];
      roof.set(
        observed && observed.paint >= 0 ? observed.paint :
        observed?.tiles ? "#bd714a" :
        pitch ? (observed?.metal ? "#839399" : "#858984") :
        finish[(variant >>> 6) % finish.length],
      );
    }
    const work=tour?structure(b):undefined;
    const roofOnly=tour?shelter(b):undefined;
    if(roofOnly){
      const built=openShell(roofOnly,shape,longestEdge,variant,
        (x,z)=>height(left+x,top+z),
        (x,y,z,c,u,v,id)=>{push(x,y,z,c);uv.push(u,v,id);},
        (a,d)=>walls.push(a.x+left,a.y+top,d.x+left,d.y+top),
        ()=>trim.push(vertices.length/3),observed?.paint);
      if(built){
        shelterCount++;
        if(style.plateau)plateauShelters++;
        if(trim.length)trim.push(vertices.length/3);
        shells.push(shellRange(vertices,first,left,top,style.plateau,false,trim,false,
            256 | (observed?.photo?1:0) | (work?8:0)));
        continue;
      }
    }
    if (work) {
      const levels=shape.map(v=>height(left+v.x,top+v.y))
      const append: Parameters<typeof workShell>[7]=(x,y,z,c,u,v,id,grade)=>{
        push(x,y,z,c)
        uv.push(u,v,serviceID(id,grade))
      }
      const model=workShell(work,shape,levels,longestEdge,style.edge,variant,observed,append)
      const start=vertices.length/3;
      serviceDetail(shape,model,levels[0],variant,append);
      if(vertices.length/3>start)trim.push(start,vertices.length/3);
      for(let j=0;j<shape.length;j++){
        const a=shape[j],d=shape[(j+1)%shape.length]
        walls.push(a.x+left,a.y+top,d.x+left,d.y+top)
      }
      const flags=(work.tint||observed?.photo?1:0)|(model.rise?(work.pitched?2:4):0)|8|
         (work.kind===1?16:work.kind===4?32:0)|(work.measuredBays?64:0)|(work.inferredUse?128:0)
      shells.push(shellRange(vertices,first,left,top,false,false,trim,false,flags))
      continue
    }
    if(pitch && observed) {
      emitPitch(pitch,observed,shape,high,roof,(x,y,z,c,u,v,id)=>{
        push(x,y,z,c);
        uv.push(u,v,id);
      });
    } else for (const tri of T.ShapeUtils.triangulateShape(shape, [])) {
      for (const n of tri) {
        push(shape[n].x, high, shape[n].y, roof);
        if (tour) {
          const x = (shape[n].x - anchor.x) * 69,
            z = (shape[n].y - anchor.y) * 69;
          uv.push(x * ux + z * uz, z * ux - x * uz, -2 - (variant % 37));
        }
      }
    }
    const groundAt = tour
      ? shape.map((v) => height(left + v.x, top + v.y))
      : [];
    const winding = tour && T.ShapeUtils.isClockWise(shape) ? -1 : 1;
    // Use the wall's illustrative paint age on exposed intermediate lips.
    // The upper coping, general trim and school/industrial finishes stay
    // in their own material ranges. No extra attribute or texture.
    const key = (((variant >>> 6) % 127) * 0.618034) % 1;
    const finishTint = tour ? exteriorPaint(b, style, variant, observed?.wall) : undefined;
    // The reveal is already brighter than the photographed wall. Blend
    // the pigment lightly here and keep the coping and metal neutral.
    plaster.copy(light);
    if (finishTint) {
      plaster.r = Math.min(1.08, light.r * (.54 + .46 * finishTint[0]));
      plaster.g = Math.min(1.08, light.g * (.54 + .46 * finishTint[1]));
      plaster.b = Math.min(1.08, light.b * (.54 + .46 * finishTint[2]));
    }
    reveal.copy(plaster).multiplyScalar(.73);
    const lipID = style.schoolArea || style.industrial || !style.entrance
      ? -1 : -1.125 - ((key * 9.303) % 1) * 0.25;
    for (let j = 0; j < shape.length; j++) {
      const a = shape[j],
        d = shape[(j + 1) % shape.length];
      // A short footing below the lower corner replaces 26 m of buried wall.
      let bottom = tour
        ? Math.min(
            groundAt[j],
            groundAt[(j + 1) % shape.length],
            high - 2.6 / 69,
          ) - 0.055
        : ground - 0.38;
      // At street level use the directional light and the sky, rather
      // than darkening one arbitrary half of the normals a second time.
      const col = tour || d.y - a.y > (d.x - a.x) * 0.4 ? light : shade;
      if (tour) {
        walls.push(a.x + left, a.y + top, d.x + left, d.y + top);
        const length = a.distanceTo(d)*69;
        const wall = elevation(style, variant, j, length, shellHeight(buildingMetres));
        const { layout, span, stories, projection, slabStep, piers } = wall;
        const metres = shellHeight(buildingMetres) - (pitch?.rise ?? 0);
        const kind = galleryType(style, wall, variant, j, longestEdge, length, metres);
        // Bit 22 is only for inferred office glazing. The surveyed shop
        // mesh, homes, schools and industrial facades keep their old codes.
        const office = style.entrance===4 && style.family<2 && !style.schoolArea &&
          !style.industrial && wall.role<5 && (layout===0 || layout===2 || layout===3);
        const panel = facadeId(wall, kind) + (office ? 4194304 : 0) + (finishTint ? paintBit : 0);
        const baseA = groundAt[j],
          baseD = groundAt[(j + 1) % shape.length];
        // Split the ground floor only on a slope. Previously UVs
        // sheared the upper windows across horizontal gallery floors.
        const cut = entranceCut((baseA-ground)*69, (baseD-ground)*69, metres, stories);
        const level = (x:number,z:number) => 69*(height(left+x,top+z)-ground);
        const entry = !pitch && entranceCourt(
          style, wall, variant, j, length, cut.first, shape, winding,
          level,
        );
        const podium = !pitch && podiumPlan(
          style, wall, variant, j, longestEdge, length, cut.first, shape, winding, level,
        );
        const opening = entry || podium;
        if (hasBands(buildingMetres, length)) {
          // Only these inferred projections are optional at a distance.
          trim.push(vertices.length/3);
          // Project a shallow concrete sunshade along the outside of this facade.
          const normal = new T.Vector2(d.y - a.y, a.x - d.x)
            .normalize()
            .multiplyScalar(projection * winding / 69);
          const e = a.clone().add(normal),
            f = d.clone().add(normal);
          const balcony = layout===1 || layout===4;
          if(piers) {
            // Load-bearing fins give the recess real parallax. Use the same
            // geometry buffer/shadow pass as the footprint, no extra draws.
            const columns = Math.min(6,span*(layout===6?2:1));
            const w = (layout===6?.135:balcony?.22:.285)/length;
            const cap = pitch ? high : high+.0038;
            const wing = kind ? galleryPier(projection) : undefined;
            const depth = wing?.factor ?? (layout===3?.66:.95);
            const taper = wing && style.entrance===2 ? wing.taper / length : 0;
            for(let i=0;i<=columns;i++){
              if(i>0&&i<columns&&span>6)continue;
              const t = Math.min(1-w,Math.max(0,i/columns-w/2));
              const a0 = a.clone().lerp(d,t), a1 = a.clone().lerp(d,t+w);
              const a2 = a1.clone().addScaledVector(normal,depth);
              const a3 = a0.clone().addScaledVector(normal,depth);
              // Splay the inside of each end return only. Keep outside
              // corners, centre piers and the full bearing at the rail.
              if(taper && i===0) a1.copy(a).lerp(d,t+w-taper);
              if(taper && i===columns) a0.copy(a).lerp(d,t+taper);
              const base = bottom + .018;
              for(const [l,r,tint] of [[a0,a3,reveal],[a3,a2,plaster],[a2,a1,reveal]] as const){
                const u = l.distanceTo(r);
                for(const [v,y] of [[l,base],[l,cap],[r,cap],[l,base],[r,cap],[r,base]] as const) {
                  push(v.x,y,v.y,tint);
                  uv.push(v===l?0:u*13.,y*13.,-1);
                }
              }
              // Close only the newly exposed back of each projecting fin.
              // The cap and its fin drop out together at a distance.
              if (podium && t*length > podium.left && (t+w)*length < podium.right) {
                const lo = ground+podium.sill/69, hi = ground+podium.eave/69;
                for (const [v,y] of [[a1,lo],[a1,hi],[a0,hi],[a1,lo],[a0,hi],[a0,lo]] as const) {
                  push(v.x,y,v.y,reveal);
                  uv.push(v===a1?0:w*length,y*69,-52);
                }
              }
            }
          }
          // Unwrap the soffit out from the surveyed edge and continue
          // up the lip. Using x + z pinches the UVs to zero on diagonals.
          const alongPhase = ((variant % 251 + j * 97) % 251) / 251;
          for (
            let floor = 1;
            floor <= stories-(pitch?1:0);
            floor += slabStep
          ) {
            const sill = ground + bandAboveBase(metres, stories, floor) / 69;
            const lip = sill + bandThickness(layout, floor === stories) / 69;
            const bandStart = vertices.length / 3 + 6;
            for (const [v, y] of [
              [a, sill],
              [d, sill],
              [e, sill],
              [d, sill],
              [e, sill],
              [f, sill],
              [e, sill],
              [f, sill],
              [e, lip],
              [f, sill],
              [e, lip],
              [f, lip],
            ] as const) {
              push(v.x, y, v.y, y === sill ? shade : light);
              if (floor === stories && vertices.length / 3 > bandStart)
                uv.push(v === e ? 0 : length, y === sill ? 0 : 1, -45);
              else {
                const along = v === d || v === f ? length : 0;
                const inner = v === a || v === d;
                const depth = inner ? 0 : projection;
                const u = alongPhase + along * (14 / 69);
                const t = y * 14 + depth * (14 / 69);
                // The soffit closes against the wall here. Pack a single
                // exact bit at the inner vertices only (decoded below).
                uv.push(u, t, inner ? -127 / 128 : vertices.length / 3 > bandStart ? lipID : -1);
              }
            }
            if (kind && floor < stories) {
              galleries++;
              gallery(length, wall, kind, variant, (u, h, depth, tx, ty, part, tone) => {
                const k = u / length, t = depth / projection;
                vertices.push(
                  a.x + (d.x-a.x)*k + normal.x*t, lip + h / 69,
                  a.y + (d.y-a.y)*k + normal.y*t,
                );
                const pigment = part === -46 ? plaster : light;
                colors.push(pigment.r * tone, pigment.g * tone, pigment.b * tone);
                uv.push(tx,ty,part);
              });
            }
          }
          trim.push(vertices.length/3);
        }

        const floors = stories/2;
        const split = cut.split || opening ? ground + cut.first / 69 : high;
        const start = cut.split ? .5 : floors;
        const lowA = ((bottom-ground)*69 - cut.a)*.5/(cut.first-cut.a);
        const lowD = ((bottom-ground)*69 - cut.b)*.5/(cut.first-cut.b);
        if (opening) {
          // Split only this storey's wall. Leave all other bays, upper
          // windows and the measured outline intact. The returns and
          // ceiling must survive the switch to distant eaves.
          const dx = (d.x-a.x)/length, dz = (d.y-a.y)/length;
          const at=(u:number, depth:number, h:number, s:number, t:number,
                    part:number, tone:number) => {
            vertices.push(a.x+u*dx-depth*dz*winding,ground+h/69,
              a.y+u*dz+depth*dx*winding);
            if (part===-42) colors.push(.604*tone,.165*tone,.068*tone);
            else colors.push(col.r*tone,col.g*tone,col.b*tone);
            uv.push(s,t,part);
          };
          for (const [l,r] of [[0,opening.from],[opening.to,length]]) {
            if (r <= l) continue;
            for (const i of [0,1,2,0,2,3]) {
              const u=i===1 || i===2 ? r : l;
              const top=i>=2;
              const t=top?.5:lowA+(lowD-lowA)*u/length;
              at(u,0,top?cut.first:(bottom-ground)*69,span*u/length,t,panel,1);
            }
          }
          if (entry) {
            courtMesh(entry,panel,at);
            const screen = lobbyScreen(entry, a, d, winding, ground*69);
            if (screen) screens.push(screen);
            lobby = true;
          } else if (podium) podiumMesh(podium,panel,(bottom-ground)*69,at);
          bottom = split;
          uv.push(0,.5,panel, 0,floors,panel, span,floors,panel,
                  0,.5,panel, span,floors,panel, span,.5,panel);
        } else {
          uv.push(0,lowA,panel, 0,start,panel, span,start,panel,
                  0,lowA,panel, span,start,panel, span,lowD,panel);
        }
        if (cut.split && !opening) {
          push(a.x, bottom, a.y, col);
          push(a.x, split, a.y, col);
          push(d.x, split, d.y, col);
          push(a.x, bottom, a.y, col);
          push(d.x, split, d.y, col);
          push(d.x, bottom, d.y, col);
          uv.push(0,.5,panel, 0,floors,panel, span,floors,panel,
                  0,.5,panel, span,floors,panel, span,.5,panel);
          bottom = split;
        }
      }
      push(a.x, bottom, a.y, col);
      push(a.x, high, a.y, col);
      push(d.x, high, d.y, col);
      push(a.x, bottom, a.y, col);
      push(d.x, high, d.y, col);
      push(d.x, bottom, d.y, col);
    }
    if(tour) {
      const flags=(observed?.photo?1:0) | (pitch ? (observed?.form===6 ? 4 : 2) : 0);
      shells.push(shellRange(vertices,first,left,top,style.plateau,style.schoolArea,trim,!!style.regional,flags,galleries,lobby));
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const mat = tour
    ? new T.MeshStandardMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        roughness: 0.89,
        normalMap: plasterNormals,
        normalScale: new T.Vector2(0.54, 0.54),
        flatShading: true,
      })
    : new T.MeshBasicMaterial({
        vertexColors: true,
        side: T.DoubleSide,
      });
  if (tour) {
    g.computeVertexNormals();
    g.setAttribute("elevationUV", new T.Float32BufferAttribute(uv, 3));
    mat.onBeforeCompile = (shader) => {
      shareGlazing(shader);
      shader.fragmentShader = receiveFacadeSun(shader.fragmentShader);
      receiveBlockLight(shader, true);
      shader.uniforms.tint = natural;
      shader.uniforms.night = night;
      shader.uniforms.evening = evening;
      Object.assign(shader.uniforms, sheets);
      shader.uniforms.entries = { value: doors };
      shader.uniforms.mineral = { value: mineral };
      shader.uniforms.concrete = { value: concrete };
      shader.uniforms.atlas = { value: facadeMap };
      shader.uniforms.rainGloss = wet;
      Object.assign(shader.uniforms, streetPhoto);
      shader.vertexShader =
        "uniform vec2 photoOrigin;varying vec2 roofUV;attribute vec3 elevationUV; flat out float elevationID; varying vec3 wallCoord; varying vec3 eyePos;\n" +
        shader.vertexShader
          .replace(
            "#include <uv_vertex>",
            `#include <uv_vertex>
        vNormalMapUv=elevationUV.z< -1.5?elevationUV.xy*.22:elevationUV.z<0.?elevationUV.xy:elevationUV.xy*vec2(2.6,1.8)+fract(mod(elevationUV.z,512.)*.414);`,
          )
          .replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nroofUV=((modelMatrix*vec4(position,1.)).xz-photoOrigin)/12.;elevationID=elevationUV.z< -60.5?floor(elevationUV.z+.5):elevationUV.z==-0.9921875?-1.:elevationUV.z;wallCoord=vec3(elevationUV.xy,(elevationUV.z-elevationID)*128.);if(elevationID>=8388608.){elevationID-=8388608.;wallCoord.z=1.;}eyePos=(modelViewMatrix*vec4(position,1.)).xyz;",
          );
      shader.fragmentShader =
        "uniform sampler2D detailPhoto,glazing;varying vec2 roofUV;uniform vec3 tint;uniform float rainGloss,night,evening;uniform sampler2D concrete,mineral;uniform sampler2D entries; uniform sampler2D atlas; flat in float elevationID; varying vec3 wallCoord; varying vec3 eyePos;\n" +
        shader.fragmentShader
          .replace("#include <common>", "#include <common>\n" + skyUv + sheetSampling)
          .replace(
            "#include <color_fragment>",
            `#include <color_fragment>
        // Interpolating a large packed ID can switch panels for single
        // pixels, even when all three corners carry the exact same number.
        bool officePane=elevationID>=4194304.;
        vec3 facade=vec3(wallCoord.xy,officePane?elevationID-4194304.:elevationID);
        vec3 minerals=texture2D(mineral,vNormalMapUv).rgb;
        vec3 aging=texture2D(concrete,vNormalMapUv).rgb;
        float glassMask=0., porousFilm=0., sealedFace=0., paintSky=1.;
        vec2 ridgeSlope=vec2(0.);
        float roofGloss=0.;
        float roughSheet=-1., metalSheet=0.;
        ${workMaterial}${courtShader}${galleryShader}${roofFinishShader}if(facade.z< -1.5) {
          vec2 metre=facade.xy;
          float id=abs(facade.z);
          vec2 stainUV=metre*.078+fract(id*vec2(.681,.224));
          float stain=texture2D(concrete,stainUV).r;
          float soil=smoothstep(.13,.35,stain+.26*aging.r);
          float finish=fract(id*.382);
          vec2 uv=metre/mix(vec2(2.8,3.2),vec2(5.2,4.6),finish);
          vec2 seam=abs(fract(uv+.5)-.5);
          float feather=max(.005,.45*length(fwidth(uv)));
          float joint=1.-smoothstep(.003,.009+feather,min(seam.x,seam.y));
          float fade=1.-smoothstep(.025,.22,feather);
          float slab=fract(dot(floor(uv),vec2(.347,.779))+id*.619);
          diffuseColor.rgb*=mix(.39,.91,soil)*(.75+aging.r)*(.94+.1*slab);
          diffuseColor.rgb*=1.-(.09+.19*finish)*joint*fade;
          // Aerial luma modulates the local concrete, without embossing an
          // unregistered photograph onto the walls or moving the footprint.
          vec4 survey=texture2D(detailPhoto,roofUV);
          vec2 limit=abs(roofUV-.5);
          float valid=smoothstep(.45,.95,survey.a)*(1.-smoothstep(.43,.49,max(limit.x,limit.y)));
          float value=dot(survey.rgb,vec3(.24,.64,.12));
          diffuseColor.rgb*=mix(1.,clamp(.60+value*1.52,.65,1.36),valid);
          float ridge=metre.x*2.55;
          float ribs=cos(ridge*6.2831853)*(1.-smoothstep(.20,.72,fwidth(ridge)));
          diffuseColor.rgb*=1.+.14*ribs*step(.79,finish);
          diffuseColor.rgb*=1.-rainGloss*.29;
        }else if(facade.z<0.) {
          float ledge=texture2D(concrete,vNormalMapUv*vec2(3.65,.48)).r;
          diffuseColor.rgb*=clamp(.81+.96*(aging.r-.19)+.66*(ledge-.19),.54,1.08);
          diffuseColor.rgb*=mix(vec3(.92,.87,.79),vec3(1.),smoothstep(.05,.18,ledge));
          if(facade.z<=-1.125 && facade.z>=-1.375){
            float exposure=smoothstep(.115,.914,-4.*(facade.z+1.125));
            float runoff=smoothstep(.001,.016,.182-ledge);
            float visible=1.-smoothstep(.016,.073,fwidth(vNormalMapUv.x));
            float trail=exposure*visible*(.10+.75*runoff)*(1.+.12*rainGloss);
            diffuseColor.rgb*=mix(vec3(1.),vec3(.51,.48,.435),trail);
          }
        }else{
          vec3 eyeDx=dFdx(eyePos), eyeDy=dFdy(eyePos);
          vec3 wallArea=cross(eyeDx,eyeDy);
          vec3 normalWall=normalize(wallArea);
          float grazing=1.-min(1.,abs(dot(normalWall,normalize(eyePos))));
          vec3 viewUp=viewMatrix[1].xyz;
          ${windowBays}
          ${groundEntry}
          // Paint on a service return, with joints and lower mineral staining.
          if(role>5.5) {
            // Painted cladding on the unglazed face of a shop. Resolve
            // recessed joints only if the projected strip is wide enough.
            vec2 grid=facade.xy*vec2(6.,5.);
            vec2 seam=abs(fract(grid+.5)-.5);
            vec2 scale=max(fwidth(grid),vec2(.003));
            vec2 channel=(1.-smoothstep(vec2(.007),vec2(.013)+scale,seam))*
                      (1.-smoothstep(vec2(.021),vec2(.13),scale));
            wall=mix(vec3(.86,.842,.743),vec3(.739,.795,.793),seed);
            wall*=clamp(.926+aging.r*.5,.88,1.14)*(.99-.18*max(channel.x,channel.y));
            float flute=grid.x*11.;
            wall*=1.-.047*cos(flute*6.2831853)*(1.-smoothstep(.16,.44,fwidth(flute)));
          }else if(role>4.5) {
            vec2 joint=abs(fract(facade.xy*vec2(5.,2.)+.5)-.5);
            float line=smoothstep(.0,.018,min(joint.x,joint.y));
            wall=vec3(.44,.46,.45)*(.76+.24*line)*(.78+aging.r);
            // Perforated breeze-block screens on a subset of stair returns.
            // Suppress subpixel holes instead of shimmering in the distance.
            if(seed>.67) {
              vec2 bay=fract(facade.xy*vec2(1.,2.));
              vec2 edge=min(bay,1.-bay);
              float inset=smoothstep(.098,.115,min(edge.x,edge.y*.82));
              vec2 pattern=facade.xy*vec2(8.,24.);
              vec2 flower=abs(fract(pattern)-.5);
              float hole=length(flower-vec2(.196));
              float footprint=length(fwidth(pattern));
              float opening=mix(1.-smoothstep(.127,.185,hole),.35,smoothstep(.22,.68,footprint));
              wall*=1.-inset*(.08+.52*opening);
            }
          }
          float ao=.22+.51*smoothstep(-.012,.094,facade.y)+.27*smoothstep(.0,.42,facade.y);
          // Diffuse sky visibility under balcony slabs. Relative to each
          // floor rather than an equirectangular screen-space gradient.
          float corner=1.-smoothstep(.017,.143,sideStrip);
          float under=1.-smoothstep(.018,.29,1.-storeyY);
          float aoDepth=mix(.17,.38,step(3.5,layoutId)+step(.5,layoutId)*(1.-step(1.5,layoutId)));
          ao*=1.-(.47*corner+.95*under)*aoDepth*fadeRC;
          ao*=1.-.36*inset*(1.-hasEntry);
          if(galleryRC){
            // Diffuse sky is screened by the coping even on cloudy days.
            ao*=.94-.21*(1.-smoothstep(.12,.62,storeyY))*step(.5,storey);
            ao*=.96-.16*smoothstep(.52,.986,storeyY);
          }
          // Transmission is packed separately from colour. Ochre curtains,
          // dark glass and clear sky all occupy the same physical openings.
          // A separate range of the door channel is reserved for small lamps.
          float panes=curtain ? glazingArea : (1.-baySample.a)*2.;
          float pane=clamp(mix(panes,shopGlass,hasEntry),0.,1.)
                     *smoothstep(-.002,.018,facade.y);
          if(role>4.5)pane=0.;
          ${paintExposure}
          wall=mix(aging,wall,smoothstep(-.012,.012,facade.y));
          // Runoff beneath horizontal joints; splash and moss at the plinth.
          vec2 spot=vec2(vNormalMapUv.x*2.32,vNormalMapUv.y*.36);
          float streak=texture2D(concrete,spot).r;
          float wash=smoothstep(.12,.37,streak+aging.r*.45);
          float drip=pow(fract(facade.y*2.+.013),4.);
          float grime=clamp(1.+1.17*(aging.r-.18),.75,1.15);
          float splash=1.-smoothstep(-.04,.035+.094*wash,facade.y);
          vec3 cement=mix(wall,vec3(dot(wall,vec3(.26,.62,.12))),.12+.42*seed);
          cement*=mix(vec3(.74,.76,.64),vec3(1.),1.-splash);
          cement*=1.-(.12+.35*wash)*drip*lipWash;
          // Bleached painted bays with darker reveals and grime below the lip.
          float column=fract((floor(facade.x)+1.)*.391+seed);
          float coping=1.-smoothstep(.014,.046,abs(fract(facade.y*2.+.5)-.5));
          cement*=mix(vec3(.81,.83,.86),vec3(1.06,1.01,.93),column);
          cement*=1.-(.10+.24*seed)*coping*lipWash;
          if(role>5.5){
            // Pale folded and painted panels rather than bare concrete.
            cement=mix(cement,wall,.68);
            grime=mix(1.,grime,.36);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),.72);
          }
          diffuseColor.rgb*=cement*grime*ao*(.83+.17*minerals.r);
          // The concrete sample was calibrated on pale plaster. Keep it
          // off glass and vary ageing per building rather than per storey.
          float salt=fract(seed*9.303);
          float coat=(.18+.82*salt)*(1.-pane);
          float oxide=smoothstep(.19,.37,streak+.06*aging.r);
          diffuseColor.rgb*=mix(vec3(1.),vec3(.89,.80,.73),coat*drip*oxide);
          // Weathering is illustrative. Reuse the mineral samples, without
          // ageing the glazing, door, vent, signs or sheet-metal frontage.
          // Atlas alpha is transmission, not coverage. Even the lightly
          // tinted glass transmits at least 2*(255-214)/255 at full size.
          float renderFace=renderMask*(1.-smoothstep(.006,.27,pane))*(1.-hasEntry)*fadeRC;
          if(role<5.5 && renderFace>.005){
            // +Z points south. The annual exposure must not turn with
            // the camera, change with the time selector or reset each floor.
            float sunward=.5+.5*dot(normalWall,viewMatrix[2].xyz);
            float service=smoothstep(.115,.914,salt);
            float worn=renderFace*service;
            // Linear red of concrete_wall_004 is concentrated around .18.
            // The elongated existing sample carries the run from the lip.
            float damp=clamp(.36+32.*(.179-streak),0.,1.);
            float intake=fract((shadeID+3.21)*shadeID*8.138+.492*step(.5,modUV.x));
            float fall=spout.y;
            float bendRun=clamp((streak-.18)*.79,-.013,.013);
            float fine=1.-smoothstep(.012,.045,max(pixel.x,pixel.y));
            float tail=abs(spout.x+bendRun*smoothstep(.0,.18,fall));
            float drain=1.-smoothstep(.004,.036+.022*intake+pixel.x*.58,tail);
            drain*=smoothstep(.0,.019,fall)*(1.-smoothstep(.012,.065+.259*intake,fall));
            drain*=fine*(.28+.72*intake)*(.56+.8*damp);
            float seep=drip*smoothstep(.36,.91,damp);
            float foot=splash*(.24+.49*damp);
            porousFilm=worn*min(1.,drain+.73*seep+foot);
            vec3 tide=mix(vec3(.40,.45,.385),vec3(.48,.426,.36),sunward);
            diffuseColor.rgb*=mix(vec3(1.),tide,porousFilm);
            float chalk=worn*sunward*(1.-.71*rainGloss)*(1.-damp)*(1.-under);
            diffuseColor.rgb*=vec3(1.)+chalk*vec3(.124,.109,.089);
          }
          ${paintedPlaster}
          // Reproject the same sky as the cabin glass. Vary blind heights by
          // window, holding them fixed as the camera turns or time changes.
          // Independently glazed panes: a very small tilt and a shallow
          // bow, rather than one continuous mirror across the whole floor.
          vec2 cell=vec2(sash.x*(sliding?2.:3.),sash.y);
          vec2 bend=fract(cell)-.5;
          float section=fract(dot(bayIndex,vec2(.7071,.315))+floor(cell.x)*.738+seed);
          vec2 tilt=vec2(section-.5,fract(section*8.34)-.5)*.018 + bend*.017;
          vec3 glazingNormal=normalize(normalWall+(cross(normalWall,viewUp)*tilt.x+viewUp*tilt.y)*fadeRC);
          vec3 ray=inverseTransformDirection(reflect(normalize(eyePos),glazingNormal),viewMatrix);
          vec3 reflection=glassClouds(glazing,ray,1.).rgb;
          // The dusk sky already carries direction-dependent colour.
          // Keep its previous reflected luminance without adding a second
          // orange cast. Correct only sky rays on inferred upper windows,
          // before replacing them with nearby walls, traffic and foliage.
          if(skyOffset.y<.25 && storey>.5 && (officePane || wallCoord.z>.5)){
            const vec3 luma=vec3(.2126,.7152,.0722);
            vec3 film=tint*tint;
            float energy=dot(reflection*film,luma)/max(.0001,dot(reflection,luma));
            reflection*=energy/film;
          }
          float reveal=sash.y;
          float blind=step(.64,lamp)*smoothstep(1.38-lamp,1.41-lamp,reveal);
          // Coated shopfronts, clear domestic panes and ribbon windows
          // return different fractions of the street. Attenuate the room as
          // the reflection takes over at grazing angles, in linear light.
          float coating=fract(seed*5.4+float(curtain)*.21);
          float normalF=mix(mix(.116,.196,coating),mix(.18,.27,coating),float(frameWall||ribbon));
          normalF=mix(normalF,.092+.048*coating,hasEntry);
          float fresnel=mix(normalF,.81,pow(grazing,5.));
          // Recessed rooms in window space. Intersect a view ray with the
          // side, back and ceiling planes; the sill and glazing stay outside.
          // No added geometry, textures or view-dependent changes to occupancy.
          vec2 roomUV=sash;
          float footprint=length(fwidth(facade.xy*bayCount));
          float nearby=(1.-smoothstep(.63,1.12,length(eyePos)))*(1.-hasEntry);
          float roomLight=1.;
          if(pane>.055 && nearby>.01){
            vec3 inward=normalize(eyePos);
            vec3 up=viewMatrix[1].xyz;
            vec2 drift=vec2(dot(inward,cross(up,normalWall)),dot(inward,up))/max(.09,1.-grazing);
            // On reversed rings the room is also behind the moved sash.
            drift*=vec2(facing*(curtain?.72:1.03),.96);
            vec2 travel=(step(vec2(0.),drift)-roomUV)/(drift+sign(drift)*.0001+vec2(.00001));
            travel=mix(vec2(8.),travel,step(vec2(.0001),abs(drift)));
            float depth=clamp(min(travel.x,travel.y),0.,1.);
            vec2 hit=roomUV+drift*depth;
            float ceiling=smoothstep(.97,1.,hit.y);
            float edge=min(hit.x,1.-hit.x);
            float side=1.-smoothstep(0.,.04,edge);
            float shade=(.45+.55*lamp)*(.84-.48*depth);
            vec3 room=mix(vec3(.045,.063,.077),vec3(.27,.226,.170),lamp)*shade;
            room+=vec3(.046,.042,.036)*side*(1.-depth);
            room+=vec3(.094,.093,.083)*ceiling;
            float panelLight=(1.-smoothstep(.09,.14,abs(depth-.53)))*(1.-smoothstep(.11,.18,abs(hit.x-.5)))*ceiling;
            roomLight=.58+.65*(1.-depth)+1.38*panelLight;
            room+=vec3(.26,.24,.21)*panelLight*step(.45,lamp);
            // Blind slats disappear before their pitch falls below one pixel.
            float slat=cos(138.23*reveal)*(1.-smoothstep(.01,.026,footprint));
            // Blinds sit behind the framed panes. A group of neighbours
            // share a type of fabric, not the exact same open height.
            float fabricID=fract(shadeID*5.36+seed);
            float curtainDepth=sliding?.071:.032;
            vec2 projected=roomUV+drift*curtainDepth;
            float closing=step(.49,fabricID)*smoothstep(.20+.49*lamp,.22+.49*lamp,projected.y);
            float pulled=step(.47,fabricID)*smoothstep(.188+.21*lamp,.215+.21*lamp,abs(projected.x-.5));
            float fold=cos(83.7*projected.x+sin(projected.x*14.4))*(1.-smoothstep(.022,.087,footprint));
            vec3 linen=mix(vec3(.373,.359,.32),vec3(.39,.485,.501),shadeID);
            vec3 fabric=linen*(sliding?.82+.18*fold:.87+.13*slat)*(.74+.26*lamp);
            bool domestic=household>=0.;
            if(domestic) {
              // A partially drawn pair of linen curtains, behind the frame
              // and leaves. Positions repeat with the building in every view.
              float opening=.045+.352*fract(household*7.1);
              float shift=(fract(household*13.)-.5)*.14;
              float hem=abs(projected.x-.5+shift);
              float blur=clamp(footprint*.45,.012,.11);
              pulled=smoothstep(opening-blur,opening+blur,hem);
              vec3 cotton=mix(vec3(.45,.42,.365),vec3(.235,.319,.331),shadeID);
              fabric=cotton*(.88+.12*fold)*(.66+.34*lamp);
            }
            bool folded=sliding||(domestic&&household>.43);
            float veil=folded?pulled:curtain?closing:blind;
            room*=.82+.27*shadeID;
            float covered=veil*smoothstep(.0,curtainDepth,depth);
            room=mix(room,fabric,covered*.88);
            ${roomShading}
            float through=folded?.43+.13*fold:.38+.105*slat;
            roomLight=mix(1.,mix(roomLight,through,covered),nearby);
            diffuseColor.rgb=mix(diffuseColor.rgb,room,pane*nearby*(curtain?.87:.62));
          }
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.34,.302,.246),.62*blind*pane*(1.-nearby));
          diffuseColor.rgb*=1.-pane*fresnel*(1.-night);
          if(pane>.035){
            ${reflectedStreet}
            // Environment highlights should stay visible in shade, instead
            // of multiplying the reflection by the direct light a second time.
            totalEmissiveRadiance+=outdoor*mix(vec3(.79,.97,.98),vec3(1.,.93,.835),seed)*pane
             *mix(fresnel,.18+.42*pow(grazing,4.),night)*tint*tint*(1.-.65*night);
          }
          float level=fract(floor(facade.y*2.)*.371+seed);
          diffuseColor.rgb*=.955+.065*level;
          glassMask=pane;
          if(surfaceReady>.5){
            // A local lime-wash layer follows each bay through changes of
            // view. Restrict exposed aggregate to opaque cement.
            vec2 pigment=facade.xy*vec2(1.46,2.54)+vec2(seed,seed*.33);
            Sheet lime=panelAt(6.,pigment);
            float saltAir=(1.-pane)*(1.-hasEntry)*(.31+.26*seed);
            float peel=clamp(lime.oxide*(.37+.63*wash)+.28*splash,0.,.84);
            diffuseColor.rgb*=mix(vec3(1.),lime.albedo*mix(vec3(1.01),vec3(.68,.63,.53),peel),saltAir);
            ridgeSlope+=lime.slope*saltAir*(1.+.64*porousFilm-.29*sealedFace);
          }
          diffuseColor.rgb*=1.-.39*lamp*pane;
          ${interiorLighting}
        }`,
          )
          .replace(
            "#include <aomap_fragment>",
            `#include <aomap_fragment>
        // Occlude only diffuse and specular sky. The sun has its PCF
        // receiver, and the local evening spill is added after this.
        reflectedLight.indirectDiffuse*=paintSky;
        reflectedLight.indirectSpecular*=mix(1.,paintSky,.45);
        if(elevationID==-1.){
          float root=clamp(wallCoord.z,0.,1.);
          float foot=root*(.19+.81*root)*(1.-smoothstep(.28,.96,fwidth(wallCoord.z)));
          reflectedLight.indirectDiffuse*=vec3(1.)-vec3(.29,.31,.33)*foot;
          reflectedLight.indirectSpecular*=1.-.34*foot;
        }`,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `#include <roughnessmap_fragment>
        roughnessFactor=mix(clamp(minerals.g,.62,.98)-.19*rainGloss-.052*sealedFace,.15,glassMask);
        roughnessFactor+=min(1.-roughnessFactor,porousFilm*(.049-.16*rainGloss));
        if(facade.z< -1.5)roughnessFactor=mix(max(.18,roughnessFactor-roofGloss),.31,rainGloss);
        if(roughSheet>=0.)roughnessFactor=mix(clamp(roughSheet,.21,.94),.24,.88*rainGloss);
`,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `#include <metalnessmap_fragment>
        metalnessFactor=metalSheet;
`,
          )
          .replace(
            "#include <normal_fragment_maps>",
            `
        vec3 grain=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;
        grain.xy=grain.xy*normalScale*(1.-glassMask)*(1.-.28*sealedFace)+ridgeSlope;
        normal=normalize(tbn*grain);`,
          );
    };
  }
  const mesh = new T.Mesh(g, mat);
  if (tour) {
    mesh.userData.gsiCount = gsiCount;
    mesh.userData.plateauCount = plateauCount;
    mesh.userData.openRoofs = shelterCount;
    mesh.userData.openPlateau = plateauShelters;
    mesh.userData.regionalCount = regionalCount;
    mesh.userData.schoolCount = schoolCount;
    mesh.userData.walkWalls = walls;
    mesh.userData.footprints = build;
    mesh.userData.lobbyScreens = screens;
    buildingView(mesh,shells);
  }
  return mesh;
}
function block(
  features: Features,
  left: number,
  top: number,
  size: number,
  height: Height,
  redraw: () => void,
  distant: boolean,
  sources?: ReturnType<typeof groundSources>,
) {
  const g = new T.PlaneGeometry(128, 128, 64, 64)
    .rotateX(-Math.PI / 2)
    .translate(64, 0, 64);
  const v = g.attributes.position;
  for (let i = 0; i < v.count; i++)
    v.setY(i, height(left + v.getX(i), top + v.getZ(i)));
  g.computeVertexNormals();
  const SurfaceMaterial = size === tourSize ? T.MeshStandardMaterial : T.MeshLambertMaterial;
  const material = new SurfaceMaterial({
    map: raster(features, size),
    color: size === tourSize ? 0xd3d7cf : 0xffffff,
    depthWrite: size !== tourSize,
    transparent: true,
  });
  const land = size === tourSize ? landColour(left, top, redraw, sources) : undefined;
  const soil = land && soilTextures(redraw);
  if (land)
    material.onBeforeCompile = (shader) => {
      groundContact(shader);
      receiveBlockLight(shader);
      Object.assign(shader.uniforms, streetPhoto);
      Object.assign(shader.uniforms,soil,plotUniforms,{wet,porchLevel:evening});
      shader.uniforms.biome = land.surface;
      shader.uniforms.aerial = { value: land.tex };
      shader.uniforms.terrainDetail = { value: groundTexture(redraw) };
      shader.vertexShader =
        "varying vec2 ground,photoUV,parcelUV;uniform vec2 photoOrigin,plotOrigin;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nground=position.xz*69.;photoUV=((modelMatrix*vec4(position,1.)).xz-photoOrigin)/12.;parcelUV="+plotUV+";",
        );
      shader.fragmentShader =
        soilSamples + swatch + shoreWeights +
        "uniform float porchLevel; uniform sampler2D aerial,detailPhoto,biome,localPlots,shore; varying vec2 ground,photoUV,parcelUV;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
      vec3 base=diffuseColor.rgb;
      float green=smoothstep(.04,.16,base.g-base.r);
      float water=smoothstep(.147,.29,base.b-base.r);
      float pavement=smoothstep(.22,.41,base.r);
      vec2 xy=ground/4.;
      vec3 earth=swatch(xy,vec2(0.,0.));
      vec3 lawn=swatch(xy,vec2(1.,1.));
      vec3 street=swatch(xy,vec2(0.,1.));
      vec3 tiles=swatch(xy,vec2(1.,0.));
      vec3 groundColor=mix(street,mix(tiles,earth,smoothstep(.025,.105,base.r-base.b)),pavement);
      vec3 turf=mix(lawn,vec3(dot(lawn,vec3(.26,.62,.12))),.34);
      vec4 gsi=texture2D(aerial,vMapUv);
      vec4 detailed=texture2D(detailPhoto,photoUV);
      vec2 edge=abs(photoUV-.5);
      float coverage=smoothstep(.4,.95,detailed.a)*(1.-smoothstep(.43,.49,max(edge.x,edge.y)));
      gsi=mix(gsi,detailed,coverage);
      float plants=smoothstep(.009,.057,gsi.g-max(gsi.r,gsi.b))*gsi.a;
      // Weights, not interpolated category numbers. Preserve the mapped
      // road surface, beach outlines and parking paint above the 10 m grid.
      vec4 field=texture2D(biome,vec2(vMapUv.x,1.-vMapUv.y));
      // Sharper OSM rings over the coarser habitat. Filter continuous
      // weights, not a class number, so the seams don't grow a false forest.
      vec4 parcel=texture2D(localPlots,parcelUV);
      vec2 limit=abs(parcelUV-.5);
      float within=1.-smoothstep(.39,.49,max(limit.x,limit.y));
      // Keep the shoreline on the visible ground. A sea-level quad with
      // no terrain depth used to show cyan streaks through hillside streets.
      vec4 coast=texture2D(shore,parcelUV);
      float tideCoverage=within*smoothstep(.015,.34,coast.g);
      float shoreM=(coast.r*2.-1.)*(1.-coast.g)*${shoreRange}.;
      float seaSide=smoothstep(-.48,.48,shoreM);
      water=mix(water,seaSide,tideCoverage);
      // Simultaneous red + green is an OSM park boundary. A park may
      // include plazas and playgrounds. Keep them paved unless supported
      // by a colour signal from an aerial photograph or land cover.
      float garden=clamp(parcel.r+parcel.g-1.,0.,1.);
      parcel.rg=max(vec2(0.),parcel.rg-garden);
      float sealed=smoothstep(1.04,1.91,parcel.g+parcel.b);
      parcel.gb=max(vec2(0.),parcel.gb-sealed);
      float mapped=within*min(1.,dot(parcel,vec4(1.))+sealed);
      field=clamp(field*(1.-mapped)+parcel*within,0.,1.);
      float mappedSand=smoothstep(.149,.207,base.r-base.b)*(1.-green);
      ${patchSamples}
      float activity=pavement*(1.-mappedSand)*(1.-water);
      float excess=2.*gsi.g-gsi.r-gsi.b;
      float shaded=field.r*smoothstep(.008,.038,excess)*(1.-smoothstep(.19,.36,gsi.g))*gsi.a;
      float growth=activity*(1.-.75*coverage*(1.-max(plants,shaded)));
      float wood=field.r*growth;
      float grass=max(max(green,plants*pavement)*(1.-mapped),field.g*growth);
      // Sun-bleached park turf has a small excess-green signal even in
      // midsummer. Do not brighten sealed areas or make roofs into grass.
      float warm=garden*within*activity*coverage*(1.-smoothstep(.025,.063,gsi.b-gsi.g));
      float meadow=warm*smoothstep(.004,.022,excess);
      // A mown pitch does not have the hue of a continuous tree canopy.
      // Require corroborating WorldCover grass AND a warm aerial signal.
      float mown=warm*field.g*smoothstep(-.009,.013,excess);
      grass=max(grass,meadow);
      groundColor=mix(groundColor,street*1.14,sealed*activity*within);
      vec3 limestone=mix(tiles*.89,earth*.84,.52);
      groundColor=mix(groundColor,limestone,field.a*activity);
      groundColor=mix(groundColor,turf*vec3(1.05,.89,1.07)*soilPatch,grass);
      groundColor=mix(groundColor,mix(turf,earth,.24)*vec3(.92,.88,.68)*soilPatch,mown);
      ${cropColour}
      vec3 leafLitter=mix(earth*vec3(.34,.29,.20),turf*vec3(.70,.71,.76),.51);
      groundColor=mix(groundColor,leafLitter*soilPatch,wood);
      // Street contact RGB encodes attenuation, parking surface and paint.
      // Read in the same projection as the terrain, never a second flat deck.
      vec4 surfaceMark=texture2D(streetContact,contactUV*vec2(1.,.5));
      vec3 lot=surfaceMark.rgb;
      float fade=1.-smoothstep(.32,.5,max(abs(contactUV.x-.5),abs(contactUV.y-.5)));
      float asphalt=clamp((lot.r-lot.g)/max(.13,lot.r),0.,1.)*fade;
      float stripe=clamp((lot.b-lot.g)/max(.13,lot.r),0.,1.)*fade;
      // A soft soil transition only at existing greenhouse foundations.
      // Existing mapped water, paved lots and rights of way take priority.
      float growBed=clamp((lot.g-lot.r)*6.5/max(.13,lot.g),0.,1.)*fade*activity;
      growBed*=(1.-sealed*within)*(1.-wood)*(1.-garden*within)*(1.-asphalt);
      float edgeCover=clamp(.32+.62*plants+.81*fieldNoise+.65*fineNoise,.04,.94);
      vec3 tilth=mix(earth*vec3(.67,.52,.41),turf*vec3(.85,.92,.61),edgeCover);
      groundColor=mix(groundColor,tilth*soilPatch,growBed);
      // Keep weathered parking paint legible through the sub-pixel mask
      // on a phone. Both the wear and paint are confined to parking areas.
      groundColor=mix(groundColor,street*1.055,asphalt);
      float white=min(.94,stripe*1.62)*(.85+.15*smoothstep(.13,.35,street.r));
      ${parkingDetail}
      groundColor=mix(groundColor,vec3(.91,.896,.85),white);
      float depth=69./gl_FragCoord.w;
      vec3 local=pow(groundColor,vec3(2.2))*.83;
      // A z14 aerial pixel is larger than a car. Retain close surface contrast.
      local*=variation;
      vec3 colour=mix(local,local*.22+gsi.rgb*1.06,gsi.a*(.26+.60*smoothstep(10.,84.,depth)));
      colour=mix(colour,local*.13+gsi.rgb*.88,coverage*.6*smoothstep(20.,100.,depth));
      colour=mix(colour,local*.73+gsi.rgb*.36,.73*max(mown,meadow));
      // Retain the canopy shadow instead of baking a second bright crown.
      colour*=1.-.3*wood;
      // Bring back the markings on larger parking areas. Do not copy captured
      // vehicles or stale lane markings onto the 3D route itself.
      colour=mix(colour,local,asphalt*.68);
      // Yellow in the shared mask denotes the PLATEAU right-of-way.
      // The OSM centreline and the route ribbon are drawn over this layer.
      float boundary=clamp((lot.g-lot.b)/max(.13,lot.r),0.,1.)*fade;
      vec3 shoulder=vec3(.135,.14,.15)*variation*(.72+.56*street.r);
      colour=mix(colour,shoulder,boundary*.89);
      water*=1.-boundary;
      ${littoral}
      ${soilResponse}
      // Camera-facing detail comes from the existing rough turf scan. Keep
      // GSI's macro colours in the overhead view, not the blurred capture.
      colour=mix(colour,worn*vec3(.39,.89,.295)*(.64+macro.g),
        clamp(meadow*vegetation*nearGround*.83,0.,1.));
      ${apronMaterial}
      ${rootMaterial}
      ${shoreFinish}
      ${lagoonResponse}
      float porch=(1.-surfaceMark.a)*fade*(1.-boundary)*(1.-clamp(water,0.,1.));
      totalEmissiveRadiance+=porchLevel*porch*vec3(1.,.707,.437)*(.09+1.82*diffuseColor.rgb);
      ${distant ? 'diffuseColor.a*=1.-smoothstep(3.62,7.13,length(vViewPosition));' : ''}`,
        ).replace("#include <normal_fragment_begin>",soilNormals);
      if(distant) shader.fragmentShader=shader.fragmentShader.replace("#include <fog_fragment>",`
       #ifdef USE_FOG
        float amount=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth*.16);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,amount);
       #endif`);
    };
  const surface = new T.Mesh(g, material);
  surface.renderOrder = -3;
  surface.position.set(left, 0, top);
  surface.receiveShadow = size === tourSize;
  let gridKey = "";
  let level: LandLevel | undefined, sampledVersion = -1;
  const buildings =
    features.build.length && size >= 768 && size !== tourSize
      ? city(features.build, left, top, height, size === tourSize)
      : null;
  if (buildings) surface.add(buildings);
  return {
    surface,
    get level(){ return level; },
    refine(cam: T.Camera) {
      const i = Math.round(cam.position.x / 2) * 2,
        j = Math.round(cam.position.z / 2) * 2;
      if (Math.abs(left + 64 - i) > 74 || Math.abs(top + 64 - j) > 74) return;
      const key = i + ":" + j;
      const close = Math.abs(left + 64 - i) < 68 && Math.abs(top + 64 - j) < 68;
      if (key === gridKey && surface.userData.leg === cam.userData.road.at) {
        // A revised deck can recut the existing grid while paused.
        const version = (surface.geometry.getAttribute("position") as T.BufferAttribute).version;
        if (version === sampledVersion) return;
        sampledVersion = version;
        return !!level && close;
      }
      gridKey = key;
      surface.userData.leg = cam.userData.road.at;
      const grid = streetGrid(left, top, i, j, height, cam.userData.road);
      surface.geometry.dispose();
      surface.geometry = grid;
      level = readLand(grid, left, top);
      sampledVersion = (grid.getAttribute("position") as T.BufferAttribute).version;
      surface.userData.terrainView = terrainView(grid, left, top);
      return !!level && close;
    },
    size,
    buildings,
    dispose() {
      land?.dispose();
      surface.removeFromParent();
      surface.geometry.dispose();
      material.map?.dispose();
      material.dispose();
      buildings?.geometry.dispose();
      buildings?.material.dispose();
    },
  };
}
// One decoded vector source for the terrain and the route inset.
const source = new Map<string, Features>();
const waiting = new Map<string, Promise<void>>();
const failed = new Set<string>();
async function load(key: string) {
  try {
    const res = await fetch("./map/" + key + ".bin");
    if (!res.ok || !res.body) throw Error("map " + key);
    const stream = res.body.pipeThrough(new DecompressionStream("gzip"));
    source.set(key, await new Response(stream).json());
    if (source.size > 36) source.delete(source.keys().next().value!);
  } catch {
    failed.add(key);
  } finally {
    waiting.delete(key);
  }
}

export function cachedFeatures(key: string) {
  return source.get(key);
}

export async function mapFeatures(key: string) {
  if (!source.has(key) && !failed.has(key)) {
    if (!waiting.has(key)) waiting.set(key, load(key));
    await waiting.get(key);
  }
  return source.get(key);
}

function sandLayer() {
  return preparing(
    packed<Record<string, number[][]>>("shores").catch(
      (): Record<string, number[][]> => ({}),
    ),
  );
}

function wallTextures(redraw: () => void) {
  if (!facadeMap) {
    loadSheets(redraw);
    concrete = streetImage(
      "kokusai/concrete_wall_004Diffuse.webp",
      "#817766",
      redraw,
    );
    plasterNormals = streetImage(
      "kokusai/concrete_wall_004nor_gl.webp",
      "#8080ff",
      redraw,
      false,
    );
    mineral = streetImage(
      "kokusai/concrete_wall_004arm.webp",
      "#ffe300",
      redraw,
      false,
    );
    for (const tile of [concrete, plasterNormals, mineral])
      tile.wrapS = tile.wrapT = T.RepeatWrapping;
    // The map's aerial building layer runs without a drive or dome.
    reflectedSky.value ??= streetImage("trip-sky.webp", "#87d9fc", redraw);
    doors = streetImage("entrances.webp", "#acafa9", redraw);
    doors.colorSpace = T.SRGBColorSpace;
    doors.anisotropy = 4;
    facadeMap = streetImage("facades.webp", "#e6dfd1", redraw);
    facadeMap.colorSpace = T.SRGBColorSpace;
    facadeMap.anisotropy = 4;
  }
}

// The starting district is known before the first camera is created.
// Reuse the vector, measured buildings, frontage and coastal fill that
// the first street view already requests. Never prefetch an entire route.
export function prepareArrival(
  { x, z }: { x: number; z: number },
  redraw: () => void,
) {
  const key = coverKey(Math.floor(x / 128), Math.floor(z / 128));
  if (!index.includes(key)) return;
  void mapFeatures(key);
  const sand = sandLayer(), pair = primaryFacades(key);
  // Start the very same departure cell and shared material requests while
  // the island is decoding. This map is consumed in place: no extra tile
  // retention, even if the first path point is on a district boundary.
  const left = Math.floor(x / 128) * 128, top = Math.floor(z / 128) * 128;
  const ground = new Map([[key, groundSources(left, top)]]);
  wallTextures(redraw);
  groundTexture(redraw);
  soilTextures(redraw);
  return { key, sand, pair, ground };
}

export function streets(
  scene: T.Scene, height: Height, redraw: () => void, distant = false,
  arrival?: ReturnType<typeof prepareArrival>,
) {
  const loaded = new Map<string, ReturnType<typeof block>>();
  const terrain: LandLevel = (x,z) => {
    const u = 3504 + Math.floor(x / 8832), v = 1736 + Math.floor(z / 8832);
    return loaded.get(u + "-" + v)?.level?.(x,z);
  };
  const cells = index.map((key) => {
    const [a, b] = key.split("-").map(Number);
    return { key, left: (a - 3504) * 128, top: (b - 1736) * 128 };
  });
  let timer = 0,
    task = 0;
  // Use small geographic batches so crossing a street doesn't rebuild a whole city.
  const waitingBlocks = new Set<string>();
  type Cell = { rows: number[][]; lots: number[][] };
  const detail = new Map<string, Map<string, Cell>>();
  const batches = new Map<string, ReturnType<typeof city>>();
  const extra = supplement(redraw);
  const added = new Map<string, ReturnType<typeof city>>();
  // The low-resolution map layer is hidden at street level. Count only the
  // detailed neighborhood meshes Three actually submits for the current eye.
  let roofsSubmitted=0, openPlateauSubmitted=0;
  let gallerySubmitted = 0, entriesSubmitted = 0;
  let works=0, films=0, vessels=0, striped=0, assumedWorks=0;
  let photoSubmitted=0, recordedSubmitted=0, estimatedSubmitted=0;
  let triangles = 0, schoolSubmitted = 0, plateauSubmitted = 0, regionalSubmitted = 0;
  function submitted(this: T.Mesh, _renderer: T.WebGLRenderer, _scene: T.Scene,
    _camera: T.Camera, geometry: T.BufferGeometry) {
    schoolSubmitted += this.userData.schoolCount ?? 0;
    plateauSubmitted += this.userData.plateauCount ?? 0;
    roofsSubmitted += this.userData.openRoofs ?? 0;
    openPlateauSubmitted += this.userData.openPlateau ?? 0;
    regionalSubmitted += this.userData.regionalCount ?? 0;
    gallerySubmitted += this.userData.galleryStoreys ?? 0;
    entriesSubmitted += this.userData.lobbies ?? 0;
    works+=this.userData.structures??0;
    films+=this.userData.greenhouses??0;
    vessels+=this.userData.tanks??0;
    striped+=this.userData.bayPhotos??0;
    assumedWorks+=this.userData.inferredStructures??0;
    photoSubmitted += this.userData.roofPhoto ?? 0;
    recordedSubmitted += this.userData.roofMapped ?? 0;
    estimatedSubmitted += this.userData.roofEstimated ?? 0;
    triangles += Math.min(geometry.drawRange.count,geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
  }
  let revision = 0;
  function clearExtra() {
    for (const m of added.values()) {
      m.removeFromParent();
      m.geometry.dispose();
      m.material.dispose();
    }
    added.clear();
  }
  let lastCell = "";
  let lastBlock: unknown;
  let blockRevision = 0;
  function neighborhood(cam: T.Camera, active: boolean) {
    const x = Math.floor(cam.position.x / 4),
      z = Math.floor(cam.position.z / 4);
    const more = active && !!cam.userData.infill;
    extra.update(x, z, more);
    const center = active
      ? x + ":" + z + ":" + (more ? extra.version : "off")
      : "off";
    const blocked = cam.userData.blocked;
    const nextRevision = blocked?.update?.() ?? 0;
    if (blocked !== lastBlock) {
      lastBlock = blocked;
      for (const m of batches.values()) {
        m.removeFromParent();
        m.geometry.dispose();
        m.material.dispose();
      }
      batches.clear();
      lastCell = "";
    } else if (blockRevision !== nextRevision) {
      // A lane survey may have arrived after the block itself. Keep the
      // shared mesh until its particular exclusion list actually changes.
      for (const [id, mesh] of batches) {
        const { x, z } = mesh.position;
        const included = mesh.userData.footprints;
        let index = 0;
        for (const row of mesh.userData.parcels) {
          if (blocked(row, x, z)) continue;
          if (row !== included[index++]) {
            index = -1;
            break;
          }
        }
        if (index === included.length) continue;
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
        batches.delete(id);
        lastCell = "";
      }
      if (more) lastCell = "";
    }
    blockRevision = nextRevision;
    if (center === lastCell) return;
    lastCell = center;
    revision++;
    clearExtra();
    let outstanding = false;
    const keep = new Set<string>();
    if (active) {
      wallTextures(redraw);
      for (let i = x - 1; i <= x + 1; i++)
        for (let j = z - 1; j <= z + 1; j++) {
          const id = i + ":" + j;
          keep.add(id);
          if (batches.has(id)) continue;
          const u = Math.floor(i / 32),
            v = Math.floor(j / 32),
            key = u + 3504 + "-" + (v + 1736);
          if (!index.includes(key)) continue;
          if (!detail.has(key)) {
            const cells = new Map<string, Cell>();
            detail.set(key, cells);
            waitingBlocks.add(key);
            const idAt = (x:number,z:number) =>
              (u * 32 + Math.floor(x / 512)) + ":" +
              (v * 32 + Math.floor(z / 512));
            function cell(id:string) {
              if (!cells.has(id)) cells.set(id, { rows: [], lots: [] });
              return cells.get(id)!;
            }
            function later(rows:number[][], finishOnly=false) {
              if (detail.get(key) !== cells) return;
              const touched = new Set<string>();
              for (const b of rows) {
                const id = idAt(b[1], b[2]);
                if(!finishOnly) cell(id).rows.push(b);
                touched.add(id);
              }
              for (const id of touched) {
                const m=batches.get(id);
                if(!m)continue;
                m.removeFromParent();
                m.geometry.dispose();
                m.material.dispose();
                batches.delete(id);
              }
              lastCell = "";
              redraw();
            }
            const pair = arrival?.key === key ? arrival.pair : undefined;
            if (pair) arrival = undefined;
            preparing(
              district(key,later,pair)
                .catch(() => ({ rows: source.get(key)?.build || [], lots: [] }))
                .then(({ rows, lots }) => {
                  for (const b of rows) cell(idAt(b[1], b[2])).rows.push(b);
                  for (const ring of lots) {
                    const coords = ring.map(
                      (n, i) => (((i % 2 ? v : u) * 16384 + n) * 69) / 128,
                    );
                    cell(idAt(ring[0], ring[1])).lots.push(coords);
                  }
                  waitingBlocks.delete(key);
                  lastCell = "";
                }),
            ).then(redraw);
            if (detail.size > 8) detail.delete(detail.keys().next().value!);
          }
          const local = detail.get(key)?.get(id);
          if (!local) {
            if (waitingBlocks.has(key)) outstanding = true;
            continue;
          }
          const mesh = city(
            local.rows.filter((b) => !blocked?.(b, u * 128, v * 128)),
            u * 128,
            v * 128,
            height,
            true,
          );
          mesh.receiveShadow = mesh.castShadow = true;
          mesh.position.set(u * 128, 0, v * 128);
          mesh.onAfterRender = submitted;
          mesh.userData.lots = local.lots;
          mesh.userData.parcels = local.rows;
          batches.set(id, mesh);
          scene.add(mesh);
        }
    }
    for (const [id, m] of batches)
      if (!keep.has(id)) {
        m.removeFromParent();
        m.geometry.dispose();
        m.material.dispose();
        batches.delete(id);
      }
    if (more && !outstanding) {
      const existing = Array.from(batches.values()).flatMap((m) =>
        bounds(m.userData.footprints, m.position.x, m.position.z),
      );
      for (const id of keep) {
        const [i, j] = id.split(":").map(Number),
          u = Math.floor(i / 4),
          v = Math.floor(j / 4);
        const rows = extra
          .rows(u, v, id)
          .filter(
            (b) =>
              !blocked?.(b, u * 16, v * 16) &&
              !overlaps(bounds([b], u * 16, v * 16)[0], existing),
          );
        if (!rows.length) continue;
        const mesh = city(rows, u * 16, v * 16, height, true);
        mesh.receiveShadow = mesh.castShadow = true;
        mesh.position.set(u * 16, 0, v * 16);
        mesh.onAfterRender = submitted;
        added.set(id, mesh);
        scene.add(mesh);
      }
    }
  }
  const loadingGround = arrival?.ground ??
    new Map<string, ReturnType<typeof groundSources>>();
  let lastTour = "";
  let beaches = arrival?.sand;
  const draw = (
    cam: T.Camera,
    px: number,
    flat: boolean,
    moving: boolean,
    canvas: HTMLCanvasElement,
    tour = false,
    imagery = false,
  ) => {
    triangles = 0;
    schoolSubmitted = 0;
    plateauSubmitted = 0;
    roofsSubmitted = openPlateauSubmitted = 0;
    regionalSubmitted = 0;
    gallerySubmitted = entriesSubmitted = 0;
    works=films=vessels=striped=assumedWorks=0;
    photoSubmitted = recordedSubmitted = estimatedSubmitted = 0;
    canvas.dataset.streetPhoto = String(
      updateStreetPhoto(cam.position.x, cam.position.z, tour, redraw),
    );
    if (tour) {
      canvas.dataset.worldCover = String(coverAt(cam.position.x, cam.position.z));
      canvas.dataset.groundColour = colourAt(cam.position.x, cam.position.z);
    }
    // First prepare the grid visible to this camera. Prop placement reads
    // those exact triangles once per neighbourhood rebuild, never per frame.
    if (tour) for (const b of loaded.values())
      if (b.size === tourSize && b.refine(cam)) revision++;
    neighborhood(cam, tour);
    if (tour) {
      const count = Array.from(added.values()).reduce(
        (sum, m) => sum + m.userData.footprints.length,
        0,
      );
      canvas.dataset.infill = String(count);
      let bundled = 0;
      for (const m of batches.values()) bundled += m.userData.gsiCount;
      canvas.dataset.gsiLocal = String(bundled);
      if (cam.userData.infill)
        document.getElementById("extraBuildings")!.textContent =
          "建物補完 ・ " + (extra.status === "入" ? "入" : extra.status);
      cam.userData.roadside?.(revision, batches.values(), added.values(), terrain);
    }
    for (const b of loaded.values()) {
      b.surface.material.depthWrite = !tour && !imagery;
      if (b.buildings) b.buildings.visible = !flat && !tour;
    }
    const frustum = new T.Frustum().setFromProjectionMatrix(
      new T.Matrix4().multiplyMatrices(
        cam.projectionMatrix,
        cam.matrixWorldInverse,
      ),
    );
    const near = cells.filter(
      ({ left, top }) =>
        px < 0.79 &&
        frustum.intersectsBox(
          new T.Box3(
            new T.Vector3(left, 0, top),
            new T.Vector3(left + 128, 12, top + 128),
          ),
        ),
    );
    const visible = tour ? near.map((t) => t.key).join(",") : "";
    if (visible && visible === lastTour) return;
    lastTour = visible;
    clearTimeout(timer);
    const ticket = ++task;
    const needed = new Set(near.map((t) => t.key));
    for (const [key, job] of loadingGround)
      if (!needed.has(key) || failed.has(key)) {
        job.cancel();
        loadingGround.delete(key);
      }
    for (const [k, b] of loaded)
      if (!needed.has(k)) {
        b.dispose();
        loaded.delete(k);
      }
    const zoom =
      px < 0.119
        ? 2048
        : px < 0.21
          ? 1536
          : px < 0.36
            ? 1024
            : px < 0.55
              ? 768
              : 512;
    const cap =
      near.length > 24
        ? 512
        : near.length > 14
          ? 768
          : near.length > 8
            ? 1024
            : near.length > 4
              ? 1536
              : 2048;
    // Spend the texture budget on the closest tiles only at street scale.
    const size = tour
      ? tourSize
      : px < 0.034 && near.length <= 2
        ? 3072
        : Math.min(zoom, cap);
    const mid = cam.getWorldDirection(new T.Vector3());
    // At eye level a nearly horizontal ray can hit the ocean kilometres
    // behind the driver. Load the ground under the camera first.
    if (tour) mid.copy(cam.position);
    else mid.multiplyScalar(-cam.position.y / mid.y).add(cam.position);
    near.sort(
      (a, b) =>
        Math.hypot(a.left + 64 - mid.x, a.top + 64 - mid.z) -
        Math.hypot(b.left + 64 - mid.x, b.top + 64 - mid.z),
    );
    const updates = near.filter(
      (t) => loaded.get(t.key)?.size !== size && !failed.has(t.key),
    );
    canvas.dataset.mapErrors = String(failed.size);
    canvas.dataset.tiles = String(loaded.size);
    canvas.dataset.mapReady = String(!moving && !updates.length);
    canvas.dataset.buildings = String(
      !flat && Array.from(loaded.values()).some((b) => b.buildings),
    );
    if (!updates.length || moving) return;
    if (tour) {
      // Fetch in parallel with the shore layer. mapFeatures deduplicates
      // these with the route inset and the worker below.
      for (const tile of updates.slice(0,5)) void mapFeatures(tile.key);
      // While turning, a new view can keep the previous edge tiles.
      // Hold at most two speculative district images (4 MiB decoded each).
      for (const { key, left, top } of updates.slice(0,2)) {
        if (loadingGround.size < 2 && !loadingGround.has(key))
          loadingGround.set(key, groundSources(left,top));
      }
    }
    timer = window.setTimeout(
      async () => {
        const shores = tour ? await (beaches ??= sandLayer()) : undefined;
        if (ticket !== task) return;
        for (let start = 0; start < updates.length;) {
          // A stalled peripheral tile should not block the very first one.
          const batch = updates.slice(start, start + (tour && !start ? 1 : 5));
          start+=batch.length;
          await Promise.all(batch.map(({ key }) => mapFeatures(key)));
          if (task !== ticket) return;
          for (const { key, left, top } of batch) {
            const features = source.get(key);
            const early = loadingGround.get(key);
            loadingGround.delete(key);
            if (!features) {
              early?.cancel();
              continue;
            }
            loaded.get(key)?.dispose();
            const sand = shores?.[key];
            const view = sand
              ? {
                  build: features.build,
                  data: {
                    ...features.data,
                    sand: [...(features.data.sand || []), ...sand],
                  },
                }
              : features;
            const b = block(view, left, top, size, height, redraw, distant, early);
            if (b.buildings) b.buildings.visible = !flat && !tour;
            loaded.set(key, b);
            scene.add(b.surface);
            if (tour) canvas.dataset.tiles = String(loaded.size);
            // Yield between heavy tiles, but publish the last tile and
            // release lastTour atomically, before other redraws can run.
            if (!tour || start < updates.length || key !== batch[batch.length - 1].key) {
              await new Promise((resolve) => window.setTimeout(resolve, 0));
              if (task !== ticket) return;
            }
          }
        }
        lastTour = "";
        redraw();
      },
      tour ? 0 : 65,
    );
  };
  return Object.assign(draw, {
    // Existing footprint cache only. Do not request extra neighbourhoods.
    skyline: {
      get revision(){return revision;},
      rows(i:number,j:number){
        const x=Math.floor(i/32)+3504,z=Math.floor(j/32)+1736;
        return detail.get(x+"-"+z)?.get(i+":"+j)?.rows;
      }
    },
    report(canvas: HTMLCanvasElement) {
      // Count submitted footprints intersecting the camera frustum.
      // Buildings can occlude each other; this is not a pixel count.
      const buildings = String(schoolSubmitted);
      if (canvas.dataset.schoolBuildings !== buildings) canvas.dataset.schoolBuildings = buildings;
      const plateau = String(plateauSubmitted);
      const shelters=roofsSubmitted+"/"+openPlateauSubmitted;
      if(canvas.dataset.openRoofs!==shelters) canvas.dataset.openRoofs=shelters;
      if (canvas.dataset.plateauBuildings !== plateau) canvas.dataset.plateauBuildings = plateau;
      if (canvas.dataset.entryCourts !== String(entriesSubmitted)) canvas.dataset.entryCourts = String(entriesSubmitted);
      if (canvas.dataset.galleryStoreys !== String(gallerySubmitted)) canvas.dataset.galleryStoreys = String(gallerySubmitted);
      canvas.dataset.sheetLayers=String(sheets.surfaceReady.value*16);
      const observedUses=[works,films,vessels,striped,assumedWorks].join("/");
      if(canvas.dataset.structures!==observedUses) canvas.dataset.structures=observedUses;
      if(canvas.dataset.roofPhoto!==String(photoSubmitted)) canvas.dataset.roofPhoto=String(photoSubmitted);
      if(canvas.dataset.roofMapped!==String(recordedSubmitted)) canvas.dataset.roofMapped=String(recordedSubmitted);
      if(canvas.dataset.roofEstimated!==String(estimatedSubmitted)) canvas.dataset.roofEstimated=String(estimatedSubmitted);
      const regional = String(regionalSubmitted);
      if (canvas.dataset.regionalBuildings !== regional) canvas.dataset.regionalBuildings = regional;
      const count = String(triangles);
      if (canvas.dataset.streetTriangles !== count) canvas.dataset.streetTriangles = count;
    },
  });
}
