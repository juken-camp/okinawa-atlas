import { bridges } from "./bridges.ts";
import { structures } from "./parapets.ts";
import { pickets } from "./pickets.ts";
import { simplifyRails } from "./chords.ts";
import * as T from "three";
import type { Station } from "./openings.ts";
import { groundContact } from "../daylight";
import { wet } from "../light";

type Section = [number, number, number][];
export type SectionPoint = Pick<Station, "x" | "z" | "nx" | "nz">;
// Keep vertex coordinates in local metres. At the ends of the archipelago
// a world-space float can lose several cm, enough to swallow a bevel.
export class Details {
  ox: number;
  oz: number;
  position: number[] = [];
  tint: number[] = [];
  faces: number[] = [];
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
  strip(a: number, b: number, n: number) {
    for (let j = 0; j < n - 1; j++)
      this.faces.push(a + j, b + j, a + j + 1, a + j + 1, b + j, b + j + 1);
  }
  cap(a: number, n: number) {
    for (let i = 0; i < n / 2 - 1; i++)
      this.faces.push(
        a + i,
        a + i + 1,
        a + n - i - 1,
        a + i + 1,
        a + n - i - 2,
        a + n - i - 1,
      );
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
    g.setIndex(this.faces);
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

export function roadDetails(scene: T.Scene) {
  const slats = pickets(scene);
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.87,
    side: T.DoubleSide,
  });
  material.onBeforeCompile = (s) => {
    s.uniforms.wet = wet;
    s.fragmentShader =
      "uniform float wet;\n" +
      s.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
       diffuseColor.rgb*=1.-.21*wet;
       roughnessFactor-=.26*wet;`,
      );
    groundContact(s);
  };
  const mesh = new T.Mesh(new T.BufferGeometry(), material);
  mesh.scale.setScalar(1 / 69);
  mesh.name = "road-details";
  mesh.visible = false;
  mesh.receiveShadow = true;
  // Only the steel which actually passes overhead casts shadows. Do
  // not submit a kilometre of the submerged foundation to a shadow map.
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
    ) {
      const batch = new Details(x, z);
      const y = (s: Station) => 69 * geo.attributes.position.getY(2 * s.index);
      islands(batch, samples, y);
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
      );
      const steel = new Details(x, z);
      geo.userData.piers = bridges(batch, steel, slats, samples, station);
      raised.geometry.dispose();
      raised.geometry = steel.bake();
      raised.position.set(steel.ox, 0, steel.oz);
      raised.visible = steel.faces.length > 0;
      mesh.userData.walkWalls = walls;
      slats.finish(batch.ox, batch.oz);
      mesh.geometry.dispose();
      mesh.geometry = batch.bake();
      mesh.position.set(batch.ox, 0, batch.oz);
      mesh.visible = batch.faces.length > 0;
    },
    dispose() {
      slats.dispose();
      raised.removeFromParent();
      raised.geometry.dispose();
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
