import { roofs } from "./roofs";
import local from "./ortho.json";
import * as T from "three";
type Height = (x: number, z: number) => number;
export async function nahaTerrain() {
  const r = await fetch("./naha-dem.bin");
  if (!r.ok || !r.body) throw Error("DEM");
  const a = new Int16Array(
    await new Response(
      r.body.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
  if (a.length !== 1536 * 1280) throw Error("DEM size");
  for (let i = 0; i < a.length; i++) if (i % 1536) a[i] += a[i - 1];
  return (x: number, z: number) => {
    const u = (x + 1752 * 256) * 8 - 28001 * 128 - 0.5,
      v = (z + 868 * 256) * 8 - 13906 * 128 - 0.5;
    if (u < 0 || u >= 1535 || v < 0 || v >= 1279) return;
    const i = Math.floor(v) * 1536 + Math.floor(u);
    if (Math.min(a[i], a[i + 1], a[i + 1536], a[i + 1537]) <= -32768) return;
    const row = (k: number) => T.MathUtils.lerp(a[k], a[k + 1], u % 1);
    return Math.max(0, T.MathUtils.lerp(row(i), row(i + 1536), v % 1)) / 690;
  };
}

export function inNahaCore(x: number, z: number) {
  return x >= -425 && x <= -398 && z >= 342 && z <= 356;
}

// GSI seamlessphoto is requested only after explicit selection. Bound both GPU
// memory and concurrent connections, and leave the base layer visible in gaps.
export function aerial(scene: T.Scene, height: Height, redraw: () => void) {
  const cache = new Set(local);
  const group = new T.Group();
  scene.add(group);
  const buildings = roofs(group, redraw);
  const live = new Map<string, T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>>();
  const loading = new Set<string>(),
    failed = new Set<string>();
  const label = document.getElementById("imagerySource")!;
  let desired = new Set<string>();
  function discard(k: string, m: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>) {
    group.remove(m);
    m.material.map?.dispose();
    m.geometry.dispose();
    m.material.dispose();
    live.delete(k);
  }
  return (on: boolean, x: number, z: number, span: number, moving: boolean) => {
    if (!on && !group.visible && label.hidden) return;
    group.visible = on && span <= 128;
    label.hidden = !on;
    if (!group.visible) {
      buildings(false, x, z, span);
      label.dataset.roofs = label.dataset.tiles = "0";
      if (on) label.textContent = "拡大すると航空写真を表示";
      desired.clear();
      failed.clear();
      for (const [k, m] of live) discard(k, m);
      return;
    }
    if (moving) return;
    const zoom = T.MathUtils.clamp(
      Math.floor(11 + Math.log2((256 * (inNahaCore(x, z) ? 5 : 3.3)) / span)),
      14,
      18,
    );
    const size = 256 * 2 ** (11 - zoom);
    const u = Math.floor((x + 1752 * 256) / size),
      v = Math.floor((z + 868 * 256) / size);
    const n = Math.min(3, Math.ceil((span / size) * 0.65));
    const wanted = [];
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++)
        wanted.push({
          i: u + i,
          j: v + j,
          d: i * i + j * j,
          k: zoom + "/" + (u + i) + "/" + (v + j),
        });
    desired = new Set(wanted.map((t) => t.k));
    for (const [k, m] of live) if (!desired.has(k)) discard(k, m);
    for (const { i, j, k } of wanted.sort((a, b) => a.d - b.d)) {
      if (loading.size >= 4) break;
      if (live.has(k) || loading.has(k) || failed.has(k)) continue;
      loading.add(k);
      const url =
        (cache.has(k)
          ? "./ortho/"
          : "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/") +
        k +
        ".jpg";
      const parent = [17, 16, 15, 14].find(
        (l) =>
          l < zoom &&
          cache.has(l + "/" + (i >> (zoom - l)) + "/" + (j >> (zoom - l))),
      );
      function ready(map: T.Texture) {
        loading.delete(k);
        if (!desired.has(k)) {
          map.dispose();
          redraw();
          return;
        }
        map.colorSpace = T.SRGBColorSpace;
        map.anisotropy = 2;
        const g = new T.PlaneGeometry(size, size, 24, 24).rotateX(-Math.PI / 2);
        g.translate(
          (i + 0.5) * size - 1752 * 256,
          0,
          (j + 0.5) * size - 868 * 256,
        );
        const a = g.attributes.position;
        for (let p = 0; p < a.count; p++)
          a.setY(p, height(a.getX(p), a.getZ(p)) + 0.002);
        const m = new T.Mesh(
          g,
          new T.MeshBasicMaterial({
            map,
            transparent: true,
            depthWrite: false,
            side: T.DoubleSide,
          }),
        );
        m.renderOrder = -1;
        live.set(k, m);
        group.add(m);
        redraw();
      }
      function error() {
        failed.add(k);
        loading.delete(k);
        redraw();
      }
      const loader = new T.TextureLoader();
      loader.load(url, ready, undefined, () => {
        if (!parent || !desired.has(k)) return error();
        const f = 2 ** (zoom - parent);
        loader.load(
          "./ortho/" +
            parent +
            "/" +
            Math.floor(i / f) +
            "/" +
            Math.floor(j / f) +
            ".jpg",
          (map) => {
            map.repeat.set(1 / f, 1 / f);
            map.offset.set((i % f) / f, 1 - (1 + (j % f)) / f);
            map.userData.substitute = true;
            ready(map);
          },
          undefined,
          error,
        );
      });
    }
    const roofCount = buildings(live.size > 0 && span <= 42, x, z, span);
    label.dataset.roofs = String(roofCount);
    label.textContent = live.size
      ? "航空写真 © 国土地理院" +
        (wanted.some((t) => failed.has(t.k))
          ? "・一部欠測"
          : Array.from(live.values()).some(
                (m) => m.material.map?.userData.substitute,
              )
            ? "・縮尺調整"
            : "")
      : loading.size
        ? "国土地理院の航空写真を読込中"
        : "写真を取得できません";
    if (roofCount) label.textContent += " · PLATEAU";
    label.dataset.tiles = String(live.size);
  };
}
