// Capture three uncompressed images of the same GPU state without
// advancing time. Slow optical diagnostic, never used in performance runs.
export function installTactile() {
  const variants = new WeakMap();
  function variation(src, mode) {
    let cache = variants.get(src);
    if (!cache) variants.set(src, (cache = new Map()));
    if (cache.has(mode)) return cache.get(mode);
    const m = src.clone(),
      key = src.customProgramCacheKey();
    m.onBeforeRender = src.onBeforeRender;
    m.customProgramCacheKey = () => key + "-tactile-" + mode;
    m.onBeforeCompile = function (shader, ...args) {
      src.onBeforeCompile.call(this, shader, ...args);
      function replace(tag, newCode) {
        if (shader.fragmentShader.split(tag).length !== 2)
          throw Error("tactile shader changed: " + tag);
        shader.fragmentShader = shader.fragmentShader.replace(tag, newCode);
      }
      const dot = "float dotMask=tactileDots(pathUV,pixel);";
      const raw = "smoothstep(.08,.27,length(fract(pathUV*15.)-.5))";
      if (mode === "before") {
        replace(
          dot + "\n       road=vec3(.56,.346,.045)*(1.-.42*dotMask);",
          "road=vec3(.56,.346,.045)*(.58+.42*" + raw + ");",
        );
      }
      if (mode === "select") {
        replace(
          "vec2 pathUV=sweepUV(basis,sweep,station);",
          "vec3 dotInk=vec3(0.);$&",
        );
        replace(
          dot,
          dot + "dotInk=vec3(.58+.42*" + raw + ",1.-.42*dotMask,1.);",
        );
        replace(
          "#include <dithering_fragment>",
          "$&\nif(dotInk.z>.5)gl_FragColor.rgb=dotInk;",
        );
      }
    };
    cache.set(mode, m);
    return m;
  }
  window.roadTactile = (renderer, render, scene, camera, main, row, first) => {
    const gl = renderer.getContext();
    const { position, uv } = main.geometry.attributes;
    const paintRows = [];
    for (let i = 0; i < uv.count; i += 2)
      if (Math.abs(uv.getY(i) - row.metres) < 50)
        paintRows.push({
          i: i / 2,
          values: {
            position: Array.from(position.array.subarray(i * 3, i * 3 + 6)),
          },
        });
    const slab = scene.getObjectByName("road-pavement");
    const objects = slab?.visible ? [main, slab] : [main];
    const src = main.material;
    if (objects.some((m) => m.material !== src))
      throw Error("unexpected pavement material");
    const paintTop = slab?.visible
      ? {
          vertices: Array.from(slab.geometry.attributes.position.array),
          index: Array.from(slab.geometry.index.array),
          matrix: slab.matrixWorld.toArray(),
        }
      : null;
    const map = scene.children.find((o) => o.isDirectionalLight && o.castShadow)
      ?.shadow?.map;
    if (!map) throw Error("No shadow map");
    const shadow = () => {
      const bytes = new Uint8Array(4 * map.width * map.height);
      renderer.readRenderTargetPixels(map, 0, 0, map.width, map.height, bytes);
      return bytes;
    };
    const pose = () => ({
      projection: camera.projectionMatrix.toArray(),
      view: camera.matrixWorldInverse.toArray(),
      viewport: Array.from(gl.getParameter(gl.VIEWPORT)),
      samples: gl.getParameter(gl.SAMPLES),
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      ratio: renderer.getPixelRatio(),
    });
    const states = [pose()];
    const png = () => {
      const data = renderer.domElement.toDataURL("image/png").split(",")[1];
      if (!data || gl.getError() !== gl.NO_ERROR)
        throw Error("WebGL readback failed");
      return data;
    };
    const trial = png(),
      depth = shadow();
    const { autoUpdate, needsUpdate } = renderer.shadowMap,
      setup = scene.onBeforeRender;
    function draw(material) {
      for (const o of objects) o.material = material;
      render(scene, camera);
      states.push(pose());
      return png();
    }
    try {
      scene.onBeforeRender = () => {};
      renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
      if (first && draw(variation(src, "copy")) !== trial)
        throw Error("copy changed image");
      const orig = draw(variation(src, "before"));
      const mark = draw(variation(src, "select"));
      if (first && draw(variation(src, "before")) !== orig)
        throw Error("old shader moved");
      if (draw(src) !== trial) throw Error("restored frame changed");
      const after = shadow();
      if (!after.every((v, k) => v === depth[k] || k % 4 === 3))
        throw Error("depth changed");
      row.tactile = { paintRows, paintTop, orig, trial, mark, states };
    } finally {
      for (const o of objects) o.material = src;
      renderer.shadowMap.autoUpdate = autoUpdate;
      renderer.shadowMap.needsUpdate = needsUpdate;
      scene.onBeforeRender = setup;
    }
  };
}
