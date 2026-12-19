import { direct } from "./transit";
let lines: Parameters<typeof direct>[0] | undefined;
import { Network, type Coord } from "./foot";
let loaded: Network | undefined,
  region = -1;
self.onmessage = async ({
  data,
}: {
  data: {
    from: Coord;
    to: Coord;
    area: number;
    ticket: number;
    bus?: boolean;
    car?: boolean;
  };
}) => {
  const { from, to, area, ticket } = data;
  try {
    if (!loaded || area !== region) {
      const r = await fetch(
        new URL(
          (data.car ? "./car-" : "./foot-") + area + ".bin",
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
    if (data.bus) {
      lines ??= await (
        await fetch(
          new URL(
            "./bus.json",
            self.location.href.replace(/assets\/[^/]*$/, ""),
          ),
        )
      ).json();
      self.postMessage({ ticket, trip: direct(lines!, loaded, from, to) });
      return;
    }
    self.postMessage({ ticket, route: loaded.route(from, to) });
  } catch {
    self.postMessage({ ticket, error: true });
  }
};
