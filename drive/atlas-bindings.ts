import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  type DataArrayTexture,
} from "three";

// WebGL textures cannot change target once bound. Preserve the original
// flat 2×2 atlas interface for materials compiled with sampler2D. New
// materials share the slice array. Never fetch or decode a second image.
const views = new WeakMap<DataArrayTexture, { readonly value: DataTexture }>();

export function flatUniform(array: DataArrayTexture) {
  const found = views.get(array);
  if (found) return found;
  let view: DataTexture | undefined;
  let source: ArrayBufferView | undefined;
  // Three reads .value only for uniforms that survived linking. With the
  // current standalone host the additional CPU/GPU pixel cost is zero.
  const binding = {
    get value() {
      const { data, width, height, depth } = array.image;
      if (view && source === data) return view;
      if (
        !(data instanceof Uint8Array) ||
        depth !== 4 ||
        width !== height ||
        width < 1 ||
        data.length !== width * height * 16
      )
        throw new Error("Invalid ground layers");
      const pixels = new Uint8Array(data.length);
      const stride = width * 4;
      // The four slices are already bottom-left first. Interleave pairs
      // of rows, including the one-pixel stand-ins before decoding.
      for (let y = 0; y < 2 * height; y++) {
        const left = (y + (y >= height ? height : 0)) * stride;
        const right = left + height * stride;
        pixels.set(data.subarray(left, left + stride), y * 2 * stride);
        pixels.set(data.subarray(right, right + stride), (2 * y + 1) * stride);
      }
      if (!view) {
        view = new DataTexture(pixels, 2 * width, 2 * height);
        view.minFilter = LinearMipmapLinearFilter;
        view.magFilter = LinearFilter;
        view.anisotropy = array.anisotropy;
        view.generateMipmaps = true;
        view.colorSpace = array.colorSpace;
      } else {
        // The decoded image replaced the placeholder. Release the old
        // storage before allocating mip levels at the larger dimensions.
        view.dispose();
        view.image = { data: pixels, width: 2 * width, height: 2 * height };
      }
      source = data;
      view.needsUpdate = true;
      return view;
    },
  };
  views.set(array, binding);
  return binding;
}

export function soilBindings(
  colour: DataArrayTexture,
  normal: DataArrayTexture,
) {
  return {
    soilColourLayers: { value: colour },
    soilNormalLayers: { value: normal },
    soilColour: flatUniform(colour),
    soilNormal: flatUniform(normal),
  };
}

// Only shaders that opt into the array snippets get these aliases. Their
// existing soilSample calls don't need to know about the flat view.
export const soilAliases = `
#define soilColour soilColourLayers
#define soilNormal soilNormalLayers
`;
