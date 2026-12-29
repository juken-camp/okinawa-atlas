type Height = (x: number, z: number) => number;

// A terrain page can carry the b2 profile it was made from. A lane
// page must still pass the ordinary digest and row checks at use time.
export type EarthworkPage = Height & {
  profile?: { id: string; packet: unknown[] };
};

// Only the function shared by the host for this visit owns this field.
// Never raise just the surface underneath independently placed objects.
const fields = new WeakMap<
  Height,
  { base: Height; rise: Height; profiles: Map<string, unknown[]> }
>();

export function withEarthwork(
  base: Height,
  pages: readonly EarthworkPage[],
): Height {
  if (!pages.length) return base;
  const rise: Height =
    pages.length === 1
      ? pages[0]
      : (x, z) => {
          let delta = 0;
          for (const page of pages) delta = Math.max(delta, page(x, z));
          return delta;
        };
  const adjusted: Height = (x, z) => base(x, z) + rise(x, z);
  const profiles = new Map<string, unknown[]>();
  for (const { profile } of pages)
    if (profile) profiles.set(profile.id, profile.packet);
  fields.set(adjusted, { base, rise, profiles });
  return adjusted;
}

export function earthworkFor(height: Height) {
  return fields.get(height);
}
