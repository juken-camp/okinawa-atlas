// Snapshot only. Traverse CPU meshes from the actual unmodified scene.
// Collect possible blockers with a prism along the viewer's trace. Visible
// foliage/people have transparent pixels and actors can be moving, so check
// every candidate against the pictures. Not a substitute for a depth test.
export function installSpace(target = window) {
  if (typeof window !== "undefined" && window === parent) return;
  function intersects(verts, station) {
    const { x, y, z, dx, dz, half, low, high } = station;
    let p = verts.map(([X, Y, Z]) => [
      (X - x) * dz - (Z - z) * dx,
      Y - y,
      (X - x) * dx + (Z - z) * dz,
    ]);
    // Clip to all six half spaces. Also catches vertical walls and large
    // faces without a vertex inside the 50 cm sampling slice.
    for (const [axis, sign, limit] of [
      [1, 1, high],
      [1, -1, -low],
      [0, 1, half],
      [0, -1, half],
      [2, 1, 0.25],
      [2, -1, 0.25],
    ]) {
      let a = p.at(-1),
        d = sign * a[axis] - limit;
      const q = [];
      for (const b of p) {
        const e = sign * b[axis] - limit;
        if (d > 0 !== e > 0) {
          const f = d / (d - e);
          q.push([0, 1, 2].map((k) => a[k] + f * (b[k] - a[k])));
        }
        if (e <= 0) q.push(b);
        a = b;
        d = e;
      }
      p = q;
      if (!p.length) return false;
    }
    return true;
  }
  target.inspectRoadSpace = (
    scene,
    main,
    camera,
    range,
    margin = 0.47,
    trace = false,
  ) => {
    const { at, length, t, deck } = camera.userData.road;
    const g = main.geometry,
      { position, offsetM, roadWidth } = g.attributes;
    const { walk, under } = g.userData;
    const count = position.count / 2 - 1,
      focus = length * t;
    let longest = 0;
    if (!g.userData.look) {
      let last = at(0);
      for (let i = 1; i <= count; i++) {
        const q = at(i / count);
        longest = Math.max(longest, q.distanceTo(last));
        last = q;
      }
    }
    const look = g.userData.look ?? 0.095 / (count * longest || 1);
    const lane = target.roadSpaceLane === true;
    let reversals = 0;
    const points = [],
      index = new Map();
    const lo = range?.[0] ?? Math.ceil(2 * Math.max(0, focus - 52)),
      hi = range?.[1] ?? Math.floor(2 * Math.min(length, focus + 52));
    let minY = Infinity,
      maxY = -Infinity,
      minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    const cell = (v) => Math.floor(v / 5);
    function add(s) {
      minY = Math.min(minY, s.y + s.low);
      maxY = Math.max(maxY, s.y + s.high);
      const a = s.half + 0.3;
      minX = Math.min(minX, s.x - a);
      maxX = Math.max(maxX, s.x + a);
      minZ = Math.min(minZ, s.z - a);
      maxZ = Math.max(maxZ, s.z + a);
      points.push(s);
      for (let i = cell(s.x - a); i <= cell(s.x + a); i++)
        for (let j = cell(s.z - a); j <= cell(s.z + a); j++) {
          const k = i * 1048576 + j;
          if (!index.has(k)) index.set(k, []);
          index.get(k).push(s);
        }
    }
    for (let j = lo; j <= hi; j++) {
      const m = j * 0.5,
        f = m / length,
        i = f * count,
        p = at(f);
      // SOURCE: journey-camera.ts / bearings versus the base tour.ts.
      // Keep the player and the camera untouched. If the newer tangent
      // vanishes at a reversal, flag the sample for separate review.
      const d = lane
        ? at(Math.min(1, f + 1.56 / length))
            .sub(at(Math.max(0, f - 1.56 / length)))
            .setY(0)
            .normalize()
        : at(f + look)
            .sub(at(f - look * 0.55))
            .normalize();
      if (lane && d.lengthSq() < 0.1) {
        reversals++;
        d.copy(at(f + look))
          .sub(at(f - look * 0.55))
          .normalize();
      }
      const a = offsetM.getX(2 * Math.floor(i)),
        b = offsetM.getX(2 * Math.ceil(i)),
        offset = a + (b - a) * (i % 1);
      const x = p.x * 69,
        z = p.z * 69,
        y = deck(f) * 69;
      const meta = { j, x, y, z, dx: d.x, dz: d.z };
      add({
        ...meta,
        mode: "body",
        x: x + d.z * offset,
        z: z - d.x * offset,
        half: walk ? 0.27 : 0.84,
        low: 0.14,
        high: walk ? 1.81 : 1.74,
      });
      if (under?.[Math.round(i)])
        add({
          ...meta,
          mode: "bore",
          half: roadWidth.getX(2 * Math.round(i)) * 0.5 + margin,
          low: 0.2,
          high: 4.52,
        });
    }
    const groups = [],
      hits = { body: new Set(), bore: new Set() };
    let triangles = 0,
      meshes = 0;
    function visit(obj) {
      if (
        !obj.isMesh ||
        obj === main ||
        obj.material?.visible === false ||
        obj.material?.opacity < 0.035
      )
        return;
      const geom = obj.geometry,
        pos = geom?.attributes?.position;
      if (!pos?.count) return;
      const texture = obj.material?.map?.image?.src || "";
      const info = {
        id: obj.id,
        name: obj.name || obj.parent?.name || "",
        kind: geom.type,
        material: obj.material?.type,
        colour: obj.material?.color?.getHexString(),
        texture:
          texture && texture.startsWith(globalThis.location?.origin)
            ? new URL(texture).pathname
            : "",
        alpha: !!obj.material?.alphaTest,
        attributes: Object.keys(geom.attributes).join(","),
        instances: obj.isInstancedMesh ? obj.count : 0,
        vertices: pos.count,
      };
      // Keep the raw CPU candidates. On the newer host, a background
      // shader rejects every fragment in a 3.55-unit circle around the
      // camera. Annotate a group only when the complete search box lies
      // within that circle. Do not infer this from distance alone.
      if (
        geom.attributes.floorHeight &&
        geom.attributes.biome &&
        obj.material?.vertexShader?.includes("q=position-cameraPosition;") &&
        obj.material.vertexShader.includes("relative=q;") &&
        obj.material.fragmentShader?.includes("float d=length(relative.xz);") &&
        obj.material.fragmentShader.includes("if(d<3.55)discard;") &&
        !obj.isInstancedMesh &&
        obj.matrixWorld.equals(obj.matrixWorld.clone().identity()) &&
        camera.matrixWorld
      ) {
        const eye = camera.position
          .clone()
          .setFromMatrixPosition(camera.matrixWorld);
        const x = eye.x * 69,
          z = eye.z * 69;
        // 20 cm inward allowance in addition to the padding of add().
        if (
          Math.hypot(
            Math.max(Math.abs(minX - x), Math.abs(maxX - x)),
            Math.max(Math.abs(minZ - z), Math.abs(maxZ - z)),
          ) <
          3.55 * 69 - 0.2
        )
          info.discardedByShader = true;
      }
      const start = geom.drawRange.start;
      const end = Math.min(
        geom.drawRange.count + start,
        geom.index?.count ?? pos.count,
      );
      if (!geom.boundingSphere) geom.computeBoundingSphere();
      const sphere = geom.boundingSphere;
      const world = obj.matrixWorld,
        v = camera.position.clone(),
        im = world.clone(),
        matrix = world.clone();
      for (let n = 0; n < (obj.isInstancedMesh ? obj.count : 1); n++) {
        if (obj.isInstancedMesh) {
          obj.getMatrixAt(n, im);
          matrix.multiplyMatrices(world, im);
        }
        const {
          x: X,
          y: Y,
          z: Z,
        } = v.copy(sphere.center).applyMatrix4(matrix).multiplyScalar(69);
        const r = sphere.radius * 69 * matrix.getMaxScaleOnAxis();
        if (
          X + r < minX ||
          X - r > maxX ||
          Y + r < minY ||
          Y - r > maxY ||
          Z + r < minZ ||
          Z - r > maxZ
        )
          continue;
        meshes++;
        const table = new Array(pos.count);
        const vertex = (k) => {
          const i = geom.index ? geom.index.getX(k) : k;
          if (table[i]) return table[i];
          return (table[i] = v
            .fromBufferAttribute(pos, i)
            .applyMatrix4(matrix)
            .multiplyScalar(69)
            .toArray());
        };
        const marks = { body: new Set(), bore: new Set() };
        let first;
        for (let k = start; k + 2 < end; k += 3) {
          const a = vertex(k),
            b = vertex(k + 1),
            c = vertex(k + 2);
          triangles++;
          const y0 = Math.min(a[1], b[1], c[1]),
            y1 = Math.max(a[1], b[1], c[1]);
          if (y1 < minY || y0 > maxY) continue;
          const x0 = Math.max(minX, Math.min(a[0], b[0], c[0])),
            x1 = Math.min(maxX, Math.max(a[0], b[0], c[0])),
            z0 = Math.max(minZ, Math.min(a[2], b[2], c[2])),
            z1 = Math.min(maxZ, Math.max(a[2], b[2], c[2]));
          if (x0 > x1 || z0 > z1) continue;
          for (let u = cell(x0); u <= cell(x1); u++)
            for (let w = cell(z0); w <= cell(z1); w++) {
              const bucket = index.get(u * 1048576 + w);
              if (!bucket) continue;
              for (const s of bucket) {
                if (
                  s.y + s.low > y1 ||
                  s.y + s.high < y0 ||
                  s.x + s.half + 0.3 < x0 ||
                  s.x - s.half - 0.3 > x1 ||
                  s.z + s.half + 0.3 < z0 ||
                  s.z - s.half - 0.3 > z1 ||
                  marks[s.mode].has(s.j)
                )
                  continue;
                if (!intersects([a, b, c], s)) continue;
                if (trace && s.mode === "body" && !first) {
                  const i = geom.index?.getX(k) ?? k;
                  const tag = geom.attributes.carriage || geom.attributes.uv;
                  first = {
                    k,
                    m: s.j * 0.5,
                    offset: tag?.getX(i),
                    type: tag?.getY(i),
                    origin: [s.x, s.y, s.z],
                    vertices: [a, b, c],
                  };
                }
                marks[s.mode].add(s.j);
                hits[s.mode].add(s.j);
              }
            }
        }
        if (marks.body.size || marks.bore.size) {
          const metres = (v) =>
            Array.from(v, (x) => x * 0.5).sort((a, b) => a - b);
          groups.push({
            ...info,
            n,
            centre: obj.isInstancedMesh
              ? [X, Y, Z, r].map((a) => +a.toFixed(2))
              : undefined,
            ...(first ? { first } : {}),
            body: metres(marks.body),
            bore: metres(marks.bore),
          });
        }
      }
    }
    scene.traverseVisible(visit);
    const lampSites = g.userData.lampSites;
    const activeLights = [];
    if (trace && lampSites?.length) {
      scene.traverseVisible((obj) => {
        if (!Object.getOwnPropertyDescriptor(obj.userData, "walkWalls")?.get)
          return;
        const walls = obj.userData.walkWalls ?? [];
        for (let i = 0; i < walls.length; i += 4) {
          for (let j = 0; j < lampSites.length; j += 2) {
            const x = lampSites[j],
              z = lampSites[j + 1];
            if (x === walls[i] && z === walls[i + 1])
              activeLights.push([x * 69, z * 69]);
          }
        }
      });
    }
    return {
      focus,
      ...(trace && lampSites?.length
        ? { mappedLights: lampSites.length / 2, activeLights }
        : {}),
      ...(lane ? { laneReach: 1.56, reversals } : {}),
      triangles,
      meshes,
      body: hi - lo + 1,
      bore: points.length - hi + lo - 1,
      contacts: hits.body.size,
      overlap: hits.bore.size,
      groups,
    };
  };
}
