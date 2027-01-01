import {
  bankCoordinates,
  wallCoordinates,
  cutCoordinates,
  fillFinish,
} from "./fill-finish.ts";
import { drawLeads } from "./bridge-lead.ts";
import { girderFinish } from "./girder-finish.ts";
import { branchWalks, type MarginInput } from "./branch-walks.ts";
import { shoreFinish, shoreGrain, shoreMask } from "./shore-finish.ts";
import { shoreFill, type ShoreBanks } from "./shore-fill.ts";
import { retainLots } from "./retaining.ts";
import { guardFaces } from "./guards.ts";
import { bridges } from "./bridges.ts";
import { throughArches } from "./through-arch.ts";
import { reservoir } from "./reservoir.ts";
import { bankShoulder } from "./bank-shoulder.ts";
import { recut } from "../verge.ts";
import { extradosed } from "./extradosed.ts";
import { channelSoffits } from "./viaduct.ts";
import { pavements } from "./pavement.ts";
import { structures } from "./parapets.ts";
import type { BankContext } from "./bank-gaps.ts";
import { pickets } from "./pickets.ts";
import { simplifyRails } from "./chords.ts";
import * as T from "three";
import type { Levels } from "./overpasses.ts";
import { medianBed, pathBeds } from "./infill.ts";
import { shoreDistance } from "./foreshore.ts";
import { accessGround } from "./access-ground.ts";
import { cutShoulders } from "./cut-shoulders.ts";
import { underfill } from "./underfill.ts";
import type { Segment } from "./network.ts";
import type { Station } from "./openings.ts";
import { groundContact } from "../daylight";
import { pavingTiles, walkFinish, pavingStones } from "./walk-finish.ts";
import { wet } from "../light";
import { soilSamples, soilTextures } from "../materials";
import { plotUniforms, plotUV } from "../plot-layer";

