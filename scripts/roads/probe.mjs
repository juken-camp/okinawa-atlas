// Test-only adapter. Observe the real renderer using Three's DevTools events.
// All rendering, scene updates, seeking and material selection stay in the player.
export function installProbe(seed) {
  if (window === parent) return;
  const state = (window.roadProbe = {
    count: 0,
    rows: [],
    images: [],
    steps: 0,
  });
  Math.random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let started, previousStamp, clock, advancedRow = -1;
  const raf = requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) =>
    raf((stamp) => {
      // Use one timestamp per animation frame. Fixed deltas are enabled only
      // for the short moving sequence, never during first paint or stationary views.
      if (previousStamp !== stamp) {
        previousStamp = stamp;
        // A busy compositor can skip rendering across several callbacks.
        // Only advance the moving capture after a screen pass produced a row.
        if (!state.steps) {
          advancedRow = -1;
          clock = stamp;
        } else if (advancedRow !== state.rows.length) {
          advancedRow = state.rows.length;
          clock = (clock ?? stamp) + state.delta;
        }
      }
      started = performance.now();
      return callback(clock);
    });
  const events = (window.__THREE_DEVTOOLS__ = new EventTarget());
  events.addEventListener("observe", ({ detail: renderer }) => {
    if (!renderer.isWebGLRenderer) return;
    window.roadCosts?.(renderer, state);
    const original = renderer.render.bind(renderer);
    const gl = renderer.getContext(),
      pixel = new Uint8Array(4);
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    state.adapter = ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    let priorGrade,
      priorGeo,
      boreStations = 0;
    renderer.render = (scene, camera) => {
      const screen = camera.userData.road && !renderer.getRenderTarget();
      const pin =
        screen &&
        (state.steps ? state.pinnedRows?.[state.rows.length] : state.pin);
      // Optional optical comparison. The route and all scene objects remain
      // untouched. Render the screen pass at the reference pose and then
      // restore the real pose before the player can see a change.
      const current = pin && [
        camera.position.clone(),
        camera.quaternion.clone(),
      ];
      const before = performance.now();
      if (pin) {
        camera.position.fromArray(pin.camera);
        if (state.relative)
          camera.position.y +=
            camera.userData.road.deck(camera.userData.road.t) - pin.deck;
        camera.rotation.set(...pin.euler, "YXZ");
        camera.updateMatrixWorld(true);
      }
      original(scene, camera);
      if (!screen) return;
      const submitted = performance.now();
      // Force command completion, including shader compilation, before timing.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const done = performance.now();
      const { t, length, at, deck } = camera.userData.road;
      const main = scene.children.find((m) => m.geometry?.attributes.roadWidth);
      const g = main.geometry,
        a = g.attributes;
      const i = Math.round(t * (a.position.count / 2 - 1));
      const { calls, triangles } = renderer.info.render;
      const c = renderer.domElement;
      const gradeRevision = g.userData.gradeRevision ?? 0;
      if (g !== priorGeo || priorGrade !== gradeRevision) {
        priorGeo = g;
        priorGrade = gradeRevision;
        boreStations =
          g.userData.boreFit?.reduce((n, k) => n + +(k !== 0), 0) ?? 0;
      }
      state.count++;
      const row = (state.last = {
        n: state.count,
        metres: length * t,
        time: done,
        ms: done - started,
        update: before - started,
        submit: submitted - before,
        wait: done - submitted,
        calls,
        triangles,
        buffer: [c.width, c.height],
        camera: camera.position.toArray(),
        euler: camera.rotation.toArray().slice(0, 3),
        fov: camera.fov,
        centre: at(t).toArray(),
        deck: deck(t),
        width: a.roadWidth.getX(2 * i),
        offset: +document.getElementById("tour").dataset.offset,
        junction: [a.junction.getX(2 * i), a.junction.getY(2 * i)],
        flags: g.userData.tags[i],
        under: g.userData.under[i],
        boreFit: g.userData.boreFit?.[i] ?? 0,
        boreStations,
        gradeRevision,
        retaining: g.userData.retaining ?? 0,
        shoreBanks: g.userData.shoreBanks ?? 0,
        areasInMask: Number(c.dataset.roadAreas || 0),
        survey: g.userData.surveyCount ?? 0,
        reliefStatus: g.userData.reliefStatus ?? "local",
        reliefPages: g.userData.reliefPages ?? 0,
        walkPlan: g.userData.walkPlanStatus ?? "local",
        walkPages: g.userData.walkPages ?? 0,
        source: g.userData.source?.[i] ?? 0,
        ...(pin && { actual: current[0].toArray() }),
        ...(state.stroll && {
          roam: +document.getElementById("tour").dataset.roam,
          message: document.querySelector("#onFoot small").textContent,
        }),
      });
      state.observeSeek?.(row,c,renderer.info.memory);
      if (pin) {
        camera.position.copy(current[0]);
        camera.quaternion.copy(current[1]);
        camera.updateMatrixWorld(true);
      }
      if (window.inspectRoadSpace)
        state.inspect = () =>
          window.inspectRoadSpace(scene, main, camera, undefined, 0.47, true);
      if (window.roadDistances)
        state.distances = (points) =>
          window.roadDistances(scene, camera, points);
      if (window.inspectRoadRoots)
        state.roots = () => window.inspectRoadRoots(scene, camera);
      // Diagnostic only. Return the same wall segments used for free roam,
      // after the player's corridor has excluded buildings near the eye.
      state.buildings = () => {
        const { x, z } = at(t);
        const walls = [];
        for (const { userData } of scene.children) {
          const page = userData.walkWalls;
          if (!Array.isArray(userData.footprints) || !Array.isArray(page))
            continue;
          for (let i = 0; i < page.length; i += 4) {
            const a = page[i],
              b = page[i + 1],
              c = page[i + 2],
              d = page[i + 3];
            if (
              Math.min(a, c) > x + 2 ||
              Math.max(a, c) < x - 2 ||
              Math.min(b, d) > z + 2 ||
              Math.max(b, d) < z - 2
            )
              continue;
            walls.push(a, b, c, d);
          }
        }
        return walls;
      };
      state.extract = () => {
        const samples = [],
          count = a.position.count / 2 - 1;
        for (let k = Math.max(0, i - 110); k <= Math.min(count, i + 110); k++) {
          const j = 2 * k,
            b = a.position;
          samples.push([
            (k * length) / count,
            b.getX(j),
            b.getY(j),
            b.getZ(j),
            b.getX(j + 1),
            b.getY(j + 1),
            b.getZ(j + 1),
            a.roadWidth.getX(j),
            a.offsetM.getX(j),
            a.junction.getX(j),
            a.junction.getY(j),
            g.userData.tags[k],
            g.userData.under[k],
            a.streetInfo.getZ(j),
            a.crossingM.getX(j),
            g.userData.source?.[k] ?? 0,
            a.vergeM?.getX(j) ?? null,
            a.vergeM?.getY(j) ?? null,
            a.paving?.getX(j) ?? null,
            a.paving?.getY(j) ?? null,
            a.paving?.getZ(j) ?? null,
            a.paving?.getW(j) ?? null,
            a.markM?.getZ(j) ?? null,
            a.markM
              ? a.markM.getW(j) - Math.floor((a.markM.getW(j) + 16) / 32) * 32
              : null,
            g.userData.sideBasis?.[k] ?? 0,
          ]);
        }
        const part = scene.getObjectByName("road-details");
        const divider = (g.userData.dividers ?? []).map(([index, l, r]) => [
          (index * length) / count,
          l,
          r,
        ]);
        const j = i * 2;
        const bars = a.crossPaint;
        const branch = scene.children.find(
          (o) => o.geometry?.attributes?.carriage,
        );
        const features = {
          bars: bars
            ? [bars.getX(j), bars.getY(j), bars.getZ(j), bars.getW(j)]
            : null,
          inferredMargins: g.userData.inferredMargins ?? 0,
          openMargins: g.userData.openMargins ?? 0,
          facadeTapers: g.userData.facadeTapers ?? 0,
          facadeClips: g.userData.facadeClips ?? 0,
          poleStations: g.userData.poleStations,
          hardPoles: g.userData.hardPoles,
          pinches: g.userData.pinches,
          guards: g.userData.guards,
          wallSegments: (part?.userData.walkWalls?.length ?? 0) / 4,
          raisedM: g.userData.raisedM ?? 0,
          pathTriangles:
            (scene.getObjectByName("road-pavement")?.geometry.index?.count ??
              0) / 3,
          slabPieces: g.userData.slabPieces ?? 0,
          piers: g.userData.piers ?? 0,
          steel:
            (scene.getObjectByName("road-steel")?.geometry.index?.count ?? 0) /
            3,
          gradedStations: g.userData.bridgeCount ?? 0,
          centrePaving: branch?.geometry.userData.centrePaving ?? 0,
          crossingSpans: branch?.geometry.userData.crossingSpans ?? 0,
          divider,
          triangles: part?.visible ? part.geometry.index.count / 3 : 0,
        };
        return { samples, features, scene: { ...c.dataset } };
      };
      if (state.steps) {
        if (state.budget) {
          row.budget = state.budget;
          state.budget = null;
        }
        if (window.walkerShapes) row.shapes = window.walkerShapes(scene);
        // The newer traffic clock also advances on foot. Preserve the
        // simulated time and a coarse check of the actual GLB placements.
        if (window.walkerShapes && Array.isArray(g.userData.passing))
          row.traffic = {
            seconds: Number(document.getElementById("tour")?.dataset.streetTime),
            walk: Boolean(g.userData.walk),
            cars: g.userData.passing.map(({ id, x, y, z, reflection }) =>
              [id, x, y, z, reflection?.model],
            ),
          };
        state.rows.push(row);
        if (state.record)
          state.images.push(c.toDataURL("image/jpeg", 0.94).split(",")[1]);
        window.roadTactile?.(
          renderer,
          original,
          scene,
          camera,
          main,
          row,
          state.rows.length === 1,
        );
        if (!--state.steps) {
          if (state.stroll)
            window.dispatchEvent(
              new KeyboardEvent("keyup", { code: state.stroll }),
            );
          else document.getElementById("play").click();
        }
      }
    };
  });
}
