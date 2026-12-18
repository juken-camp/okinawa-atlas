import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// A shared, two-material miniature. Local X spans roughly ten units.
// The stage and roofs carry the data colour. Windows and landscaping stay fixed.
function school() {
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
    if (!paint) {
      accents.push(shape);
      return;
    }
    const c = new T.Color(paint),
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
  const deck = (radius: number, y: number, h: number, paint: string) =>
    piece(new T.CylinderGeometry(radius, radius, h, 32), paint, 0, y, 0);
  deck(5.35, 0.21, 0.42, white);
  deck(5.14, 0.59, 0.45, "");
  deck(4.55, 0.83, 0.06, "#b7e69c");
  block(0, 2.5, 0, 7.3, 3.3, 2.9, cream);
  for (const side of [-1, 1]) {
    for (const level of [1.8, 3.32]) {
      for (let i = -3; i <= 3; i++)
        block(i, level, side * 1.46, 0.7, 0.91, 0.09, blue);
      block(side * 3.66, level, 0, 0.09, 0.9, 1.9, blue);
    }
  }
  block(0, 2.55, 0, 7.6, 0.21, 3.12, white);
  block(0, 4.2, 0, 7.96, 0.48, 3.47);
  block(0, 4.53, 0, 7.4, 0.24, 3);
  block(0, 3.18, 1.08, 2.39, 4.7, 2.13, white);
  block(0, 1.79, 2.16, 1.35, 1.86, 0.1, blue);
  block(0, 2.87, 2.36, 2, 0.26, 0.78);
  block(0, 1.02, 2.94, 2.55, 0.3, 1.57, cream);
  piece(
    new T.ConeGeometry(2.09, 1.56, 4).rotateY(Math.PI / 4),
    "",
    0,
    6.21,
    1.1,
  );
  for (const [r, z, col] of [
    [0.86, 2.17, blue],
    [0.68, 2.26, white],
  ] as const)
    piece(
      new T.CylinderGeometry(r, r, 0.12, 20).rotateX(Math.PI / 2),
      col,
      0,
      4.27,
      z,
    );
  block(0, 4.45, 2.34, 0.14, 0.52, 0.05, blue);
  block(0.2, 4.25, 2.34, 0.51, 0.14, 0.05, blue);
  for (const side of [-1, 1]) {
    block(side * 2.95, 1.48, 2.36, 0.32, 1.4, 0.32, "#956035");
    piece(
      new T.DodecahedronGeometry(0.88).scale(1, 1.26, 1),
      side > 0 ? "#019765" : "#4abaab",
      side * 2.95,
      2.32,
      2.36,
    );
  }
  return [mergeGeometries(parts), mergeGeometries(accents)];
}
export function campusKit() {
  const [body, roof] = school();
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
  return () => {
    const tint = new T.MeshLambertMaterial();
    const model = new T.Mesh(body, walls);
    model.add(new T.Mesh(roof, tint));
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
