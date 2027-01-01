import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wall = readFileSync(new URL("../drive/streets.ts", import.meta.url), "utf8");

// Run the production UV writer here without creating a scene. One
// soffit and its vertical lip share two triangles on each face.
const begin = wall.indexOf("const bandStart = vertices.length / 3 + 6;");
const end = wall.indexOf("if (kind && floor < stories)", begin);
assert.ok(begin > 0 && end > begin);
const write = Function("a", "d", "e", "f", "length", "projection", "floor", "lipID",
  '"use strict";const uv=[],vertices=[],shade=0,light=1,stories=3,sill=.14,lip=sill+.16/69,alongPhase=.23;' +
  "const push=(x,y,z)=>vertices.push(x,y,z);" +
  wall.slice(begin, end).replace("as const", "") + "return Float32Array.from(uv);"
);

test("斜めの庇も実幅・張出寸法・小口の高さに沿い、下面の端でUVが連続する", () => {
  const close = (a, b) => assert.ok(Math.abs(a - b) < .00002);
  for (const [x, y] of [[12, -12], [-7, 7], [0, -13], [29, 0], [2, 9]]) {
    const width = Math.hypot(x, y);
    for (const depth of [.25, .62, .79]) {
      const at = (s, t) => ({ x: (x * s + y * t / width) / 69, y: (y * s - x * t / width) / 69 });
      const row = floor => write(at(0, 0), at(1, 0), at(0, depth), at(1, depth),
        width, depth, floor, -1.25);
      const p = row(1);
      assert.equal(p.length, 36);
      close((p[3] - p[0]) * 69 / 14, width);
      close((p[7] - p[1]) * 69 / 14, depth);
      close((p[25] - p[19]) * 69 / 14, .16);
      assert.deepEqual(p.slice(6, 8), p.slice(18, 20));
      assert.deepEqual(p.slice(15, 17), p.slice(21, 23));
      assert.deepEqual([...p.filter((_, i) => i % 3 === 2)],
        [-127/128, -127/128, -1, -127/128, -1, -1, ...Array(6).fill(-1.25)]);
      assert.deepEqual([...row(3).filter((_, i) => i >= 18 && i % 3 === 2)], Array(6).fill(-45));
    }
  }
});

test("壁際の印は頂点で復号し、他の負IDや窓と混ぜず、遠景は遮蔽しない", () => {
  const decode = Function("elevationUV", "floor", "return " + wall.match(/elevationID=([^;]+);/)[1]);
  for (const id of [-127/128, -1, -1.125, -1.375, -45, -52, -61, -72.25, 0, 2097154, 4194310]) {
    const z = Math.fround(id);
    const code = decode({z}, Math.floor);
    assert.equal(code, id === -127/128 ? -1 : id < -60.5 ? Math.floor(id+.5) : id);
    if (id >= -60.5) assert.equal((z - code) * 128, id === -127/128 ? 1 : 0);
  }
  const falloff = Function("root", "wallCoord", "fwidth", "smoothstep",
    "return " + wall.match(/float foot=([^;]*fwidth\(wallCoord\.z\)[^;]*);/)[1]);
  const smooth = (a, b, v) => {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (const size of [.01, .45, 1.2]) {
    let previous = 0;
    for (let i = 0; i <= 32; i++) {
      const q = falloff(i / 32, {}, () => size, smooth);
      assert.ok(q >= previous && q <= 1);
      if (size > 1 || i === 0) assert.equal(q, 0);
      previous = q;
    }
    if (size === .01) assert.equal(previous, 1);
  }
});
