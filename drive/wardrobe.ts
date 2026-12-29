// A complete 777 m loop has 35 groups of four. The two directions on
// each side use disjoint silhouettes and swatches so people crossing
// paths can never be the same person. Choose once, not at cull time.
const cotton = [
  0xb55640, 0x314762, 0xeee8d9, 0x708d78, 0x8bb9c6, 0x443b46, 0xdcb38c,
  0xf1f0ed, 0x4a635e, 0x7687a3, 0xa64654, 0xdbd5c8, 0x263642, 0x7d958e,
  0xf6efe2, 0x5286b2, 0xac9271, 0x463f65, 0x3b5568, 0xd5c7b3, 0xc9dfe2,
  0xb5756b, 0x234941, 0xebe3d3, 0x424853, 0xcc9063, 0xbdd0df, 0x725359,
  0x55777e, 0xe7e5ed, 0x738762, 0x37363c, 0xc6bfc1, 0x6f8ca1, 0xf6f2ed,
  0x17426b,
];
const hops = [5, 7, 11, 13]; // coprime to eighteen

export function outfit(style: number, i: number) {
  const lane = i & 3,
    group = i >>> 2;
  // A pair of successive walkers always has two distinct builds.
  // Change the order locally rather than assigning a sex to a lane.
  const pair = (lane ^ (lane >>> 1) ^ style) & 1;
  const half = group >>> 1;
  const roll = Math.imul((style << 8) ^ (half * 4 + lane), 0x45d9f3b);
  const shape = (group ^ (roll >>> 18)) & 1;
  const model = pair * 2 + shape;
  // A silhouette visits each of the eighteen colours once before it
  // can repeat. Scrubbing, pausing and entering another tile are stable.
  const deck = ((lane >>> 1) ^ (style >>> 3)) & 1;
  const hop = hops[(style >>> 4) & 3];
  const dye = ((style >>> 6) + half * hop + shape * 9 + pair * 4) % 18;
  return { model, shirt: cotton[deck * 18 + dye] };
}
