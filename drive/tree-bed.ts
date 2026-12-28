import * as T from "three";
import { stand } from "./footing.ts";
import type { TreeSite } from "./tree-ground.ts";
import { streetImage } from "./drive-assets";
import { Batch } from "./palm";
import { wet } from "./light";

type V = [number, number, number];
function outline() {
  const base = new Batch();
  let seed = 4271;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Precast sections with individual joints, broken-up bevels and buried toes.
  for (let i = 0; i < 4; i++) {
    const h = i % 2;
    const limit = h ? 0.847 : 1;
    const count = h ? 3 : 4;
    for (let j = 0; j < count; j++) {
      const a = limit * ((2 * j) / count - 1) + 0.004,
        b = limit * ((2 * (j + 1)) / count - 1) - 0.005;
      const top = 0.079 + 0.012 * rand(),
        lip = 0.014 + rand() * 0.008;
      const tone = [0xf8f4e4, 0xe9dec8, 0xe2dfd9, 0xd1cdbf][
        Math.floor(rand() * 4)
      ];
      const point = (x: number, y: number, z: number): V =>
        i === 0
          ? [x, y, z]
          : i === 1
            ? [-z, y, x]
            : i === 2
              ? [-x, y, -z]
              : [z, y, -x];
      const ring = (d: number, t: number, height: number) => [
        point(a + t, height, d),
        point(b - t, height, d),
        point(b - t, height, 0.85 + t),
        point(a + t, height, 0.85 + t),
      ];
      const lower = ring(1, 0, -0.054),
        edge = ring(1, 0, top - lip),
        cap = ring(1 - lip, lip, top);
      base.quad(cap[0], cap[1], cap[2], cap[3], tone);
      for (let n = 0; n < 4; n++) {
        const k = (n + 1) % 4;
        base.quad(
          lower[n],
          lower[k],
          edge[k],
          edge[n],
          n === 0 ? 0xc5bfaf : 0x999481,
        );
        base.quad(edge[n], edge[k], cap[k], cap[n], tone);
      }
    }
  }
  // Leaf mould and scattered foliage at the transition from root to kerb.
  const N = 8;
  const p = (x: number, z: number): V => [
    x,
    0.027 + 0.018 * Math.max(0, 1 - Math.hypot(x, z) * 1.22) + 0.005 * rand(),
    z,
  ];
  const grid = Array.from({ length: N + 1 }, (_, i) =>
    Array.from({ length: N + 1 }, (_, j) =>
      p(0.86 * ((2 * i) / N - 1), 0.86 * ((2 * j) / N - 1)),
    ),
  );
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const t = Math.hypot(i + 0.5 - N / 2, j + 0.5 - N / 2) / N;
      const tint = t < 0.33 ? 0x674735 : rand() < 0.79 ? 0x947058 : 0x896e47;
      base.quad(
        grid[i][j],
        grid[i][j + 1],
        grid[i + 1][j + 1],
        grid[i + 1][j],
        tint,
      );
    }
  for (let i = 0; i < 32; i++) {
    const a = rand() * Math.PI * 2,
      c = Math.cos(a),
      s = Math.sin(a);
    const r = (0.69 + 0.105 * rand()) / Math.max(Math.abs(c), Math.abs(s));
    const x = r * c,
      z = r * s;
    for (let j = 0; j < 3; j++) {
      const k = rand() * 6.28,
        dx = Math.sin(k),
        dz = Math.cos(k);
      const h = 0.048 + 0.15 * rand(),
        l = 0.047 + 0.049 * rand(),
        w = 0.013 + 0.013 * rand();
      const stem: V = [x, 0.025, z],
        tip: V = [x + l * dx, h, z + l * dz];
      const mid: V = [x + l * 0.42 * dx, h * 0.79 + 0.012, z + l * 0.42 * dz];
      const tone =
        h < 0.06 ? 0xc4904e : [0xaabb49, 0x738b29, 0x919f3e, 0x556932][i % 4];
      for (const sign of [-1, 1]) {
        const v: V = [
          mid[0] + dz * w * sign,
          mid[1] - 0.014,
          mid[2] - dx * w * sign,
        ];
        base.tri(stem, v, mid, tone);
        base.tri(mid, v, tip, tone);
      }
    }
  }
  // A single instanced batch reuses the existing scanned concrete colour,
  // normal and roughness maps. Project in metres; no stretched UV per stone.
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(base.p, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(base.colors, 3));
  g.computeVertexNormals();
  const uv: number[] = [];
  for (let j = 0; j < base.p.length; j += 3) {
    const [x, y, z] = [base.p[j], base.p[j + 1], base.p[j + 2]];
    const n = g.getAttribute("normal");
    const side = Math.abs(n.getY(j / 3)) < 0.65;
    uv.push(
      (side && Math.abs(n.getX(j / 3)) > 0.65 ? z : x) * 0.91,
      (side ? y : -z) * 0.91,
    );
  }
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  return g;
}

export function treeBeds(parent: T.Group, redraw: () => void) {
  const layer = (suffix: string, base: string, colour = false) => {
    const u = streetImage(
      "kokusai/concrete_wall_004" + suffix + ".webp",
      base,
      redraw,
      colour,
    );
    u.wrapS = u.wrapT = T.RepeatWrapping;
    return u;
  };
  const m = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    map: layer("Diffuse", "#bbb9ac", true),
    normalMap: layer("nor_gl", "#8080ff"),
    normalScale: new T.Vector2(0.58, 0.58),
    roughnessMap: layer("arm", "#ffe000"),
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.wetPit = wet;
    s.vertexShader =
      "varying vec3 pit;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `
     #include <begin_vertex>
     pit=position;
  `,
      );
    s.fragmentShader =
      "uniform float wetPit;\nvarying vec3 pit;\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
     #include <color_fragment>
     float root=1.-smoothstep(.32,.77,length(pit.xz));
     float corner=1.-smoothstep(.80,.875,max(abs(pit.x),abs(pit.z)));
     float soil=corner*(1.-smoothstep(.045,.081,pit.y));
     float damp=mix(1.,.79,wetPit);
     float ao=mix(.62,1.,smoothstep(-.018,.075,pit.y))*(1.-.73*root);
     diffuseColor.rgb*=ao*damp*mix(1.37,.89,soil);
   `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
     #include <roughnessmap_fragment>
     roughnessFactor=mix(max(.36,roughnessFactor-.23*wetPit),.94,soil);
   `,
        );
  };
  const mesh = new T.InstancedMesh(outline(), m, 28);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  parent.add(mesh);
  const obj = new T.Object3D(),
    colour = new T.Color();
  function place(q: TreeSite, yaw: number) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    const phase = Math.sin(q.x * 712 + q.z * 275);
    obj.position.set(q.x, q.y, q.z);
    obj.rotation.set(0, yaw + (phase > 0 ? Math.PI : 0), 0);
    obj.scale.set(q.w / 69, 1 / 69, q.d / 69);
    obj.updateMatrix();
    stand(obj.matrix, q.slopeX, q.slopeZ);
    mesh.setMatrixAt(mesh.count, obj.matrix);
    mesh.setColorAt(
      mesh.count++,
      colour.setRGB(1 + phase * 0.12, 0.99 + phase * 0.08, 0.94 + phase * 0.14),
    );
    mesh.instanceColor!.needsUpdate = true;
  }
  return { mesh, place };
}
