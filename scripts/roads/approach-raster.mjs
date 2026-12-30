// CPU depth diagnostic in the touring camera. Include streetGrid, visible
// non-instanced structure geometry, ground-level arms and road triangles.
// Do not infer a screenshot pixel count: cars, plants, buildings and
// material alpha outside the ribbon are not simulated here.
import { PerspectiveCamera, MathUtils, Mesh } from "three";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { raster } from "./slab-depth.mjs";
import { streetGrid } from "../../drive/verge.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
import { approachRoutes } from "./approach-routes.mjs";

function eyeAt(ctx, s, p) {
  const { g, at, size, length, c } = ctx;
  const t = s / length;
  const { offsetM, position } = g.attributes;
  const n = position.count / 2 - 1;
  function lerp(v, field, method) {
    const i = MathUtils.clamp(v, 0, 1) * n;
    return MathUtils.lerp(
      field[method](Math.floor(i) * 2),
      field[method](Math.ceil(i) * 2),
      i % 1,
    );
  }
  const side = lerp(t, offsetM, "getX");
  const roadAt = (u) => lerp(u, position, "getY");
  const look = 0.095 / (size || 1);
  const dir = at(t + look)
    .sub(at(t - look * 0.55))
    .normalize();
  const pos = at(t).sub(p).multiplyScalar(69);
  pos.x += dir.z * side;
  pos.z -= dir.x * side;
  const eye = c.mode === "walk" ? 0.024 : 0.021;
  const ground = roadAt(t),
    rise = roadAt(t + 0.23 / (size || 1)) - ground;
  pos.y = (ground + eye) * 69;
  const grade = Math.atan2(
    MathUtils.clamp(rise, -0.045, 0.045) - eye - 0.009,
    0.23,
  );
  const heading = Math.atan2(-dir.x, -dir.z);
  const cam = new PerspectiveCamera(62, 16 / 9, 0.015, 600);
  cam.position.copy(pos);
  cam.rotation.set(grade + 0.041, heading, 0, "YXZ");
  cam.updateMatrixWorld();
  return { cam, pos, dir };
}

const courses = approachRoutes();
const mm = (x) => (x == null ? null : +x.toFixed(3));
const size = +(process.env.H ?? 450),
  w = (size * 16) / 9,
  h = size;
