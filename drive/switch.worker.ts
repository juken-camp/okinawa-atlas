import { Network } from "../foot.ts";
import type { Request } from "./state.ts";

// Always route on the selected graph. A gap in a car route must never
// be filled from the pedestrian graph or joined across the sea.
self.onmessage = async ({ data }: { data: Request }) => {
  try {
    const { area, car, from, to, noSteps } = data;
    if (!Number.isInteger(area) || area < 0 || area > 3) throw Error("area");
    const path = (car ? "car-" : "walk-") + area + ".bin";
    const url = new URL(
      path,
      self.location.href.replace(/(?:assets|drive)\/[^/]*$/, ""),
    );
    const file = await fetch(url);
    if (!file.ok || !file.body) throw Error("road file");
    const body = new Response(
      file.body.pipeThrough(new DecompressionStream("gzip")),
    );
    const graph = new Network(await body.arrayBuffer(), car ? "car" : "walk");
    const route = graph.route(from, to, !car && noSteps === true);
    self.postMessage({ route });
  } catch {
    self.postMessage({ error: true });
  }
};
