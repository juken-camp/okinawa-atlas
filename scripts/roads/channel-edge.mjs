// Side rays through the actual raised mesh. Keep both lateral origins
// attached to the finished shoulder, including a reversed, skewed join.
import { pathToFileURL } from "node:url";
import { Raycaster, Vector3 } from "three";
import { inspectCourse } from "./geometry.mjs";
import { channelRoutes } from "./channel-routes.mjs";

export function channelEdge(batch, steel) {
  const strips = batch.userData.channelRows ?? [];
  const r = {
    spans: strips.length,
    n: 0,
    lip: 0,
    low: 0,
    high: 0,
    open: 0,
    over: 0,
    intrusion: 0,
    unsupported: 0,
  };
  if (!strips.length) return r;
  steel.updateMatrixWorld();
  const probe = new Raycaster(),
    hits = [];
  const down = new Vector3(0, -1, 0);
  const v = batch.attributes.position;
  const edge = (s, i) =>
    new Vector3().fromBufferAttribute(v, s < 0 ? ~s + 1 - i : s + i);
  for (const strip of strips) {
    for (let j = 1; j < strip.length; j++)
      for (const side of [0, 1]) {
        const a = strip[j - 1],
          b = strip[j];
        for (const f of [0.11, 0.31, 0.51, 0.71, 0.91]) {
          const p = edge(a, side).lerp(edge(b, side), f);
          const d = edge(a, 1 - side)
            .lerp(edge(b, 1 - side), f)
            .sub(p);
          d.y = 0;
          d.normalize();
          function hit(h) {
            const eye = p.clone().addScaledVector(d, -0.38 / 69);
            eye.y += h / 69;
            probe.set(eye, d);
            probe.far = 0.63 / 69;
            hits.length = 0;
            return (
              steel.visible &&
              probe.intersectObject(steel, false, hits).length > 0
            );
          }
          r.n++;
          if (hit(0.124)) r.lip++;
          if (hit(0.537)) r.low++;
          if (hit(0.959)) r.high++;
          if (!hit(0.737)) r.open++;
          if (hit(1.22)) r.over++;
          // Ten centimetres inside the asphalt, a downward ray should
          // hit the soffit below the road, never the kerb or a post.
          const eye = p.clone().addScaledVector(d, 0.1 / 69);
          eye.y += 1.2 / 69;
          probe.set(eye, down);
          probe.far = 1.47 / 69;
          hits.length = 0;
          const nearest =
            steel.visible && probe.intersectObject(steel, false, hits)[0];
          if (!nearest) r.unsupported++;
          else if (nearest.distance * 69 < 1.197) r.intrusion++;
        }
      }
  }
  return r;
}
export async function channelEdgeReport(c, offline = []) {
  return inspectCourse(
    c,
    async (ctx) => {
      await ctx.update(ctx.t);
      const steel = ctx.scene.getObjectByName("road-steel");
      const batch = ctx.scene.children.find(
        (o) => o.geometry?.attributes?.carriage,
      ).geometry;
      return {
        id: c.id,
        m: c.metres,
        ...channelEdge(batch, steel),
        triangles: steel.geometry.index.count / 3,
      };
    },
    { offline },
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const ids = process.env.COURSES?.split(",");
  for (const c of channelRoutes())
    if (!ids || ids.includes(c.id))
      console.log(JSON.stringify(await channelEdgeReport(c)));
}
