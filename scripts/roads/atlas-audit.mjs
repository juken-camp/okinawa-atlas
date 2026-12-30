// Optional WebGL2 allocation trace for the 768×768 ground atlas and its
// 384×384×4 equivalent. Do not use instrumented frames in timings.
// No texture contents are read. The estimate excludes driver overhead.
export function installAtlasAudit() {
  if (window === parent) return;
  const GL = WebGL2RenderingContext.prototype;
  const textures = [],
    programs = [],
    locations = new WeakSet(),
    live = new WeakMap(),
    contexts = new Set();
  function wrap(name, fn) {
    const native = GL[name];
    GL[name] = function (...args) {
      const result = native.apply(this, args);
      fn(this, ...args);
      return result;
    };
  }
  function storage(gl, target, levels, format, width, height, depth = 1) {
    const array = target === gl.TEXTURE_2D_ARRAY;
    if (
      (!array && target !== gl.TEXTURE_2D) ||
      width !== height ||
      (array ? width !== 384 || depth !== 4 : width !== 768)
    )
      return;
    // texStorage* takes GLsizei. The raw Three.js argument may include
    // the fractional part of log2(width) for non-power-of-two atlases.
    levels = Math.trunc(levels);
    const bytes = Array.from(
      { length: levels },
      (_, k) => Math.max(1, width >> k) ** 2 * depth * 4,
    ).reduce((a, b) => a + b);
    const record = {
      width,
      height,
      depth,
      levels,
      format,
      rgbaBytes:
        format === gl.SRGB8_ALPHA8 || format === gl.RGBA8 ? bytes : null,
      deleted: false,
    };
    const handle = gl.getParameter(
      array ? gl.TEXTURE_BINDING_2D_ARRAY : gl.TEXTURE_BINDING_2D,
    );
    if (handle) live.set(handle, record);
    textures.push(record);
    contexts.add(gl);
  }
  wrap("texStorage2D", storage);
  wrap("texStorage3D", storage);
  wrap("deleteTexture", (_, texture) => {
    const record = live.get(texture);
    if (record) record.deleted = true;
  });
  wrap("useProgram", (gl, program) => {
    if (!program || locations.has(program)) return;
    locations.add(program);
    const n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    const samplers = [];
    for (let i = 0; i < n; i++) {
      const item = gl.getActiveUniform(program, i);
      if (item && /^soil(Colour|Normal)(Layers)?$/.test(item.name))
        samplers.push([item.name, item.type]);
    }
    if (samplers.length) {
      programs.push(samplers);
      contexts.add(gl);
    }
  });
  window.roadAtlases = () => ({
    textures,
    programs,
    errors: [...contexts].map((gl) => gl.getError()).filter(Boolean),
  });
}
