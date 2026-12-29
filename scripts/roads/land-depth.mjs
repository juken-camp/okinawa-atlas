// 24-bit projection for the real oblique camera and the final ground cut.
// Only compare two layers here. Buildings, vehicles, sky, bridge steel,
// active road, vegetation, fog and alpha may cover additional fragments.
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import {
  Mesh,
  PerspectiveCamera,
  MeshStandardMaterial,
  PlaneGeometry,
} from "three";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { streetGrid } from "../../drive/verge.ts";
import { raster } from "./slab-depth.mjs";
const scale = 2 ** 24 - 1;
export function landDepth({ scene, at, length, g, height }, pose) {
  const { deck } = g.userData,
    t = pose.metres / length;
  const [w, h] = pose.buffer;
  const cam = new PerspectiveCamera(pose.fov, w / h, 0.002, 12);
  cam.position.fromArray(pose.camera);
  cam.rotation.set(...pose.euler, "YXZ");
  cam.updateMatrixWorld();
  const center = pose.gridEye ?? pose.camera;
  const cx = Math.round(center[0] / 2) * 2,
    cz = Math.round(center[2] / 2) * 2;
  const grids = [];
  const plot = new Uint32Array(w * h).fill(scale);
  const mask = plot.slice();
  const add = (out, mesh) => {
    const m = mesh.material;
    const view = raster(
      mesh,
      cam,
      w,
      h,
      m.polygonOffset ? m.polygonOffsetFactor : 0,
      m.polygonOffset ? m.polygonOffsetUnits : 0,
      true,
    ).biased;
    for (let i = 0; i < out.length; i++) out[i] = Math.min(out[i], view[i]);
    return view;
  };
  let count = 0,
    passes = 0,
    triangles = 0,
    terrain = 0;
  try {
    for (let x = 128 * Math.floor((cx - 10) / 128); x <= cx + 10; x += 128)
      for (let z = 128 * Math.floor((cz - 10) / 128); z <= cz + 10; z += 128) {
        const tile = new Mesh(
          new PlaneGeometry(128, 128),
          new MeshStandardMaterial({ transparent: true, depthWrite: false }),
        );
        tile.position.set(x, 0, z);
        tile.renderOrder = -3;
        grids.push(tile);
        scene.add(tile);
        const leg = { at, length, t, deck };
        cam.userData.road = leg;
        const geo = streetGrid(x, z, cx, cz, height, leg);
        tile.geometry.dispose();
        tile.geometry = geo;
        const args = [null, scene, cam, geo, tile.material, null];
        tile.onBeforeRender(...args);
        const depth = add(plot, tile);
        if (tile.material.depthWrite) {
          passes++;
          for (let i = 0; i < mask.length; i++)
            mask[i] = Math.min(mask[i], depth[i]);
        }
        tile.onAfterRender(...args);
        if (tile.material.depthWrite) throw Error("depth state leaked");
        terrain += geo.index.count / 3;
      }
    const side = scene.children.find((o) => o.geometry?.attributes.carriage);
    const m = side.material;
    const asphalt = raster(
      side,
      cam,
      w,
      h,
      m.polygonOffsetFactor,
      m.polygonOffsetUnits,
    ).biased;
    scene.updateMatrixWorld();
    scene.traverseVisible((o) => {
      if (o.name !== "road-land-depth") return;
      count++;
      triangles +=
        Math.min(o.geometry.index.count, o.geometry.drawRange.count) / 3;
      add(mask, o);
    });
    const metres = (d) =>
      (69 * cam.near * cam.far) /
      (cam.far - (d / scale) * (cam.far - cam.near));
    let pixels = 0,
      behind = 0,
      through = 0,
      clipped = 0,
      ties = 0,
      example = null,
      max = 0;
    for (let i = 0; i < asphalt.length; i++) {
      if (asphalt[i] >= scale) continue;
      const distance = metres(asphalt[i]);
      if (distance > 300) continue;
      pixels++;
      const earth = metres(plot[i]);
      const gap = distance - earth;
      const hidden = mask[i] < asphalt[i];
      if (gap >= 1) {
        behind++;
        if (!hidden) {
          through++;
          if (gap > max) {
            max = gap;
            example = [
              i % w,
              Math.floor(i / w),
              +earth.toFixed(2),
              +distance.toFixed(2),
            ];
          }
        }
      } else if (hidden) {
        if (gap <= 0) clipped++;
        else ties++;
      }
    }
    return {
      pixels,
      behind,
      through,
      clipped,
      ties,
      count,
      triangles,
      passes,
      terrain,
      example,
    };
  } finally {
    for (const tile of grids) {
      tile.geometry.dispose();
      tile.removeFromParent();
      tile.material.dispose();
    }
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    const stats = JSON.parse(
      readFileSync(process.argv[2] + "/" + c.id + "/stats.json"),
    );
    const pose = stats.views[process.env.VIEW ?? "right"];
    await inspectCourse({ ...c, metres: pose.metres }, async (ctx) => {
      await ctx.update(pose.metres / ctx.length);
      for (const id of (process.env.VIEWS ?? process.env.VIEW ?? "right").split(
        ",",
      )) {
        const s = stats.views[id];
        if (Math.abs(s.metres - pose.metres) > 0.001)
          throw Error("different station");
        console.log(
          JSON.stringify({
            course: c.id,
            m: s.metres,
            view: id,
            ...landDepth(ctx, {
              ...s,
              gridEye: id === "flank" ? stats.views.clear.camera : s.camera,
            }),
          }),
        );
      }
    });
  }
}
