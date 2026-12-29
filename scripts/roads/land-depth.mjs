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
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { streetGrid } from "../../drive/verge.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
import { raster } from "./slab-depth.mjs";
const scale = 2 ** 24 - 1;
export function landDepth(
  { scene, at, length, g, height },
  pose,
  underRim = !!process.env.UNDER_RIM,
) {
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
  const add = (out, mesh, front = true) => {
    const m = mesh.material;
    const view = raster(
      mesh,
      cam,
      w,
      h,
      m.polygonOffset ? m.polygonOffsetFactor : 0,
      m.polygonOffset ? m.polygonOffsetUnits : 0,
      front,
    ).biased;
    for (let i = 0; i < out.length; i++) out[i] = Math.min(out[i], view[i]);
    return view;
  };
  let count = 0,
    passes = 0,
    triangles = 0,
    submitted = 0,
    checked = 0,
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
        // Match the ordering of the renderer. Waiting until raster()
        // would leave a newly positioned tile at the world origin for
        // its onBeforeRender frustum tests.
        tile.updateMatrixWorld(true);
        tile.onBeforeRender(...args);
        const indices = Math.min(geo.drawRange.count, geo.index.count);
        submitted += indices / 3;
        const depth = add(plot, tile);
        if (tile.material.depthWrite) {
          passes++;
          for (let i = 0; i < mask.length; i++)
            mask[i] = Math.min(mask[i], depth[i]);
        }
        tile.onAfterRender(...args);
        if (tile.material.depthWrite) throw Error("depth state leaked");
        terrain += geo.index.count / 3;
        if (indices !== geo.index.count) {
          const complete = raster(tile, cam, w, h, 0, 0, true).biased;
          for (let i = 0; i < complete.length; i++) {
            if (depth[i] !== complete[i])
              throw Error("lost terrain depth at pixel " + i);
          }
          checked += complete.length;
        }
      }
    const side = scene.children.find((o) => o.geometry?.attributes.carriage);
    const m = side.material;
    const faces = underRim ? new Int32Array(w * h) : undefined;
    const asphalt = raster(
      side,
      cam,
      w,
      h,
      m.polygonOffsetFactor,
      m.polygonOffsetUnits,
      false,
      faces,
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
    let underside;
    if (faces) {
      // Only ordinary ground-level branch ribbons can use this remedy.
      // Count the nearest faces seen from below. Reversed winding is
      // independent of the eye: compare the signs in XZ and screen XY.
      const {
        index,
        attributes: { position: p },
        userData: { arms },
      } = side.geometry;
      if (!arms) throw Error("Use trackArms");
      const top = new Int8Array(index.count);
      for (const { e, first, last } of arms) {
        if (e.structure || e.bits & BRIDGE || e.detail?.layer) continue;
        for (let k = first; k < last; k += 3) {
          const a = index.getX(k),
            b = index.getX(k + 1),
            c = index.getX(k + 2);
          const dx = p.getX(b) - p.getX(a),
            dz = p.getZ(b) - p.getZ(a);
          const u = p.getX(c) - p.getX(a),
            v = p.getZ(c) - p.getZ(a);
          top[k] = Math.sign(u * dz - dx * v);
        }
      }
      const enclosure = mask.slice();
      for (const name of ["road-lining", "road-portals"]) {
        const part = scene.getObjectByName(name);
        if (part?.visible && part.geometry.index) add(enclosure, part, false);
      }
      const cover = enclosure.slice();
      for (const name of ["road-details", "road-steel"]) {
        const part = scene.getObjectByName(name);
        if (part?.visible) add(cover, part, false);
      }
      let samples = 0,
        raw = 0,
        open = 0;
      let box;
      const candidates = new Set();
      for (let i = 0; i < faces.length; i++) {
        const face = faces[i];
        if (!face || asphalt[i] > enclosure[i] || metres(asphalt[i]) > 120)
          continue;
        const side = top[Math.abs(face) - 1];
        if (!side) continue;
        samples++;
        if (side * face > 0) continue;
        raw++;
        if (cover[i] < asphalt[i]) continue;
        open++;
        candidates.add(i);
        const x = i % w,
          y = (i / w) | 0;
        box ??= [w, h, 0, 0];
        box = [
          Math.min(box[0], x),
          Math.min(box[1], y),
          Math.max(box[2], x),
          Math.max(box[3], y),
        ];
      }
      // Keep "open" as an upper bound, even when a nearer section of
      // the route itself hides the rim after applying the shoulder cut.
      let behindRibbon = 0;
      if (open) {
        const ribbon = scene.children.find((o) => o.geometry === g);
        const visible = ribbonFilter(g);
        const route = raster(
          ribbon,
          cam,
          w,
          h,
          0,
          0,
          false,
          undefined,
          (i, a, b, c, u, v, w) =>
            candidates.has(i) && visible(a, b, c, u, v, w),
        ).actual;
        for (const i of candidates) if (route[i] < asphalt[i]) behindRibbon++;
      }
      underside = { samples, raw, open, behindRibbon, box };
    }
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
      underside,
      clipped,
      ties,
      count,
      triangles,
      passes,
      terrain,
      submitted,
      checked,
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
    await inspectCourse(
      { ...c, metres: pose.metres },
      async (ctx) => {
        for (const id of (
          process.env.VIEWS ??
          process.env.VIEW ??
          "right"
        ).split(",")) {
          const movie = id.startsWith("frame-");
          const s = movie ? stats.rows[Number(id.slice(6))] : stats.views[id];
          if (!s) throw Error("Unknown view " + id);
          await ctx.update(s.metres / ctx.length);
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
      },
      { trackArms: !!process.env.UNDER_RIM },
    );
  }
}
