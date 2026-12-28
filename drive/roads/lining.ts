import * as T from "three";
import { front, type Passage } from "./shelter.ts";

type Path = (t: number) => T.Vector3;
type Section = {
  x: number;
  z: number;
  y: number;
  nx: number;
  nz: number;
  m: number;
  edge: number;
};
type Profile = [number, number][];
const { lerp, clamp } = T.MathUtils;

// All wall coordinates are local metres. Keep the longitudinal position
// in the route's datum even when the origin of the draw window changes.
class Shell {
  points: number[] = [];
  fields: number[] = [];
  indices: number[] = [];
  walls: number[] = [];
  ox: number;
  oz: number;
  constructor(x: number, z: number) {
    this.ox = Math.floor(x);
    this.oz = Math.floor(z);
  }
  row(p: Section, line: Profile, kind: number, along = 0, tint = 1) {
    const first = this.points.length / 3;
    const x = (p.x - this.ox) * 69 - along * p.nz;
    const z = (p.z - this.oz) * 69 + along * p.nx;
    for (const [u, v] of line) {
      this.points.push(x + p.nx * u, p.y + v, z + p.nz * u);
      this.fields.push(u, v, p.m + along, kind, tint);
    }
    return first;
  }
  join(a: number, b: number, n: number, block = false) {
    for (let i = 0; i < n - 1; i++)
      this.indices.push(a + i, a + i + 1, b + i, b + i, a + i + 1, b + i + 1);
    if (block) {
      const edge = (i: number) =>
        this.walls.push(
          this.ox + this.points[3 * i] / 69,
          this.oz + this.points[3 * i + 2] / 69,
        );
      edge(a);
      edge(b);
      edge(a + n - 1);
      edge(b + n - 1);
    }
  }
  bake() {
    const g = new T.BufferGeometry();
    const attr = new T.InterleavedBuffer(new Float32Array(this.fields), 5);
    g.setAttribute("position", new T.Float32BufferAttribute(this.points, 3));
    g.setAttribute(
      "crossSection",
      new T.InterleavedBufferAttribute(attr, 4, 0),
    );
    g.setAttribute("luminanceM", new T.InterleavedBufferAttribute(attr, 1, 4));
    g.setIndex(this.indices);
    return g;
  }
}

function mirror(side: Profile): Profile {
  return [
    ...side.map(([x, y]): [number, number] => [-x, y]),
    ...side.slice(0, -1).reverse(),
  ];
}

// Preserve space inside the shared 5.7 m high backing and below the lamp
// boxes at y=4.8 m. Small fillets catch the light along the ceiling joint.
function interior(d: number) {
  const w = d + 0.62;
  return mirror([
    [w, -0.38],
    [w, 1.2],
    [w, 3.32],
    [w, 4.05],
    [w - 0.01, 4.36],
    [w - 0.04, 4.57],
    [w - 0.15, 4.675],
    [w - 0.38, 4.735],
    [w * 0.79, 4.798],
    [w * 0.59, 4.835],
    [w * 0.39, 4.86],
    [w * 0.2, 4.865],
    [0, 4.865],
  ]);
}

function arch(edge: number, rim: number, box = false) {
  const r = edge + 1.58 + rim,
    y = 2.05,
    h = 4.54 + rim * 0.96;
  const side: Profile = [
    [r, -0.44],
    [r, y * 0.53],
  ];
  for (let i = 0; i <= 10; i++) {
    const q = (i * Math.PI) / 20;
    const u = i === 10 ? 0 : Math.cos(q),
      v = Math.sin(q);
    side.push(
      box
        ? [r * Math.pow(u, 0.38), y + (h - 0.81) * Math.pow(v, 0.38)]
        : [r * u, y + h * v],
    );
  }
  return mirror(side);
}

