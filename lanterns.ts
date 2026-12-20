import * as T from "three";
import { Batch } from "./palm";
type V = [number, number, number];

// Cylindrical washi shades share one texture. Keep the ink dark when lit.
export function lanternPaper() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext("2d")!;
  const words = ["島料理", "そば", "島唄", "甘味"];
  words.forEach((word, i) => {
    const x = i * 256;
    const red = i % 2 === 0;
    const grad = c.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, red ? "#75200d" : "#aa7743");
    grad.addColorStop(0.48, red ? "#ff4225" : "#fff4cb");
    grad.addColorStop(1, red ? "#992012" : "#d4af7b");
    c.fillStyle = grad;
    c.fillRect(x, 0, 256, 512);
    c.fillStyle = "#201515";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = '900 96px "Noto Serif CJK JP",serif';
    for (let j = 0; j < word.length; j++)
      c.fillText(word[j], x + 128, 256 + (j - (word.length - 1) * 0.5) * 113);
    for (let y = 3; y < 512; y += 14) {
      c.fillStyle = "#370d0550";
      c.fillRect(x, y, 256, 3);
      c.fillStyle = "#fff0cd5e";
      c.fillRect(x, y + 3, 256, 2);
    }
  });
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}
export function lanterns(
  parent: T.Group,
  trim: Batch,
  evening: { value: number },
  map: T.Texture = lanternPaper(),
) {
  const paper = new Batch();
  function place(
    at: (u: number, v: number, k: number) => V,
    angle: number,
    style: number,
    side: number,
    k: number,
  ) {
    const y = 2.12;
    const shell = (a: number, b: number): V => {
      const theta = (a - 0.25) * Math.PI * 2,
        r = 0.158 * Math.sqrt(1 - (b - 0.5) ** 2 * 2.26);
      return at(
        side + Math.sin(theta) * r,
        y + 0.51 * (b - 0.5),
        k + Math.cos(theta) * r,
      );
    };
    for (let j = 0; j < 12; j++) {
      const u = j / 12,
        v = (j + 1) / 12;
      const tex = (j % 6) / 6;
      for (let i = 0; i < 6; i++) {
        const a = i / 6,
          b = (i + 1) / 6;
        paper.quad(
          shell(u, a),
          shell(v, a),
          shell(v, b),
          shell(u, b),
          0xffffff,
          (style + 0.012 + 0.976 * tex) / 4,
          a,
          (style + 0.012 + 0.976 * (tex + 1 / 6)) / 4,
          b,
        );
      }
    }
    for (const d of [-1, 1])
      trim.box(
        ...at(side, y + d * 0.251, k),
        0.203,
        0.045,
        0.2,
        0x271817,
        angle,
      );
    trim.box(...at(side, 2.68, k), 0.014, 0.62, 0.014, 0x20181a, angle);
    trim.box(...at(side, 2.87, k / 2), 0.036, 0.042, k + 0.07, 0x372624, angle);
  }
  function finish() {
    const m = new T.MeshStandardMaterial({
      map,
      side: T.DoubleSide,
      roughness: 0.88,
    });
    m.onBeforeCompile = (s) => {
      s.uniforms.evening = evening;
      s.fragmentShader =
        "uniform float evening;\n" +
        s.fragmentShader.replace(
          "#include <emissivemap_fragment>",
          "totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.65,.43)*(.24+evening*2.6);",
        );
    };
    paper.mesh(m, parent);
  }
  return { place, finish };
}
