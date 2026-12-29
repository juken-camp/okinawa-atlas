import { channelColour } from "./shore-paint.ts";
import { Mesh, PlaneGeometry, type Material, type Scene } from "three";
import { groundWindow } from "./ground-window.ts";

type Deck = (t: number) => number;
type Owner = { scene: Scene; bindings: Set<() => void> };
const owners = new WeakMap<Deck, Owner>();
const attached = new WeakMap<Mesh, () => void>();

// streetGrid is called immediately before the host replaces a tile's
// geometry. Its transparent colour pass needs to leave depth for later
// road draws. Restrict this adapter to the exact grid we supply. Never
// change another terrain tile, the overhead map or a shadow pass.
export function registerRelief(
  deck: Deck,
  g: PlaneGeometry,
  left: number,
  top: number,
) {
  const owner = owners.get(deck);
  if (!owner) return;
  const { scene, bindings } = owner;
  const tile = scene.children.find(
    (o): o is Mesh =>
      o instanceof Mesh &&
      o.renderOrder === -3 &&
      o.position.x === left &&
      o.position.z === top &&
      o.geometry instanceof PlaneGeometry &&
      o.geometry.parameters.width === 128 &&
      o.geometry.parameters.height === 128 &&
      o.material.isMeshStandardMaterial &&
      o.material.transparent,
  );
  if (!tile) return;
  attached.get(tile)?.();
  const before = tile.onBeforeRender,
    after = tile.onAfterRender;
  const crop = groundWindow(g);
  const unpaint = Array.isArray(tile.material)
    ? undefined
    : channelColour(g, tile.material);
  let restore: Material | undefined;
  const start: Mesh["onBeforeRender"] = (...args) => {
    before.apply(tile, args);
    const [, root, camera, geo, material] = args;
    if (
      geo !== g ||
      tile.geometry !== g ||
      scene !== root ||
      camera.userData.road?.deck !== deck ||
      material !== tile.material ||
      material.depthWrite
    )
      return;
    restore = material;
    material.depthWrite = true;
    if (!("wireframe" in material && material.wireframe))
      crop?.draw(camera, tile.matrixWorld);
  };
  function finish() {
    crop?.restore();
    if (restore) restore.depthWrite = false;
    restore = undefined;
  }
  const end: Mesh["onAfterRender"] = (...args) => {
    finish();
    after.apply(tile, args);
  };
  const release = () => {
    unpaint?.();
    finish();
    if (tile.onBeforeRender === start) tile.onBeforeRender = before;
    if (tile.onAfterRender === end) tile.onAfterRender = after;
    g.removeEventListener("dispose", release);
    attached.delete(tile);
    bindings.delete(release);
  };
  tile.onBeforeRender = start;
  tile.onAfterRender = end;
  attached.set(tile, release);
  bindings.add(release);
  g.addEventListener("dispose", release);
  // The first h1 page can arrive while the camera is stationary. A
  // buffer that WebGL has already seen cannot grow in place. Use the
  // usual grid constructor and keep the mesh, material and camera.
  return (build: () => PlaneGeometry) => {
    if (
      tile.geometry !== g ||
      attached.get(tile) !== release ||
      owners.get(deck) !== owner
    )
      return false;
    tile.geometry = build();
    g.dispose();
    return true;
  };
}

export function roadRelief(scene: Scene) {
  const owner: Owner = { scene, bindings: new Set() };
  let current: Deck | undefined;
  function release() {
    if (current && owners.get(current) === owner) owners.delete(current);
    for (const off of owner.bindings) off();
    current = undefined;
  }
  return {
    use(deck: Deck) {
      if (current === deck) return;
      release();
      if (deck) owners.set(deck, owner);
      current = deck;
    },
    dispose: release,
  };
}
