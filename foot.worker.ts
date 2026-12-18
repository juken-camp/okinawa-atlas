import { Network, type Coord } from "./foot";
let loaded: Network | undefined,
  region = -1;
self.onmessage = async ({
  data,
}: {
  data: { from: Coord; to: Coord; area: number; ticket: number };
}) => {
  const { from, to, area, ticket } = data;
  try {
    if (!loaded || area !== region) {
      const r = await fetch(
        new URL(
          "./foot-" + area + ".bin",
          self.location.href.replace(/assets\/[^/]*$/, ""),
        ),
      );
      if (!r.ok || !r.body) throw Error();
      loaded = new Network(
        await new Response(
          r.body.pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer(),
      );
      region = area;
    }
    self.postMessage({ ticket, route: loaded.route(from, to) });
  } catch {
    self.postMessage({ ticket, error: true });
  }
};