// Angle the returns away from the lanes. All panels share the same
// section so the joints close under a steep approach in either direction.
function entrance(
  liner: Shell,
  outside: Shell,
  base: Section,
  sign: number,
  covered: boolean,
  inner: number,
  section: (m: number) => Section,
  room: number,
) {
  const nose = (d: number) => sign * d;
  const gate = section(base.m + nose(front));
  const p = {
    ...gate,
    x: gate.x + (nose(front) * gate.nz) / 69,
    z: gate.z - (nose(front) * gate.nx) / 69,
    m: base.m,
    edge: Math.max(gate.edge, base.edge),
  };
  const opening = arch(p.edge, 0, !covered);
  // A road can turn directly outside the mouth. Re-centre the taper
  // on the actual approach instead of extending the underground tangent.
  const skin = interior(base.edge + 0.026);
  const collar = liner.row(base, skin, 0, nose(1.42), 0.72);
  const edge = liner.row(p, opening, 0, nose(front - 0.12), 0.97);
  const fascia = liner.row(p, opening, 0, nose(front), 1);
  liner.join(inner, collar, skin.length, true);
  liner.join(collar, edge, skin.length, true);
  liner.join(edge, fascia, skin.length, true);
  const lip = (v: number) => arch(p.edge, v, !covered);
  const breadth = covered ? 2.78 : 1.4;
  let k = outside.row(p, opening, 0, nose(front), 0.46);
  function face(d: number, line: Profile, tint: number) {
    const q = outside.row(p, line, 0, nose(d), tint);
    outside.join(k, q, line.length);
    k = q;
  }
  face(front + 0.11, lip(0.095), 0.91);
  face(front + 0.11, lip(0.245), 1.07);
  face(front + 0.035, lip(0.3), 0.59);
  face(front + 0.035, lip(0.37), 0.77);
  face(front + 0.035, lip(breadth - 0.18), 0.99);
  face(front + 0.14, lip(breadth - 0.16), 0.76);
  face(front + 0.14, lip(breadth - 0.05), 1.06);
  face(front + 0.07, lip(breadth), 1.07);
  face(front - 0.44, lip(breadth), 0.75);
  face(front - 0.45, lip(breadth - 0.19), 0.73);
  const land = lip(breadth - 0.19);
  const shell = covered ? 1 : 2;
  let soil = outside.row(p, land, shell, nose(front - 0.45), 0.45);
  for (const [d, inset, top, tone] of [
    [2.25, 0.34, 0.54, 0.72],
    [0.1, 0.62, 0.83, 0.88],
    [-2.2, 0.71, 1.13, 1],
  ]) {
    const q = outside.row(
      p,
      land.map(([x, y]) => {
        if (!covered) return [x, y];
        const ledge =
          0.44 * Math.sin(x * 1.9 + d) +
          0.24 * Math.sin(x * 4.79 - d * 1.3) +
          0.21 * Math.cos(1.2 * x);
        const fill = T.MathUtils.smoothstep(y, -0.5, 3.5);
        return [
          x * (1 + inset * (0.43 + 0.067 * ledge)),
          y + fill * (top * (1.7 + Math.min(2, 0.32 * Math.abs(x))) + ledge),
        ];
      }),
      shell,
      nose(d),
      tone,
    );
    outside.join(soil, q, land.length);
    soil = q;
  }
  if (room < front + 9.2) return soil;
  for (const side of [-1, 1]) {
    let wall = -1,
      bank = -1;
    for (const [along, offset, rise, dark] of [
      [-0.18, 0, 3.52, 0.64],
      [1.64, 0.22, 3.12, 0.72],
      [4.17, 0.84, 2.58, 0.82],
      [6.9, 1.83, 1.54, 0.86],
      [9.2, 2.7, 0.36, 0.97],
    ]) {
      const p2 = along < 0 ? gate : section(gate.m + nose(along));
      const advance = along < 0 ? nose(along) : 0;
      const h = Math.min(rise, covered ? 3.52 : 2.55);
      const w = (Math.max(p.edge, p2.edge) + 1.71 + offset) * side;
      const outline: Profile = [
        [w, -1.07],
        [w, h - 0.17],
        [w - 0.045 * side, h - 0.12],
        [w - 0.045 * side, h],
        [w + side * 0.51, h],
        [w + side * 0.61, -1.07],
      ];
      const k = outside.row(p2, outline, 2, advance, dark);
      if (wall >= 0) outside.join(wall, k, outline.length);
      wall = k;
      // The retaining wall needs an actual embankment behind the cap.
      if (covered) {
        const profile: Profile = [
          [w + side * 0.48, h - 0.19],
          [w + side * 1.14, h * 1.22 - 0.13],
          [w + side * 2.8, h * 1.49 - 0.07],
          [w + side * 4.48, h * 1.27 - 0.24],
          [w + side * 6.54, -1.23],
        ];
        const q = outside.row(p2, profile, 1, advance, dark);
        if (bank >= 0) outside.join(bank, q, profile.length);
        bank = q;
        if (along > 9) {
          const toe = outside.row(
            p2,
            profile.map(([u]) => [u, -1.25]),
            1,
            nose(1.75),
            0.75,
          );
          outside.join(bank, toe, profile.length);
        }
      }
    }
    outside.indices.push(
      wall,
      wall + 1,
      wall + 4,
      wall,
      wall + 4,
      wall + 5,
      wall + 1,
      wall + 2,
      wall + 4,
      wall + 2,
      wall + 3,
      wall + 4,
    );
  }
  return soil;
}

