import type { LobbyScreen } from "./entrance-court.ts";
import * as T from "three";
import type { planterShelf } from "./gallery-plan.ts";
import { type Bed } from "./setback";
import { planter } from "./streetgarden";
import { streetImage } from "./drive-assets";
import { wet } from "./light";
import { indexLevel } from "./index-level";
import tiles from "./hana.json";

type Vertex = [number, number, number];

// Both levels keep the complete four-lobed opening and inner reveal.
// Only the close view has the narrow chamfer. Integer mm, Y up, front +Z.
function castBlock() {
  const g = new T.BufferGeometry();
  const p: number[] = [],
    tones: number[] = [],
    uv: number[] = [];
  for (const i of [0, 2]) {
    const positions = tiles[i];
    for (const triangle of tiles[i + 1]) {
      for (const id of triangle) {
        const [x, y, z] = positions[id];
        p.push(x / 1000, y / 1000, z / 1000);
        uv.push(0.28 + 0.00123 * x, 0.5 + 0.00123 * y + 0.0004 * z);
        const reveal =
          i === 2 &&
          triangle.some((v) => positions[v][2] !== z) &&
          Math.max(Math.abs(x), Math.abs(y)) < 180;
        const ao = Math.abs(z) === 62 && !reveal ? 0.99 : 0.53;
        const wear = (0.94 + (0.06 * y) / 198) * ao;
        tones.push(wear, 0.98 * wear, 0.93 * wear);
      }
    }
  }
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new T.Float32BufferAttribute(tones, 3));
  g.setIndex(
    new T.BufferAttribute(
      Uint16Array.from({ length: p.length / 3 }, (_, i) => i),
      1,
    ),
  );
  g.computeVertexNormals();
  return g;
}

// Stained skirting, slightly sun-bleached top. Use real-scale projected
// concrete in the shader so a narrow pier and a long wall see the same grain.
function masonry() {
  const g = new T.BoxGeometry(1, 1, 1, 1, 4, 1);
  const p = g.getAttribute("position");
  const colours: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + 0.5;
    const v = 0.58 + 0.42 * T.MathUtils.smoothstep(y, 0.07, 0.65);
    colours.push(v, 0.98 * v, 0.95 * v);
  }
  g.setAttribute("color", new T.Float32BufferAttribute(colours, 3));
  return g;
}

function stucco(refresh: () => void) {
  const layer = (suffix: string, base: string, colour = false) => {
    const img = streetImage(
      "kokusai/concrete_wall_004" + suffix + ".webp",
      base,
      refresh,
      colour,
    );
    img.wrapS = img.wrapT = T.RepeatWrapping;
    return img;
  };
  const m = new T.MeshStandardMaterial({
    map: layer("Diffuse", "#757363", true),
    normalMap: layer("nor_gl", "#8080ff"),
    normalScale: new T.Vector2(0.58, 0.58),
    roughnessMap: layer("arm", "#ffe000"),
    vertexColors: true,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.moisture = wet;
    s.vertexShader = s.vertexShader.replace(
      "#include <uv_vertex>",
      `
      #include <uv_vertex>
      // Use local dimensions, never the camera-centred tile origin. A
      // transition between tiles must not roll the texture across the wall.
      vec3 stone=position*vec3(length(instanceMatrix[0].xyz),
        length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      vec3 axis=abs(normal);
      vec2 uvStone=axis.y>max(axis.x,axis.z)?stone.xz:axis.x>axis.z?stone.zy:stone.xy;
      uvStone=uvStone*.53+.5;
      #ifdef USE_INSTANCING_COLOR
        uvStone+=fract(instanceColor.rb*6.15);
      #endif
      vMapUv=vNormalMapUv=vRoughnessMapUv=uvStone;
      `,
    );
    s.fragmentShader =
      "uniform float moisture;\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        diffuseColor.rgb*=1.56-.39*moisture;
        diffuseColor.rgb+=vec3(.046,.042,.038)*vColor.rgb;
        diffuseColor.rgb=min(diffuseColor.rgb,vec3(.86));`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
        roughnessFactor=mix(max(.71,roughnessFactor),.43,moisture);`,
        );
  };
  return m;
}

