// Start only the two nearest survey requests, alongside the base map.
// These promises don't touch a texture, the active tile set or the loading
// screen. The caller can abandon a speculative request before it is used.
export function requestGround(key: string, regional: boolean) {
  const controller = new AbortController();
  const { signal } = controller;
  let decoding: HTMLImageElement | undefined;
  const cover = async () => {
    const file = await fetch("./land/" + key + ".bin", { signal });
    if (signal.aborted || !file.ok || !file.body) return;
    const raw = file.body.pipeThrough(new DecompressionStream("gzip"), {
      signal,
    });
    const bytes = await new Response(raw).arrayBuffer();
    if (!signal.aborted) return new Uint8Array(bytes);
  };
  const photo = async () => {
    if (!regional) return;
    const atlas = (decoding = new Image());
    try {
      atlas.src = "./ground-colour/" + key + ".webp";
      await atlas.decode();
      if (
        !signal.aborted &&
        atlas.naturalWidth === 1024 &&
        atlas.naturalHeight === 1024
      )
        return atlas;
    } finally {
      decoding = undefined;
    }
  };
  return {
    cover: cover().catch(() => undefined),
    photo: photo().catch(() => undefined),
    cancel() {
      if (signal.aborted) return;
      controller.abort();
      decoding?.removeAttribute("src");
    },
  };
}