const toe = [1, 0.49, 0.08, 0, 0, 0.08, 0.49, 1];
type Section = [number, number, number][];
export type SectionPoint = Pick<Station, "x" | "z" | "nx" | "nz">;
// Keep vertex coordinates in local metres. At the ends of the archipelago
// a world-space float can lose several cm, enough to swallow a bevel.
export class Details {
  ox: number;
  oz: number;
  position: number[] = [];
  tint: number[] = [];
  // Start vertex and station of each concrete kerb section.
  kerbs: number[] = [];
  // Five profile vertices on a walk. First, chainage, width, material band.
  walks: number[] = [];
  banks: number[] = [];
  shores: number[] = [];
  soil: number[] = [];
  aprons: number[] = [];
  approachSlopes?: [number, number][];
  // Endpoint bedding, vertex followed by metres along and across.
  walkEnds: number[] = [];
  // Local metres from an independently matched walk to a marked
  // crossing. Used once to finish the shoulder on either side.
  walkLandings: {
    x: number;
    z: number;
    dx: number;
    dz: number;
    run: number;
    from: number;
    to: number;
  }[] = [];
  // First vertex, bridge chainage and section size of a box girder.
  girders: number[] = [];
  retaining: number[] = [];
  fillWalls: number[] = [];
  cutWalls?: [number, number][];
  folded = -1;
  faces: number[] = [];
  // Part of the ordinary index buffer, also drawn by the shadow camera.
  deckFaces: number[] = [];
  colors = new Map<number, T.Color>();
  constructor(x: number, z: number) {
    this.ox = Math.floor(x);
    this.oz = Math.floor(z);
  }
  vertex(x: number, y: number, z: number, hex: number) {
    this.position.push(x, y, z);
    let color = this.colors.get(hex);
    if (!color) this.colors.set(hex, (color = new T.Color(hex)));
    this.tint.push(color.r, color.g, color.b);
  }
  row(s: SectionPoint, h: number, profile: Section, along = 0) {
    const i = this.position.length / 3,
      x = (s.x - this.ox) * 69 - s.nz * along,
      z = (s.z - this.oz) * 69 + s.nx * along;
    for (const [d, y, hex] of profile) {
      this.vertex(x + s.nx * d, h + y, z + s.nz * d, hex);
    }
    return i;
  }
  strip(a: number, b: number, n: number, deck = -1) {
    for (let j = 0; j < n - 1; j++) {
      const faces = j === deck ? this.deckFaces : this.faces;
      faces.push(a + j, b + j, a + j + 1, a + j + 1, b + j, b + j + 1);
    }
  }
  cap(a: number, n: number) {
    for (let l = a, r = a + n - 1; r - l >= 2; l++, r--) {
      this.faces.push(l, l + 1, r);
      if (r - l > 2) this.faces.push(l + 1, r - 1, r);
    }
  }
  // A short prism aligned to the local route tangent. Vertical faces
  // remain plumb on a hill. The top and base may use different tints.
  post(
    s: SectionPoint,
    y: number,
    r: number,
    along: number,
    w: number,
    d: number,
    h: number,
    base: number,
    top = base,
  ) {
    const shape: Section = [
      [r - w / 2, 0, base],
      [r - w / 2, h, top],
      [r + w / 2, h, top],
      [r + w / 2, 0, base],
    ];
    const a = this.row(s, y, shape, along - d / 2),
      b = this.row(s, y, shape, along + d / 2);
    this.strip(a, b, 4);
    this.cap(a, 4);
    this.cap(b, 4);
    this.faces.push(a, b, a + 3, a + 3, b, b + 3);
  }
  bake() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.position, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.tint, 3));
    const uv = new Float32Array((this.position.length / 3) * 2);
    for (let i = 0; i < this.kerbs.length; i += 2) {
      const k = 2 * this.kerbs[i],
        m = this.kerbs[i + 1];
      let v = 1;
      for (let j = 0; j < 6; j++) {
        uv[k + 2 * j] = m;
        if (j > 0) {
          const p = 1.5 * k + 3 * j,
            a = this.position;
          v += Math.hypot(
            a[p] - a[p - 3],
            a[p + 1] - a[p - 2],
            a[p + 2] - a[p - 1],
          );
        }
        uv[k + 2 * j + 1] = v;
      }
    }
    for (let i = 0; i < this.walks.length; i += 4) {
      const first = this.walks[i],
        m = this.walks[i + 1],
        width = this.walks[i + 2];
      for (let j = 0; j < 5; j++) {
        uv[2 * (first + j)] = m;
        uv[2 * (first + j) + 1] =
          this.walks[i + 3] + (j < 2 ? 0 : j === 2 ? 0.045 : width);
      }
    }
    for (const k of this.soil)
      for (const index of [k, k + 1]) {
        uv[2 * index] = 0.35;
        uv[2 * index + 1] = 0.5;
      }
    for (let j = 0; j < this.aprons.length; j += 2) {
      const k = this.aprons[j] * 2;
      uv[k] = this.aprons[j + 1];
      uv[k + 1] = 0.5;
    }
    for (const [first, end] of this.approachSlopes ?? [])
      bankCoordinates(this.position, first, end, uv);
    for (let i = 0; i < this.walkEnds.length; i += 3) {
      const k = this.walkEnds[i] * 2;
      uv[k] = this.walkEnds[i + 1];
      uv[k + 1] = 8 + this.walkEnds[i + 2];
    }
    for (const k of this.banks)
      for (let i = 0; i < 8; i++) {
        uv[2 * (k + i)] = toe[i];
        uv[2 * (k + i) + 1] = 0.5;
      }
    // The outer face follows the road station. Move the inner
    // face across the fill so the end caps also have a usable U.
    // Preserve the toe in a free UV band for the sloping faces.
    for (let i = 0; i < this.shores.length; i += 3)
      for (let j = 0; j < 8; j++) {
        const k = 2 * (this.shores[i] + j);
        uv[k + 1] = 0.8 + 0.1 * toe[j];
        uv[k] = this.shores[i + 1] + (j < 4 ? 0 : this.shores[i + 2]);
      }
    for (let i = 0; i < this.retaining.length; i += 3) {
      const [first, u, depth] = [
        this.retaining[i],
        this.retaining[i + 1],
        this.retaining[i + 2],
      ];
      for (let k = 0; k < 6; k++) {
        uv[2 * (first + k)] = u;
        uv[2 * (first + k) + 1] =
          -2 - (k === 0 || k === 5 ? depth : k === 1 || k === 4 ? 0.12 : 0);
      }
    }
    // Both box profiles have the top of the web at vertex 2.
    // Encode metres below it in (-0.5, 0), clear of zinc and soil.
    for (let i = 0; i < this.girders.length; i += 3) {
      const k = this.girders[i],
        n = this.girders[i + 2];
      const top = this.position[3 * (k + 2) + 1];
      for (let j = k; j < k + n; j++) {
        uv[2 * j] = this.girders[i + 1];
        uv[2 * j + 1] = (this.position[3 * j + 1] - top - 1) / 16;
      }
    }
    for (const span of this.cutWalls ?? [])
      cutCoordinates(this.position, span, this.ox, this.oz, uv);
    for (const k of this.fillWalls)
      wallCoordinates(this.position, k, this.ox, this.oz, uv);
    if (this.folded >= 0)
      for (let i = this.folded; i < uv.length / 2; i++) uv[2 * i + 1] = -1;
    g.setAttribute("uv", new T.BufferAttribute(uv, 2));
    g.setIndex(
      this.deckFaces.length ? this.faces.concat(this.deckFaces) : this.faces,
    );
    return g;
  }
}