export function gardens(parent: T.Group, redraw: () => void) {
  const maximum = innerWidth < 800 ? 3 : 6;
  const concrete = stucco(redraw);
  const block = new T.InstancedMesh(castBlock(), concrete, maximum * 16);
  const basework = new T.InstancedMesh(masonry(), concrete, maximum * 52);
  for (const m of [block, basework]) m.castShadow = m.receiveShadow = true;
  const shrubs = planter(parent, redraw, true);
  shrubs.material.alphaToCoverage = false;
  // instanceView handles camera and shadow visibility independently.
  for (const m of [shrubs, block, basework]) m.frustumCulled = false;
  indexLevel(block, tiles[1].length * 3, tiles[3].length * 3, 29);
  let panels = 0,
    beds = 0;
  block.count = shrubs.count = basework.count = 0;
  parent.add(block, basework);
  const matrix = new T.Matrix4(),
    scale = new T.Vector3(),
    tone = new T.Color();
  function arrange(b: Bed) {
    const { x, y, z, length: L, seed, screen, angle, end } = b;
    beds++;
    const C = Math.cos(angle),
      S = Math.sin(angle);
    const at = (u: number, v: number, k: number): Vertex => [
      x + C * u + S * k,
      y + v,
      z - S * u + C * k,
    ];
    const box = (
      u: number,
      v: number,
      k: number,
      w: number,
      h: number,
      d: number,
      col: number,
    ) => {
      matrix
        .makeRotationY(angle)
        .scale(scale.set(w, h, d))
        .setPosition(...at(u, v, k));
      basework.setColorAt(basework.count, tone.setHex(col));
      basework.setMatrixAt(basework.count++, matrix);
    };
    const ivory = [0xf7f7ef, 0xf9efe4, 0xede0d5, 0xe4eae9, 0xede4db][seed % 5];
    const accent = [0xbc7e53, 0x86533c, 0xbab7a0, 0xd6c5b4][(seed >>> 4) % 4];
    // Place the bed in front of a longer wall. Leave one end clear for a
    // return, and seat each differently sized pot below ground level.
    const Lb = screen ? L - 0.49 : L;
    const u0 = screen ? -0.172 * end : 0,
      k0 = screen ? 0.446 : 0,
      h = screen ? 0.35 : 0.33 + 0.035 * (seed % 4);
    box(u0, h * 0.5 - 0.09, k0, Lb - 0.036, h + 0.15, 0.705, ivory);
    box(u0, 0.039, k0, Lb - 0.008, 0.11, 0.72, 0x736d65);
    box(u0, h - 0.006, k0, Lb, 0.065, 0.74, accent);
    box(u0, h + 0.03, k0, Lb - 0.096, 0.026, 0.637, 0x403322);
    const clusters = Lb > 2 ? 3 : 2;
    for (let i = 0; i < clusters; i++) {
      const r = (seed + Math.imul(i, 17773)) >>> 0;
      const mult = 0.77 + (r % 41) * 0.013;
      matrix.makeRotationY(
        angle + Math.PI / 2 + 0.101 * (i - 1) + ((r >>> 6) % 2 ? Math.PI : 0),
      );
      matrix.scale(scale.set(0.59, mult, Lb / (clusters * 1.46)));
      matrix.setPosition(
        ...at(((i + 0.5) / clusters - 0.5) * Lb + u0, h + 0.013, k0),
      );
      tone.setRGB(
        0.79 + (r % 15) * 0.017,
        0.94 + (r % 19) * 0.01,
        0.82 + (r % 29) * 0.008,
      );
      shrubs.setColorAt(shrubs.count, tone);
      shrubs.setMatrixAt(shrubs.count++, matrix);
    }
    if (!screen) return;
    panels++;
    const z0 = -0.066,
      base = 0.425,
      span = L / 2 - 0.122;
    box(0, 0.151, z0, L - 0.09, 0.55, 0.19, ivory);
    for (const side of [-1, 1])
      box(side * span, 0.573, z0, 0.157, 1.392, 0.24, ivory);
    box(0, base + 0.842, z0, L, 0.084, 0.273, ivory);
    box(0, base + 0.809, z0, L - 0.048, 0.031, 0.264, 0x817c72);
    box(0, base - 0.026, z0, L - 0.035, 0.051, 0.25, 0xe2dace);
    // Return wall on the property side, with a lower cap and a coping drip.
    box(end * span, 0.489, -0.503, 0.16, 1.24, 0.663, ivory);
    box(end * span, 1.131, -0.524, 0.231, 0.072, 0.646, ivory);
    const run = Math.round(L / 0.4) - 1;
    for (let j = 0; j < 2 * run; j++) {
      matrix.makeRotationY(angle);
      matrix.setPosition(
        ...at(
          ((j % run) - (run - 1) * 0.5) * 0.4,
          base + 0.2 + Math.floor(j / run) * 0.4,
          z0,
        ),
      );
      tone.setHex(ivory).multiplyScalar(0.86 + 0.015 * ((seed + j * 3) % 11));
      block.setColorAt(block.count, tone);
      block.setMatrixAt(block.count++, matrix);
    }
  }
  function shelf(
    q: NonNullable<ReturnType<typeof planterShelf>> & {
      x: number;
      y: number;
      z: number;
      angle: number;
    },
  ) {
    // Same CC0 crown bakes and wind as courtyards. Compress across
    // the depth of the recess, leave clearance on the room side.
    for (let i = 0; i < 2; i++) {
      const key = (q.key + Math.imul(0x5851f42d, i)) >>> 0;
      const off = (i - 0.5) * q.length * 0.49;
      const h = 0.9 + ((key >>> 9) % 18) * 0.041;
      matrix.makeRotationY(q.angle + Math.PI / 2 + ((key >>> 4) & 1) * Math.PI);
      matrix.scale(scale.set(q.depth * 0.78, h, q.length * 0.36));
      matrix.setPosition(
        q.x + off * Math.cos(q.angle),
        q.y + q.ledge,
        q.z - off * Math.sin(q.angle),
      );
      tone.setRGB(
        0.67 + (key % 13) * 0.029,
        0.7 + (key % 17) * 0.018,
        0.61 + (key % 23) * 0.014,
      );
      shrubs.setColorAt(shrubs.count, tone);
      shrubs.setMatrixAt(shrubs.count++, matrix);
    }
  }
  // The frames and deep openings share both InstancedMeshes with the
  // yard. Reserve a few blocks for porches, but never take away a bed.
  // This CC0 wall scan is unpainted, with mean linear reflectance
  // (.179, .172, .126). Entrances typically have a thin pale coating.
  // Correct the ochre cast of the scan for these instances only. Aim for
  // ~.50 dry diffuse reflectance, preserving the grain and inner shadows.
  const coating = new T.Color(2.16, 2.25, 3.1);
  function lobby(q: LobbyScreen) {
    const { x, y, z, angle, height, rows, columns, seed } = q;
    const n = rows * columns;
    if (
      block.count + n > block.instanceMatrix.count ||
      basework.count + 4 > basework.instanceMatrix.count
    )
      return false;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const width = columns * 0.4;
    const h = height - rows * 0.4 - 0.084;
    const u0 = (1 - columns) * 0.2;
    const ivory = [0xe2e3da, 0xe9e2d5, 0xdedfd8, 0xe8e9df][(seed >>> 7) & 3];
    const frame = (u: number, v: number, w: number, h: number) => {
      matrix
        .makeRotationY(angle)
        .scale(scale.set(w, h, 0.161))
        .setPosition(x + c * u, y + v, z - s * u);
      basework.setColorAt(
        basework.count,
        tone.setHex(ivory).multiply(coating).multiplyScalar(0.96),
      );
      basework.setMatrixAt(basework.count++, matrix);
    };
    frame(0, h / 2, width, h);
    for (const sign of [-1, 1])
      frame(sign * (width / 2 + 0.034), height / 2, 0.068, height);
    frame(0, height - 0.042, width, 0.084);
    for (let i = 0; i < n; i++) {
      const u = u0 + 0.4 * (i % columns);
      matrix
        .makeRotationY(angle)
        .setPosition(
          x + c * u,
          y + h + 0.2 + Math.floor(i / columns) * 0.4,
          z - s * u,
        );
      tone
        .setHex(ivory)
        .multiply(coating)
        .multiplyScalar(0.894 + 0.011 * ((seed + i * 7) % 13));
      block.setColorAt(block.count, tone);
      block.setMatrixAt(block.count++, matrix);
    }
    return true;
  }
  return {
    lobby,
    shelf,
    begin() {
      block.count = shrubs.count = basework.count = panels = beds = 0;
    },
    get capacity() {
      return panels < maximum;
    },
    get full() {
      return beds >= maximum * 3;
    },
    arrange,
    flush() {
      for (const mesh of [block, basework, shrubs]) {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      return { beds, panels };
    },
    dispose() {
      for (const mesh of [block, basework, shrubs]) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        if (mesh !== basework) mesh.material.dispose();
        mesh.dispose();
      }
    },
  };
}