export function liningGeometry(
  g: T.BufferGeometry,
  at: Path,
  length: number,
  focus: number,
  runs: Passage[],
) {
  const centre = at(focus / length),
    liner = new Shell(centre.x, centre.z),
    outside = new Shell(centre.x, centre.z);
  const { roadWidth: w } = g.attributes,
    n = w.count / 2 - 1;
  const section = (m: number): Section => {
    const u = clamp(m / length, 0, 1);
    const p = at(u);
    const dir = at((m + 1) / length)
      .sub(at((m - 1) / length))
      .normalize();
    return {
      m,
      x: p.x,
      z: p.z,
      nx: dir.z,
      nz: -dir.x,
      y: 69 * g.userData.deck(u),
      edge:
        0.5 *
        Math.max(
          ...[-1.32, 0, 1.32].map((d) =>
            w.getX(2 * Math.round(n * clamp((m + d) / length, 0, 1))),
          ),
        ),
    };
  };
  for (const [id, { a, b, start, end, covered }] of runs.entries()) {
    const spaceLeft = a - (runs[id - 1]?.b ?? 0);
    const spaceRight = (runs[id + 1]?.a ?? length) - b;
    let last = -1,
      bank = -1;
    const from = Math.max(a, Math.ceil((focus - 423) * 0.5) * 2),
      to = Math.min(b, Math.floor((focus + 580) * 0.5) * 2);
    if (to - from < 2) continue;
    for (let m = from; m <= to; ) {
      const p = section(m);
      const d = Math.min(
        start ? m - a + front : 160,
        end ? b - m + front : 160,
      );
      const sky =
        (1 / (1 + (d / 12) ** 1.65)) * (1 - T.MathUtils.smoothstep(d, 75, 130));
      const line = interior(p.edge);
      const k = liner.row(p, line, 0, 0, sky);
      if (last >= 0) liner.join(last, k, line.length, true);
      const link = (next: number) => {
        if (bank >= 0) outside.join(bank, next, line.length);
        bank = next;
      };
      if (m === a && start)
        link(entrance(liner, outside, p, -1, covered, k, section, spaceLeft));
      else if (m === b && end)
        link(entrance(liner, outside, p, 1, covered, k, section, spaceRight));
      else if (
        ((start && from === a) || (end && to === b)) &&
        (!start || m - a >= 6) &&
        (!end || b - m >= 6) &&
        (m % 8 === 0 || m === from || m === to)
      ) {
        const contour = arch(p.edge, covered ? 2.38 : 1.27, !covered);
        const mound: Profile = contour.map(([x, h]) => {
          if (!covered) return [x, h];
          const soil =
            Math.sin(m * 0.133 + Math.sign(x)) + 0.44 * Math.sin(m * 0.25 - x);
          return [
            x * (1.16 + soil * 0.08),
            h + Math.max(0, h - 1) * (0.18 + 0.086 * soil),
          ];
        });
        link(outside.row(p, mound, covered ? 1 : 2));
      }
      last = k;
      // An additional row through a corner keeps the wall chord from
      // cutting into the 4.52 m high clearance envelope.
      if (m % 2 || m === to) m++;
      else {
        const next = section(m + 2);
        m += p.nx * next.nx + p.nz * next.nz < 0.999 ? 1 : 2;
      }
    }
  }
  return { liner, outside };
}
