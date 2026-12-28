import * as T from "three";
import tiles from "./tiles.json";

export function project(lon: number, lat: number) {
  return new T.Vector3(
    (((180 + lon) / 360) * 2048 - 1752) * 256,
    0,
    ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 1024 - 868) *
      256,
  );
}

export type Elevation = (x: number, z: number) => number | undefined;
export async function makeIsland(
  i: number,
  scene: T.Scene,
  samples: Elevation[],
) {
  const loader = new T.TextureLoader();
  const [x, y, w, h] = tiles[i];
  const img = new Image();
  img.src = "./" + i + ".png";
  const [texture] = await Promise.all([
    loader.loadAsync(i === 0 ? "./base.webp" : "./" + i + ".webp"),
    img.decode(),
  ]);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 2;
  const c = document.createElement("canvas"),
    a = (c.width = img.width),
    b = (c.height = img.height),
    ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, a, b).data;
  const g = new T.PlaneGeometry(w, h, a - 1, b - 1);
  g.rotateX(-Math.PI / 2);
  for (let n = 0; n < a * b; n++)
    g.attributes.position.setY(
      n,
      (data[4 * n] / 11) ** 2 *
        ((Math.cosh((1 - (y + h / 512) / 1024) * Math.PI) * 524288) / 40075017),
    );
  // Merge contiguous sea cells into two triangles per run.
  const indices: number[] = [];
  for (let row = 0; row < b - 1; row++) {
    for (let col = 0; col < a - 1;) {
      const left = row * a + col;
      function flat(n: number) {
        return !data[n * 4] && !data[(n + a) * 4];
      }
      if (flat(left))
        while (
          col < a - 2 &&
          flat(row * a + col + 1) &&
          flat(row * a + col + 2)
        )
          col++;
      const right = row * a + ++col;
      indices.push(left, left + a, right, left + a, right + a, right);
    }
  }
  g.setIndex(indices);
  g.computeVertexNormals();
  const m = new T.Mesh(
    g,
    new T.MeshLambertMaterial({
      map: texture,
      transparent: true,
      side: T.FrontSide,
      alphaTest: 0.02,
    }),
  );
  m.position.set((x - 1752) * 256 + w / 2, 0, (y - 868) * 256 + h / 2);
  m.renderOrder = -5;
  m.material.depthWrite = false;
  samples.push((wx, wz) => {
    const u = ((wx - m.position.x) / w + 0.5) * (a - 1),
      v = ((wz - m.position.z) / h + 0.5) * (b - 1);
    if (u < 0 || v < 0 || u >= a - 1 || v >= b - 1) return;
    const ix = Math.floor(u),
      iy = Math.floor(v),
      index = iy * a + ix;
    const row = (k: number) =>
      T.MathUtils.lerp(
        g.attributes.position.getY(k),
        g.attributes.position.getY(k + 1),
        u - ix,
      );
    return T.MathUtils.lerp(row(index), row(index + a), v - iy);
  });
  scene.add(m);
  return m;
}
