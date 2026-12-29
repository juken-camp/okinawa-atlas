type Height = (x: number, z: number) => number;

// Only the function shared by the host for this visit owns this field.
// Never raise just the surface underneath independently placed objects.
const fields = new WeakMap<Height, { base: Height; rise: Height }>();

export function withEarthwork(base: Height, pages: readonly Height[]): Height {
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
  fields.set(adjusted, { base, rise });
  return adjusted;
}

export function earthworkFor(height: Height) {
  return fields.get(height);
}
