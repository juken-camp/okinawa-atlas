// Optional accounting. Capture the actual submissions, including the
// second pass for shadows. Do not use these frames in frame-time tables.
export function installCosts() {
  if (window === parent) return;
  window.roadCosts = (renderer, state) => {
    const gl = renderer.getContext();
    const bound = new WeakMap();
    const sizes = {
      textures: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      attributes: gl.getParameter(gl.MAX_VERTEX_ATTRIBS),
      varying: gl.getParameter(gl.MAX_VARYING_VECTORS),
    };
    const samplers = new Set([
      gl.SAMPLER_2D,
      gl.SAMPLER_CUBE,
      gl.SAMPLER_2D_SHADOW,
      gl.SAMPLER_3D,
      gl.SAMPLER_2D_ARRAY,
      gl.SAMPLER_2D_ARRAY_SHADOW,
      gl.SAMPLER_CUBE_SHADOW,
      gl.INT_SAMPLER_2D,
      gl.UNSIGNED_INT_SAMPLER_2D,
    ]);
    function resources(mat) {
      const shader = renderer.properties.get(mat).currentProgram?.program;
      if (!shader) return {};
      if (bound.has(shader)) return bound.get(shader);
      const n = gl.getProgramParameter(shader, gl.ACTIVE_UNIFORMS);
      let textures = 0;
      for (let i = 0; i < n; i++) {
        const item = gl.getActiveUniform(shader, i);
        if (samplers.has(item.type)) textures += item.size;
      }
      const result = {
        attributes: gl.getProgramParameter(shader, gl.ACTIVE_ATTRIBUTES),
        textures,
      };
      bound.set(shader, result);
      return result;
    }
    const original = renderer.renderBufferDirect.bind(renderer);
    renderer.renderBufferDirect = function (...args) {
      if (!state.steps) return original(...args);
      const [, , g, m, object] = args;
      const count = renderer.info.render;
      const tris = count.triangles,
        calls = count.calls;
      original(...args);
      const details = (state.budget ??= { sizes, draws: [] });
      const a = g.attributes;
      const kind = a.roadWidth
        ? "ribbon"
        : a.carriage
          ? "arms"
          : object.userData.walkWalls
            ? "built"
            : g.type === "PlaneGeometry"
              ? "plane"
              : g.type === "BufferGeometry"
                ? "geometry"
                : g.type;
      details.draws.push({
        kind,
        order: object.renderOrder,
        shape: Object.keys(a).join("+"),
        shader: m.type,
        source: m.map?.image?.src?.split("/").at(-1),
        shadows: !!m.isMeshDepthMaterial || !!m.isMeshDistanceMaterial,
        calls: count.calls - calls,
        triangles: count.triangles - tris,
        ...resources(m),
      });
    };
  };
}
