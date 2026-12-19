import * as T from "three";
import tiles from "./roofs.json";

// Naha PLATEAU LOD2. Keep the source glTF texture orientation and split
// untextured faces from photographed ones. Never stretch a photo over gaps.
async function load([id, x, z, , , plain, count]: number[]) {
  const url = "./naha/" + id;
  const r = await fetch(url + ".bin");
  if (!r.ok || !r.body) throw Error("Missing geometry");
  const data = new Uint16Array(
    await new Response(
      r.body.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
  if (data.length !== count * 5) throw Error("Invalid geometry");
  const xyz = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    xyz[3 * i] = data[i] / 8192;
    xyz[3 * i + 1] = (data[2 * count + i] / 100 - 10) / 69;
    xyz[3 * i + 2] = data[count + i] / 8192;
    uv[2 * i] = data[3 * count + i] / 65535;
    uv[2 * i + 1] = data[4 * count + i] / 65535;
  }
  const texture =
    plain === count
      ? null
      : await new T.TextureLoader().loadAsync(url + ".webp");
  if (texture) {
    texture.colorSpace = T.SRGBColorSpace;
    texture.flipY = false;
    texture.anisotropy = 2;
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(xyz, 3));
  g.setAttribute("uv", new T.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const materials = [
    new T.MeshLambertMaterial({ color: 0xe3e0d9, side: T.DoubleSide }),
  ];
  g.addGroup(0, plain, 0);
  if (texture) {
    materials.push(
      new T.MeshLambertMaterial({ map: texture, side: T.DoubleSide }),
    );
    g.addGroup(plain, count - plain, 1);
  }
  const mesh = new T.Mesh(g, materials);
  mesh.position.set(x, 0, z);
  return mesh;
}

type Tile = Awaited<ReturnType<typeof load>>;
function free(mesh: Tile) {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  for (const mat of mesh.material) {
    mat.map?.dispose();
    mat.dispose();
  }
}

export function roofs(parent: T.Group, redraw: () => void) {
  const meshes = new Map<number, Tile>();
  const pending = new Set<number>(),
    failed = new Set<number>();
  let required = new Set<number>();
  return (show: boolean, x: number, z: number, span: number) => {
    if (!show && !required.size) return 0;
    const distance = ([, u, v, w, h]: number[]) =>
      Math.hypot(x - u - w / 2, z - v - h / 2);
    const near = show
      ? tiles
          .filter((t) => distance(t) < span * 0.7 + 3)
          .sort((a, b) => distance(a) - distance(b))
          .slice(0, innerWidth < 850 ? 8 : 14)
      : [];
    required = new Set(near.map((t) => t[0]));
    if (!show) failed.clear();
    for (const [id, mesh] of meshes) {
      if (required.has(id)) continue;
      free(mesh);
      meshes.delete(id);
    }
    for (const tile of near) {
      const id = tile[0];
      if (pending.size >= 2) break;
      if (meshes.has(id) || pending.has(id) || failed.has(id)) continue;
      pending.add(id);
      load(tile)
        .then((mesh) => {
          if (!required.has(id)) return free(mesh);
          meshes.set(id, mesh);
          parent.add(mesh);
        })
        .catch(() => failed.add(id))
        .finally(() => {
          pending.delete(id);
          redraw();
        });
    }
    return meshes.size;
  };
}
