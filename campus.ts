import type { motifs } from "./motifs";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// A shared, two-material miniature. Local X spans roughly ten units.
// Only the perimeter carries the metric. Roof colours match the directory.
export function school({ kind, variant }: (typeof motifs)[number]) {
  const parts: T.BufferGeometry[] = [],
    accents: T.BufferGeometry[] = [];
  function piece(
    g: T.BufferGeometry,
    paint: string,
    x: number,
    y: number,
    z: number,
  ) {
    const shape = g.index ? g.toNonIndexed() : g;
    shape.translate(x, y, z);
    shape.deleteAttribute("uv");
    if (paint === "metric") {
      accents.push(shape);
      return;
    }
    const c = new T.Color(
        paint ||
          ["#028486", "#245bbb", "#e36231", "#006c95", "#b64c54"][variant % 5],
      ),
      rgb = new Float32Array(shape.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
    shape.setAttribute("color", new T.BufferAttribute(rgb, 3));
    parts.push(shape);
  }
  function block(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    paint = "",
  ) {
    piece(new T.BoxGeometry(w, h, d), paint, x, y, z);
  }
  const cream = "#fff6dc",
    white = "#ffffff",
    blue = "#134666";
  const v = variant,
    side = v % 2 ? 1 : -1,
    tier = Math.floor(v / 2) % 3;
  const ink = "#124260",
    glass = "#3fb7c8",
    coral = "#e95e39",
    yellow = "#ffbd43";
  const deck = (r: number, y: number, h: number, paint: string) => {
    const n = [32, 8, 6][v % 3];
    piece(
      new T.CylinderGeometry(r, r, h, n).rotateY(Math.PI / n),
      paint,
      0,
      y,
      0,
    );
  };
  deck(5.51, 0.12, 0.24, white);
  deck(5.35, 0.52, 0.56, "metric");
  deck(
    4.49,
    0.82,
    0.09,
    kind === "灯台" ? "#7adee1" : kind === "温室" ? "#99d666" : "#d1edbb",
  );
  const cyl = (
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    c: string,
    top = r,
  ) => piece(new T.CylinderGeometry(top, r, h, 16), c, x, y, z);
  const ball = (x: number, y: number, z: number, r: number, c: string) =>
    piece(new T.DodecahedronGeometry(r), c, x, y, z);
  function wing(
    x: number,
    z: number,
    w: number,
    d: number,
    n: number,
    paint = "",
    facade = cream,
  ) {
    const h = n * 1.28;
    block(x, 0.88 + h / 2, z, w, h, d, facade);
    for (let k = 0; k < n; k++) {
      const y = 1.55 + k * 1.28;
      block(x, y, z, w + 0.04, 0.65, d + 0.05, ink);
      for (let j = 0; j <= Math.floor(w / 1.25); j++)
        block(
          x - w / 2 + 0.12 + (j * (w - 0.24)) / Math.floor(w / 1.25),
          y,
          z,
          0.24,
          0.7,
          d + 0.1,
          white,
        );
      block(x, y + 0.45, z, w + 0.19, 0.14, d + 0.2, white);
    }
    block(x, h + 1, z, w + 0.48, 0.4, d + 0.5, paint);
  }
  function roof(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    c: string,
  ) {
    piece(
      new T.CylinderGeometry(0.46, 1, 1, 4)
        .rotateY(Math.PI / 4)
        .scale(w * 0.707, 1.06, d * 0.707),
      c,
      x,
      y,
      z,
    );
  }
  function tree(x: number, z: number, h = 1.9) {
    cyl(x, 0.88 + h * 0.38, z, 0.17, h * 0.76, "#975634");
    ball(x, 0.88 + h * 0.82, z, 0.77, v % 2 ? "#019469" : "#52b749");
  }
  function palm(x: number, z: number, h: number) {
    cyl(x, 0.85 + h / 2, z, 0.15, h, "#a96a35", 0.11);
    for (let i = 0; i < 6; i++)
      piece(
        new T.OctahedronGeometry(1)
          .scale(0.41, 0.22, 1.04)
          .rotateX(0.32)
          .translate(0, 0, 0.7)
          .rotateY((i * Math.PI) / 3),
        i % 2 ? "#06874a" : "#58bf36",
        x,
        h + 0.95,
        z,
      );
  }
  function flag(x: number, z: number, h: number) {
    block(x, 0.85 + h / 2, z, 0.11, h, 0.11, ink);
    block(x + 0.64, h + 0.32, z, 1.26, 0.9, 0.1, v % 2 ? yellow : coral);
  }
  switch (kind) {
    case "灯台": {
      wing(-side * 1.6, -0.68, 3.85, 2.5, 2 + v);
      const x = side * 2.05;
      cyl(x, 3.4, 0.3, 1.23, 5.1, white, 0.77);
      cyl(x, 3.8, 0.3, 1.05, 1.22, coral, 0.95);
      cyl(x, 6, 0.3, 1.29, 0.43, ink);
      cyl(x, 6.74, 0.3, 0.79, 1.1, yellow);
      cyl(x, 7.74, 0.3, 1.17, 0.96, coral, 0.08);
      block(-1, 1.18, 2.4, 3.1, 0.5, 0.97, ink);
      piece(
        new T.ConeGeometry(0.85, 2.1, 3).scale(1, 0.99, 0.22),
        white,
        -1,
        2.43,
        2.4,
      );
      break;
    }
    case "温室": {
      wing(-side * 1.7, -1.38, 3.92, 2.09, 2 + tier);
      for (let k = 0; k < 2; k++) {
        const x = side * (0.84 + k * 1.93);
        block(x, 1.53, 0.1, 1.78, 1.32, 4.08, glass);
        piece(
          new T.CylinderGeometry(0.96, 0.96, 4.16, 10).rotateX(Math.PI / 2),
          "#98f6ed",
          x,
          2.18,
          0.1,
        );
        for (const z of [-1.74, 0, 1.98])
          piece(new T.TorusGeometry(0.97, 0.085, 4, 14), white, x, 2.18, z);
      }
      for (let i = 0; i < 3; i++)
        block(
          -side * 1.84,
          1.22,
          0.65 + i * 0.86,
          2.49,
          0.7,
          0.58,
          i === 1 ? "#64ba30" : "#24863b",
        );
      tree(-side * 3.37, 1.25);
      break;
    }
    case "天文ドーム": {
      wing(side * 1.9, -0.45, 3.12, 3.48, 2 + tier);
      const x = -side * 1.39;
      cyl(x, 2.68, 0.12, 2, 3.63, white);
      cyl(x, 3.43, 0.12, 2.05, 0.85, ink);
      cyl(x, 4.54, 0.12, 2.29, 0.5, "");
      piece(
        new T.SphereGeometry(2.07, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        glass,
        x,
        4.8,
        0.12,
      );
      piece(
        new T.TorusGeometry(2.08, 0.21, 5, 24, Math.PI).rotateY(1.14),
        white,
        x,
        4.8,
        0.12,
      );
      piece(
        new T.CylinderGeometry(0.34, 0.46, 2.27, 10).rotateX(0.93),
        ink,
        x + 0.64,
        6.45,
        1.78,
      );
      tree(side * 2.77, 2);
      break;
    }
    case "ガラスの塔": {
      wing(-side * 1.72, 0.2, 3.48, 3.2, 2 + (tier % 2));
      const x = side * 1.56;
      const h = 4.9 + tier * 0.85;
      block(x, 0.86 + h / 2, -0.68, 3.3, h, 3.24, ink);
      for (let i = 0; i < 3; i++)
        block(x - 1.12 + i * 1.12, 0.86 + h / 2, -0.68, 0.91, h, 3.32, glass);
      for (let i = 0; i < 4; i++)
        block(x, 1.98 + (i * (h - 0.7)) / 4, -0.68, 3.48, 0.16, 3.54, white);
      block(x, h + 1, -0.68, 3.77, 0.63, 3.68);
      block(x + 0.31, h + 1.62, -0.88, 1.65, 0.72, 1.48, white);
      flag(x - 1, -0.3, h + 2.75);
      block(0, 1.25, 2.34, 3.78, 0.74, 1.15, white);
      tree(side * 2.82, 2.14);
      break;
    }
    case "工房": {
      wing(side * 2, -0.61, 2.45, 3.41, 2 + tier);
      const bays = 2 + (v % 3);
      for (let j = 0; j < bays; j++) {
        const w = 4.05 / bays,
          x = side * (0.65 - w * (j + 0.5));
        block(x, 1.98, 0.14, w, 2.24, 4, cream);
        block(x, 1.87, 2.16, w * 0.73, 1.88, 0.11, ink);
        piece(
          new T.BoxGeometry(w * 1.15, 0.35, 4.3).rotateZ(0.46 * side),
          "",
          x,
          3.48,
          0.14,
        );
      }
      const x = -side * 2.34,
        h = 5.1 + v * 0.19;
      block(x, h / 2 + 0.88, -1.5, 1.08, h, 1.14, coral);
      for (const y of [h - 0.46, h + 0.49])
        block(x, y, -1.5, 1.1, 0.44, 1.16, white);
      block(side * 1.72, 1.4, 2.13, 1.83, 1, 1.2, yellow);
      break;
    }
    case "アートホール": {
      wing(0, -1.71, 5.91, 1.8, 2 + tier);
      for (let j = 0; j < 3; j++) {
        const x = (j - 1) * 2.08;
        const h = 3.6 + (j === 1 ? 1.68 : j === 0 ? 0.62 : 0);
        piece(
          new T.CylinderGeometry(1.15, 1.36, h, 12).rotateZ(-0.23 * side),
          [coral, "", yellow][j],
          x,
          h / 2 + 1,
          0.51,
        );
        cyl(x, 1.16, 1.21, 1.24, 0.55, white);
      }
      block(0, 1.91, 1.94, 2.2, 1.46, 0.42, ink);
      block(0, 2.68, 2.08, 3.1, 0.24, 1.04, white);
      break;
    }
    case "グラウンド": {
      wing(0, -1.95, 6, 1.9, 2 + tier);
      cyl(0, 1.15, 0.88, 2.65, 0.57, coral);
      for (const [r, col] of [
        [2.31, white],
        [2.21, coral],
        [1.89, "#32b875"],
      ] as const)
        piece(
          new T.CylinderGeometry(r, r, 0.07, 24).scale(1.26, 1, 0.86),
          col,
          0,
          1.83 - r * 0.15,
          1.16,
        );
      block(0, 1.6, 1.16, 0.11, 0.11, 3, white);
      for (const x of [-3.43, 3.43]) {
        block(x, 2.8, 0.62, 0.15, 3.94, 0.16, ink);
        block(x, 4.88, 0.62, 1.34, 1, 0.32, ink);
        block(x, 4.88, 0.84, 1.14, 0.75, 0.14, yellow);
      }
      flag(side * 1.8, -2, 5 + tier);
      break;
    }
    case "赤瓦の楼閣": {
      wing(0, -0.26, 6.3, 3.33, 1);
      roof(0, 3, -0.26, 8.61, 5.32, coral);
      block(side * 0.43, 4.09, -0.32, 4.09, 1.49, 2.67, white);
      for (let j = -1; j <= 1; j++)
        block(side * 0.43 + j * 1.32, 4.09, 1.06, 0.88, 0.79, 0.12, ink);
      roof(side * 0.43, 5.31, -0.32, 6.05, 4.14, coral);
      block(side * 0.43, 5.92, -0.32, 3.26, 0.26, 0.54, coral);
      block(0, 1.26, 2.3, 2.19, 0.75, 1.6, "");
      tree(side * 2.8, 2.19, 1.73 + tier * 0.64);
      break;
    }
    case "時計塔": {
      wing(0, -0.48, 6.86, 2.8, 2 + (tier % 2));
      const x = side * (v === 0 ? 0 : 1.62),
        h = 5.66 + tier * 0.6;
      block(x, h / 2 + 0.6, 0.94, 2.29, h, 1.98, white);
      roof(x, h + 0.98, 0.94, 3.1, 2.86, "");
      block(x, 1.8, 1.99, 1.26, 1.86, 0.19, ink);
      for (const [r, z, col] of [
        [0.94, 1.98, ink],
        [0.74, 2.1, white],
      ] as const)
        piece(
          new T.CylinderGeometry(r, r, 0.16, 20).rotateX(Math.PI / 2),
          col,
          x,
          h - 0.65,
          z,
        );
      block(x, h - 0.41, 2.22, 0.16, 0.62, 0.08, ink);
      block(x + 0.22, h - 0.65, 2.22, 0.54, 0.16, 0.08, ink);
      tree(-side * 2.63, 1.71);
      break;
    }
    case "ヤシの中庭": {
      wing(0, -1.82, 6.02, 1.7, 2 + tier);
      wing(-side * 2.54, 0.61, 1.94, 3.39, 2);
      block(0.2, 1.01, 1.23, 2.94, 0.26, 2.79, glass);
      palm(side * 2.7, 1.34, 3.66);
      palm(side * 0.72, 2.82, 2.29);
      break;
    }
    case "回廊": {
      wing(0, -1.64, 5.98, 1.72, 2 + tier);
      for (const x of [-2.69, 2.69])
        wing(x, 0.71, 1.82, 3.18, x * side > 0 ? 3 : 1);
      block(0, 3.22, 1.56, 4.35, 0.92, 0.86, glass);
      block(0, 3.76, 1.56, 4.34, 0.2, 0.92, white);
      tree(-side, 2.84);
      break;
    }
    case "テラス": {
      for (let k = 0; k < 3 + tier; k++) {
        const x = (k - 1) * side * 0.51;
        block(
          x,
          1.56 + k * 1.42,
          -k * 0.53,
          5.9 - k * 0.58,
          1.39,
          4.35 - k * 0.55,
          ink,
        );
        block(
          x,
          2.14 + k * 1.42,
          -k * 0.53,
          6.68 - k * 0.58,
          0.42,
          5 - k * 0.55,
          k % 2 ? white : "",
        );
      }
      palm(-side * 2.8, 2.21, 2.62);
    }
  }
  return [mergeGeometries(parts), mergeGeometries(accents)];
}
export function campusKit() {
  const walls = new T.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
  });
  const shade = new T.MeshBasicMaterial({
    color: 0x123854,
    transparent: true,
    opacity: 0.23,
    depthWrite: false,
  });
  const oval = new T.CircleGeometry(5.65, 32).rotateX(-Math.PI / 2);
  const prism = new T.BoxGeometry(1, 1, 1);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const circle = (r: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.fill();
  };
  circle(63, "white");
  circle(51, "black");
  const disk = new T.CanvasTexture(canvas);
  // Remap the dark core to the school colour, keeping the rim white.
  return (style: (typeof motifs)[number]) => {
    const [body, rim] = school(style);
    const tint = new T.MeshLambertMaterial();
    const model = new T.Mesh(body, walls);
    model.add(new T.Mesh(rim, tint));
    const shadow = new T.Mesh(oval, shade);
    shadow.position.set(0.56, -0.05, 0.46);
    model.add(shadow);
    const column = new T.Mesh(prism, tint);
    const pin = new T.Sprite(
      new T.SpriteMaterial({ map: disk, depthWrite: false }),
    );
    pin.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
      vec4 mask = texture2D(map,vMapUv);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(1.),mask.r);
      diffuseColor.a *= mask.a;
    `,
      );
    };
    return { model, column, pin, tint };
  };
}
