// Cross sections of the new opaque meshes only. Browser tests also
// include the shared scenic boxes, moving vehicles and billboards.
import { inspectCourse } from "./geometry.mjs";
import { installSpace } from "./space.mjs";
import { tunnelRoutes, throughRoutes } from "./tunnel-routes.mjs";
import {
  Vector3,
  BoxGeometry,
  InstancedMesh,
  Object3D,
  MeshBasicMaterial,
} from "three";
import { pathToFileURL } from "node:url";

// Offline diagnostic of the fixed scenic-wall dimensions. Distribute
// stations over overlapping display windows. No game object is changed.
function backing(at, length, g, first, last, recess) {
  const { roadWidth: w } = g.attributes;
  const n = w.count / 2 - 1;
  const box = new InstancedMesh(
      new BoxGeometry(),
      new MeshBasicMaterial(),
      4 * (last - first + 1),
    ),
    p = new Object3D();
  box.count = 0;
  box.name = recess ? "proposed-backing" : "original-box";
  for (
    let j = Math.max(0, Math.floor(first / 4) - 4);
    j <= Math.min(length * 0.5, Math.ceil(last / 4) + 4);
    j++
  ) {
    const m = 2 * j,
      i = Math.round((n * m) / length);
    if (!g.userData.under[i]) continue;
    const a = at(m / length),
      d = at((m + 2) / length).sub(a);
    if (d.lengthSq() < 1e-9) continue;
    d.normalize();
    // INTEGRATION.md proposal only. Never run inside the browser.
    const extra = g.attributes.cover?.getX(2 * i) > 0.95 ? recess : 0;
    const x = w.getX(2 * i) * 0.5 + 0.84 + extra;
    p.rotation.set(0, Math.atan2(d.x, d.z), 0, "YXZ");
    const add = (u, v, l, h) => {
      p.position.set(
        a.x + (u * d.z) / 69,
        g.userData.deck(m / length) + v / 69,
        a.z - (u * d.x) / 69,
      );
      p.scale.set(l / 69, h / 69, 2.6 / 69);
      p.updateMatrix();
      box.setMatrixAt(box.count++, p.matrix);
    };
    add(x, 2.4, 0.32, 5.7);
    add(-x, 2.4, 0.32, 5.7);
    add(0, 5.1, 2 * x + 0.32, 0.37);
  }
  return {
    traverseVisible(check) {
      check(box);
    },
  };
}
const target = {};
installSpace(target);
export async function passageSpace(
  c,
  existing = false,
  margin = 0.47,
  recess = 0,
) {
  return inspectCourse(c, async ({ at, length, g, scene, update }) => {
    const road = { at, length, deck: g.userData.deck, t: 0 },
      camera = { position: new Vector3(), userData: { road } };
    const main = scene.children.find((x) => x.geometry === g);
    const roof = {
      traverseVisible(check) {
        for (const x of scene.children)
          if (
            x.visible &&
            (x.name === "road-lining" || x.name === "road-portals")
          )
            check(x);
      },
    };
    const touches = [],
      barriers = [];
    let slices = 0,
      bore = 0,
      contacts = 0,
      overlap = 0,
      triangles = 0,
      steps = 0;
    for (let first = 0; first <= length * 2; first += 960) {
      const last = Math.min(Math.floor(length * 2), first + 959);
      const t = (road.t = ((first + last) * 0.25) / length);
      await update(t);
      scene.updateMatrixWorld(true);
      steps++;
      const result = target.inspectRoadSpace(
        existing ? backing(at, length, g, first, last, recess) : roof,
        main,
        camera,
        [first, last],
        margin,
      );
      slices += result.body;
      bore += result.bore;
      contacts += result.contacts;
      overlap += result.overlap;
      triangles = Math.max(triangles, result.triangles);
      for (const row of result.groups) {
        if (row.body.length)
          touches.push([
            row.name,
            row.body.length,
            row.body[0],
            row.body.at(-1),
          ]);
        if (row.bore.length)
          barriers.push([
            row.name,
            row.bore.length,
            row.bore[0],
            row.bore.at(-1),
          ]);
      }
    }
    return {
      id: c.id,
      recess,
      margin,
      steps,
      slices,
      bore,
      contacts,
      overlap,
      triangles,
      touches,
      barriers,
    };
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of process.env.THROUGH ? throughRoutes() : tunnelRoutes()) {
    if (process.env.COURSES && !process.env.COURSES.split(",").includes(c.id))
      continue;
    console.log(
      JSON.stringify(
        await passageSpace(
          c,
          !!process.env.BACKING,
          process.env.ROAD_ONLY ? 0 : 0.47,
          process.env.RECESS ? 0.46 : 0,
        ),
      ),
    );
  }
}