if (w !== Math.floor(w)) throw Error("16:9");
const scale = 2 ** 24 - 1;
const sites = [
  [[305], [309], [319], [327], [337], [341]],
  [[295], [305], [309], [313], [323], [333]],
  [[397], [407], [417], [427], [437], [449], [459], [511, 155.8, -15.5]],
];
for (const [idx, c] of courses.entries()) {
  await inspectCourse(
    c,
    async (ctx) => {
      const { g, at, length, update, scene, height } = ctx;
      const frames = sites[idx];
      for (let s = 45; s < frames[0][0]; s += 90) await update(s / length);
      for (const [s, yaw, pitch] of frames) {
        const t = s / length,
          p = at(t);
        await update(t);
        const { cam: base, pos } = eyeAt(ctx, s, p);
        const cam = new PerspectiveCamera(62, 16 / 9, 0.002, 12);
        cam.rotation.copy(base.rotation);
        if (yaw) cam.rotation.y += (yaw * Math.PI) / 180;
        if (pitch) cam.rotation.x = (pitch * Math.PI) / 180;
        cam.position
          .copy(pos)
          .multiplyScalar(1 / 69)
          .add(p);
        cam.updateMatrixWorld();
        const mx = Math.round(p.x / 2) * 2,
          mz = Math.round(p.z / 2) * 2;
        const cover = new Uint32Array(w * h).fill(scale);

        const mask = (o) => {
          const z = raster(o, cam, w, h, 0, 0, false).actual;
          for (let i = 0; i < z.length; i++)
            if (z[i] < cover[i]) cover[i] = z[i];
        };
        for (let x = Math.floor((p.x - 3) / 128) * 128; x < p.x + 3; x += 128)
          for (
            let z = Math.floor((p.z - 3) / 128) * 128;
            z < p.z + 3;
            z += 128
          ) {
            const grid = streetGrid(x, z, mx, mz, height, {
              at,
              deck: g.userData.deck,
              t,
              length,
            });
            const tile = new Mesh(grid);
            tile.position.set(x, 0, z);
            mask(tile);
            tile.geometry.dispose();
            tile.material.dispose();
          }
        const id = "road-details";
        const details = scene.getObjectByName(id);
        for (const o of scene.children) {
          if (
            o.geometry === g ||
            o.geometry?.attributes?.carriage ||
            o === details ||
            !o.visible ||
            o.isInstancedMesh ||
            !o.geometry?.attributes?.position
          )
            continue;
          mask(o);
        }
        const earth = cover.slice();
        if (details?.visible) mask(details);
        const ribbon = scene.children.find((o) => o.geometry === g),
          branch = scene.children.find((o) => o.geometry?.attributes?.carriage);
        const visible = ribbonFilter(g);
        const run = (o, filter) => {
          const gg = o.geometry,
            {
              index,
              attributes: { position: pos },
            } = gg;
          const faces = new Int32Array(w * h),
            d = raster(
              o,
              cam,
              w,
              h,
              0,
              0,
              false,
              faces,
              filter ? (i, a, b, c, u, v, w) => filter(a, b, c, u, v, w) : null,
            ).actual;
          const sides = new Int8Array(index.count),
            n = pos.count / 2 - 1;
          const classify = (k) => {
            const a = index.getX(k),
              b = index.getX(k + 1),
              c = index.getX(k + 2);
            const dx = pos.getX(b) - pos.getX(a),
              dz = pos.getZ(b) - pos.getZ(a);
            const u = pos.getX(c) - pos.getX(a),
              v = pos.getZ(c) - pos.getZ(a);
            sides[k] = Math.sign(u * dz - dx * v);
          };
          if (filter) {
            for (let k = 0; k < index.count; k += 3) {
              const q = index.getX(k) >> 1;
              if (g.userData.under[q] || g.userData.tags[q] & BRIDGE) continue;
              classify(k);
            }
          } else
            for (const { e, first, last } of gg.userData.arms) {
              if (e.structure || e.bits & BRIDGE || e.detail?.layer) continue;
              for (let k = first; k < last; k += 3) classify(k);
            }
          return { d, faces, sides };
        };
        const a = run(ribbon, visible),
          b = run(branch);
        const metres = (d) =>
          (69 * cam.near * cam.far) /
          (cam.far - (d * (cam.far - cam.near)) / scale);
        const report = (a, b) => {
          let total = 0,
            below = 0,
            open = 0,
            box,
            near = Infinity,
            far = 0;
          const under = new Set();
          for (let i = 0; i < w * h; i++) {
            if (!a.faces[i] || a.d[i] > b.d[i] || a.d[i] > earth[i]) continue;
            const z = metres(a.d[i]);
            if (z > 165) continue;
            const side = a.sides[Math.abs(a.faces[i]) - 1];
            if (!side) continue;
            total++;
            if (a.faces[i] * side > 0) continue;
            below++;
            if (cover[i] < a.d[i]) continue;
            open++;
            near = Math.min(near, z);
            far = Math.max(far, z);
            const x = i % w,
              y = (i / w) | 0;
            box ??= [w, h, 0, 0];
            box = [
              Math.min(box[0], x),
              Math.min(box[1], y),
              Math.max(box[2], x),
              Math.max(box[3], y),
            ];
            under.add(Math.abs(a.faces[i]) - 1);
          }
          return {
            total,
            below,
            open,
            box,
            near: mm(near),
            far: mm(far),
            faces: [...under].slice(0, 8),
          };
        };
        console.log(
          JSON.stringify({
            id: c.id,
            s,
            mode: c.mode,
            w,
            h,
            yaw,
            pitch,
            camera: cam.position.toArray(),
            euler: cam.rotation.toArray(),
            ribbon: report(a, b),
            branch: report(b, a),
          }),
        );
      }
    },
    { trackArms: true },
  );
}