function islands(b: Details, samples: Station[], y: (s: Station) => number) {
  let i = 0;
  while (i < samples.length) {
    const first = i,
      initial = samples[i++].median;
    if (!initial) continue;
    while (samples[i]?.median?.side === initial.side) i++;
    if (i - first < 2) continue;
    let previous = -1;
    for (const j of simplifyRails(samples, first, i - 1, (s) => [
      s.median!.inner * initial.side,
      s.median!.outer * initial.side,
      y(s),
    ])) {
      const s = samples[j],
        v = s.median!;
      const start = j === first,
        end = j === i - 1;
      // Narrow, chamfered ends. The low base returns into the pavement,
      // including on a slope where the service-road DEM differs.
      const { inner, outer, side } = v;
      const corner = start || end ? Math.min(0.32, (outer - inner) * 0.15) : 0;
      const l = inner + corner,
        r = outer - corner;
      const k = b.row(s, y(s), [
        [l * side, -0.28, 0x444744],
        [l * side, 0.127, 0x96948b],
        [(l + 0.035) * side, 0.165, 0xd1cabd],
        [(l + 0.17) * side, 0.165, 0xb2aea3],
        [(l + 0.2) * side, 0.115, 0x686760],
        [(r - 0.2) * side, 0.115, 0x77766c],
        [(r - 0.17) * side, 0.165, 0xb2aea3],
        [(r - 0.035) * side, 0.165, 0xd1cabd],
        [r * side, 0.127, 0x96948b],
        [r * side, -0.28, 0x444744],
      ]);
      if (!start) b.strip(previous, k, 10);
      if (start || end) b.cap(k, 10);
      previous = k;
    }
  }
}

export function roadDetails(
  scene: T.Scene,
  height: (x: number, z: number) => number,
  redraw: () => void,
) {
  const slats = pickets(scene);
  const lake = reservoir((deck) => {
    recut(deck);
    redraw();
  });
  const walks = pavements(scene, height);
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.87,
    side: T.DoubleSide,
  });
  material.onBeforeCompile = (s) => {
    Object.assign(
      s.uniforms,
      soilTextures(redraw),
      pavingTiles(redraw),
      plotUniforms,
      { wet },
    );
    s.vertexShader =
      "varying vec2 kerbUV,bedUV,bedPlot; uniform vec2 plotOrigin;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
          kerbUV=uv;
          bedPlot=${plotUV};
          // 69/5.52 = 12.5. Do not lose the small coordinates when the
          // origin changes as a new section of the street is streamed.
          bedUV=position.xz/5.52+mod(modelMatrix[3].xz*12.5,4.);`,
      );
    s.fragmentShader =
      soilSamples +
      pavingStones +
      `
      varying vec2 kerbUV,bedUV,bedPlot;
      uniform sampler2D localPlots,stone,slabs,pores;
      float granular(vec2 p){
        vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));
        v+=dot(v,v.yxz+33.33);
        return fract((v.x+v.y)*v.z);
      }
      ${shoreGrain}
      ` +
      s.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
       // Fine aggregate and 60 cm joints only along the raised face.
       vec2 px=fwidth(kerbUV);
       ${walkFinish} else if(kerbUV.y>7.5){
          // Washed aggregate and transverse saw cuts on the continuation
          // of a footway. No image-space pattern, even on a steep span.
          vec2 deckUV=kerbUV-vec2(0.,8.);
          float edge=deckUV.y;
          float seam=abs(fract(deckUV.x/1.8+.5)-.5)*1.8;
          float w=max(.001,px.x);
          float grout=min(1.,.013/w)*clamp(.5+(.0065-seam)/w,0.,1.);
          float panel=granular(vec2(floor(deckUV.x/1.8),11.))-.5;
          float fleck=granular(floor(deckUV*104.))-.5;
          float scale=max(px.x,px.y);
          float grain=fleck*(1.-smoothstep(.005,.021,scale));
          float mark=granular(floor(deckUV*14.))-.5;
          float foot=mark*(1.-smoothstep(.027,.13,scale));
          float lip=smoothstep(.02,.068,edge)*(1.-smoothstep(.068,.235,edge));
          diffuseColor.rgb*=vec3(.96,.974,.953)*(.85+.14*panel+.36*grain+.106*foot)
            *(1.-.27*lip)*(1.-.58*grout);
          roughnessFactor=.87+.14*grain-.08*lip;
       }else if(kerbUV.y>.96){
          float m=kerbUV.x;
          float seam=abs(fract(m/.60+.5)-.5)*.60;
          float w=max(.001,px.x);
          float grout=min(1.,.011/w)*clamp(.5+(.006-seam)/w,0.,1.);
          float panel=granular(vec2(floor(m/.60),.75))-.5;
          float grain=granular(floor(kerbUV*117.))-.5;
          float grit=(1.-smoothstep(.004,.019,max(px.x,px.y)))*grain;
          diffuseColor.rgb*=(.93+.18*panel+.24*grit)*(1.-.48*grout);
          roughnessFactor=clamp(.85+.12*grit,.74,.96);
       }
       vec2 facets=vec2(0.);
       ${shoreMask}
       if((kerbUV.y>.02 && kerbUV.y<.75)||(coastal && wall<1.)){
          vec2 tile=vec2(1.);
          bool approach=kerbUV.y<.46;
          vec2 plot=approach?vec2(kerbUV.x,(kerbUV.y-.1)*64.)/5.52:bedUV;
          vec3 rock=soilSample(soilColour,plot,tile);
          vec3 small=soilSample(soilNormal,plot,tile);
          vec3 fines=soilSample(soilColour,plot.yx*3.,tile);
          vec3 plants=soilSample(soilColour,plot,vec2(1.,0.));
          vec3 grass=soilSample(soilNormal,plot,vec2(1.,0.));
          vec4 lot=texture2D(localPlots,bedPlot);
          vec2 d=abs(bedPlot-.5);
          float visible=1.-smoothstep(.39,.49,max(d.x,d.y));
          float sealed=smoothstep(1.04,1.91,lot.g+lot.b);
          float wild=clamp(lot.r+lot.g+lot.b,0.,1.)*(1.-sealed)*visible;
          float toe=clamp(coastal?(kerbUV.y-.8)*10.:approach?.12+(.8*smoothstep(0.,.12,kerbUV.y-.1)):kerbUV.x,0.,1.);
          float patchy=smoothstep(.15,.71,toe+.8*(plants.g-fines.g));
          float growth=patchy*(.13+.84*wild)*(1.-sealed*visible);
          vec3 granularBed=rock*(.64+min(fines.g*2.,.71))*vec3(.90,.98,1.08);
          diffuseColor.rgb=mix(diffuseColor.rgb*.72,granularBed,.83)
              *mix(vec3(.38),vec3(.92,.94,.88),smoothstep(.04,.33,toe));
          diffuseColor.rgb=mix(diffuseColor.rgb,plants*vec3(.70,.94,.67),growth);
          vec3 bump=mix(small,grass,growth);
          roughnessFactor=clamp(bump.b,.74,1.);
          facets=(bump.rg*2.-1.)*.50*(1.-smoothstep(.29,1.85,length(vViewPosition)));
       }
       ${shoreFinish}
       if(kerbUV.y< -1.5){
         bool tall=kerbUV.y< -500.;
         float depth=-kerbUV.y-(tall?512.:2.);
         vec2 m=vec2(kerbUV.x,tall?69.*(cameraPosition.y-dot(vViewPosition,viewMatrix[1].xyz)):depth);
         vec2 block=vec2(2.24,.92)*(tall?2.:1.);
         vec2 span=tall?fwidth(m):px;
         vec2 seam=abs(fract(m/block+.5)-.5)*block;
         vec2 line=min(vec2(1.),.023/max(span,vec2(.001)))*clamp(.5+(.011-seam)/max(span,vec2(.001)),0.,1.);
         float panelVariation=granular(floor(m/block)+vec2(17.,3.))-.5;
         float salt=(granular(floor(m*72.))-.5)*(1.-smoothstep(.008,.028,max(px.x,px.y)));
         if(tall){
            float pixel=max(span.x,span.y);
            float sand=(saltNoise(m*46.)-.5)*(1.-smoothstep(.009,.022,pixel));
            float dust=(saltNoise(m*159.)-.5)*(1.-smoothstep(.002,.008,pixel));
            salt=.65*sand+.83*dust;
         }
         float rain=tall?saltNoise(vec2(m.x*3.,.5)):granular(floor(vec2(m.x*3.,.5)));
         float damp=1.-.16*smoothstep(.08,1.34,depth)*rain;
         diffuseColor.rgb*=damp*(.96+.14*panelVariation+.25*salt)*(1.-.45*max(line.x,line.y));
         ${fillFinish}
       }else if(kerbUV.y<-.5)roughnessFactor=.57;
       if(!pathBed) {
          diffuseColor.rgb*=1.-.21*wet;
          roughnessFactor-=.26*wet;
       }`,
      );
    s.fragmentShader = s.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      `#include <normal_fragment_begin>
        ${girderFinish}
        normal=normalize(normal+pathBump+viewMatrix[0].xyz*facets.x-viewMatrix[2].xyz*facets.y);`,
    );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <aomap_fragment>",
        "#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=pathAO;",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "#include <metalnessmap_fragment>\nif(kerbUV.y<-.5&&kerbUV.y> -1.5)metalnessFactor=.24;",
      );
    groundContact(s);
  };
  const mesh = new T.Mesh(new T.BufferGeometry(), material);
  mesh.scale.setScalar(1 / 69);
  mesh.name = "road-details";
  mesh.visible = false;
  mesh.receiveShadow = true;
  // Cast only the upper face of each surveyed box girder. The road
  // ribbon includes invisible margins and is much wider than the deck.
  // Keep the complete original surfaces for the eye and other consumers.
  let first = 0,
    deckSize = 0,
    start = 0,
    count = Infinity;
  mesh.onBeforeShadow = () => {
    if (!mesh.castShadow) return;
    ({ start, count } = mesh.geometry.drawRange);
    mesh.geometry.setDrawRange(first, deckSize);
  };
  mesh.onAfterShadow = () => {
    if (mesh.castShadow) mesh.geometry.setDrawRange(start, count);
  };
  // Overhead steel and the smaller channel structures use a separate batch.
  const raised = new T.Mesh(new T.BufferGeometry(), material);
  raised.name = "road-steel";
  raised.scale.copy(mesh.scale);
  raised.castShadow = raised.receiveShadow = true;
  raised.visible = false;
  scene.add(mesh, raised);
  return {
    update(
      samples: Station[],
      geo: T.BufferGeometry,
      x: number,
      z: number,
      length: number,
      station: number,
      at: (t: number) => T.Vector3,
      levels?: Levels,
      lots: number[][] = [],
      cuts: number[][] = [],
      near: Iterable<Segment> = [],
      branches?: T.BufferGeometry,
      banks: ShoreBanks = [],
      margins?: MarginInput,
      land?: BankContext,
    ) {
      const batch = new Details(x, z);
      const y = (s: Station) => 69 * geo.attributes.position.getY(2 * s.index);
      islands(batch, samples, y);
      walks.update(batch, geo, samples, station);
      const walls: number[] = [];
      geo.userData.slabPieces = structures(
        batch,
        slats,
        samples,
        y,
        geo.userData.graded ? geo.userData.initialDeck : undefined,
        length,
        station,
        walls,
        height,
        land,
      );
      const steel = new Details(x, z);
      levels?.structure(steel);
      geo.userData.channelSpans = channelSoffits(steel, branches);
      geo.userData.piers = bridges(
        batch,
        steel,
        slats,
        samples,
        station,
        near,
        geo,
        walls,
        height,
      );
      lake.update(geo, extradosed(steel, batch, slats, samples, geo));
      throughArches(steel, slats, branches, samples);
      raised.geometry.dispose();
      raised.geometry = steel.bake();
      raised.position.set(steel.ox, 0, steel.oz);
      raised.visible = steel.faces.length > 0;
      geo.userData.shoreBanks = shoreFill(batch, banks);
      geo.userData.medianBed = medianBed(batch, near);
      const shore = shoreDistance(geo.userData.deck);
      geo.userData.pathBeds = pathBeds(batch, near, height, shore, branches);
      geo.userData.cutShoulders = cutShoulders(
        batch,
        samples,
        y,
        height,
        cuts[4],
        land,
        station,
      );
      if (branches?.userData.leads) drawLeads(batch, branches.userData.leads);
      geo.userData.underfill = underfill(batch, branches, height, cuts, shore);
      if (branches?.userData.bankArms)
        bankShoulder(batch, geo, branches, samples, height);
      geo.userData.accessGround = accessGround(batch, branches, height, shore);
      geo.userData.branchWalks =
        branches && margins
          ? branchWalks(batch, branches, samples, margins, lots, height, shore)
          : undefined;
      const begin = batch.position.length / 3;
      geo.userData.retaining = retainLots(
        batch,
        samples,
        station,
        y,
        geo.userData.under,
        lots,
        cuts,
        height,
      );
      // Last range in this mesh. Attribute signs distinguish folded
      // zinc sheet from the shared concrete and kerb material.
      batch.folded = batch.position.length / 3;
      geo.userData.guards = guardFaces(
        batch,
        geo,
        samples,
        station,
        height,
        walls,
        at,
        length,
      );
      mesh.userData.walkWalls = walls;
      slats.finish(batch.ox, batch.oz);
      mesh.geometry.dispose();
      mesh.geometry = batch.bake();
      first = batch.faces.length;
      deckSize = batch.deckFaces.length;
      mesh.castShadow = deckSize > 0;
      if (begin < batch.folded)
        mesh.geometry.userData.retaining = [begin, batch.folded];
      mesh.position.set(batch.ox, 0, batch.oz);
      mesh.visible = batch.faces.length > 0;
    },
    dispose() {
      lake.dispose();
      slats.dispose();
      walks.dispose();
      raised.removeFromParent();
      raised.geometry.dispose();
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
