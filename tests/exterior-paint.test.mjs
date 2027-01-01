import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { combine, appearance } from "../drive/frontage.ts";
import { exteriorPaint, paintBit, paintExposure, paintedPlaster } from "../drive/exterior-paint.ts";

const source = readFileSync(new URL("../drive/streets.ts", import.meta.url), "utf8");
const b = [9, 0, 0, 19, 0, 19, 18, 0, 18];
const plain = { ...appearance(b, 4), entrance: 4 };
const swatches = [...paintedPlaster.matchAll(/vec3\(([\d.]+),([\d.]+),([\d.]+)\)/g)]
  .slice(0, 8).map(m => m.slice(1).map(Number));

test("学校・店舗・既知用途や黒を含む記録済みの壁色に推定塗装を付けない", () => {
  const row = b.slice();
  for (let use = 0; use < 8; use++) {
    combine([row], [1, [], [use + 8], []]);
    const eligible = [0, 5, 6].includes(use);
    for (let entrance = 0; entrance <= 4; entrance++) {
      const paint = exteriorPaint(row, { ...plain, entrance }, 127, -1);
      assert.equal(!!paint, eligible && (entrance === 2 || entrance === 4));
    }
  }
  for (const tag of ["schoolArea", "industrial", "parapet"])
    assert.equal(exteriorPaint(b, { ...plain, [tag]: true }, 7), undefined);
  for (const wall of [0, 0xcbe3e7, 0xffffff])
    assert.equal(exteriorPaint(b, plain, 7, wall), undefined);
});

test("塗装印を頂点で復号し、窓番地、凹凸UV、庇、室外機の取付用IDを維持する", () => {
  const code = source.slice(source.indexOf("elevationID=elevationUV.z<"), source.indexOf("eyePos=("));
  const vertex = Function("floor", "vec3", "elevationUV",
    '"use strict";let wallCoord,elevationID;' + code + 'return [elevationID,wallCoord.z];');
  const read = z => vertex(Math.floor, (_, d) => ({ z: d }), { z: Math.fround(z) });
  const address = paintedPlaster.match(/finish\[int\(([^;]+)\)\];/)[1];
  const slot = Function("mod", "floor", "packedFace", "return " + address);
  for (const seed of Array.from({ length: 127 }, (_, i) => 64 * i + 1328448)) {
    const finish = exteriorPaint(b, plain, seed);
    for (const layout of [0, 1, 2, 3, 4, 5, 6]) {
      const word = 3 + 4 * ((seed >>> 6) % 127) + (8 * 63 + 4) * 512 + layout * 262144;
      for (const extra of [0, 2097152, 4194304, 6291456]) {
        const id = word + extra;
        assert.deepEqual(read(id), [id, 0]);
        const marked = Math.fround(id + paintBit);
        assert.deepEqual(read(marked), [id, 1]);
        assert.equal(marked % 512, id % 512);
        const packed = Math.floor(Math.fround((id % 4194304) + .5));
        assert.deepEqual(swatches[slot((x,y) => x % y, Math.floor, packed)], finish);
      }
    }
  }
  assert.deepEqual(read(16777215), [8388607, 1]);
  for (const marker of [-1, -1.125, -45, -52, -61]) assert.deepEqual(read(marker), [marker, 0]);
  assert.deepEqual(read(-127 / 128), [-1, 1]);
  assert.deepEqual(read(-75.25), [-75, -32]);
});

test("開口、扉、配管、地面下を避けて塗膜を置き、湿った雨筋では弱める", () => {
  const smoothstep = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const code = paintedPlaster.slice(paintedPlaster.indexOf("float cover="),
    paintedPlaster.indexOf("vec3 coated=")).replaceAll("float ", "let ");
  const sample = Function("smoothstep", "sample",
    '"use strict";const {renderMask,pane,hasEntry,facade,porousFilm,salt}=sample;' + code + "return film;");
  const at = change => sample(smoothstep, {
    renderMask: 1, pane: 0, hasEntry: 0, facade: { y: .5 }, porousFilm: 0, salt: 0, ...change,
  });
  assert.equal(at({}), 1);
  for (const mask of [{ renderMask: 0 }, { pane: .1 }, { hasEntry: 1 }, { facade: { y: 0 } }])
    assert.equal(at(mask), 0);
  assert.ok(at({ salt: 1 }) > .5 && at({ salt: 1 }) < 1);
  assert.ok(at({ porousFilm: 1 }) > .3 && at({ porousFilm: 1 }) < .5);
});

const exposure = Function("smoothstep", "mix", "max", "input",
  '"use strict";let {wallCoord,ao,corner,renderMask,pane,hasEntry,facade,curtain,role,under}=input,paintSky=1;' +
  paintExposure.replaceAll("float ", "let ") + "return {direct:ao,sky:paintSky*ao,wash:lipWash};");
function lighting(change = {}) {
  const smooth = (a,b,x) => {
    const t = Math.min(1, Math.max(0, (x-a)/(b-a)));
    return t*t*(3-2*t);
  };
  return exposure(smooth, (a,b,t) => a+(b-a)*t, Math.max, {
    wallCoord: { z: 1 }, ao: .43, corner: .3, renderMask: 1, pane: 0,
    hasEntry: 0, facade: { y: .18 }, curtain: false, role: 0, under: .63,
    ...change,
  });
}

test("実測面・開口・扉や接地端を変えず、庇の陰は直射と環境光で分ける", () => {
  const original = { direct: .43, sky: .43, wash: 1 };
  for (const mask of [{ wallCoord: { z: 0 } }, { renderMask: 0 }, { pane: .1 },
    { hasEntry: 1 }, { facade: { y: .001 } }, { facade: { y: -.5 } }])
    assert.deepEqual(lighting(mask), original);
  const photo = lighting(), geometric = lighting({ curtain: true });
  assert.deepEqual(lighting({ role: 5 }), geometric);
  assert.equal(geometric.direct, photo.direct);
  assert.ok(photo.sky > geometric.sky && photo.wash < geometric.wash);
  for (const ao of [.05, .23, .64, .78, 1]) for (const corner of [0, .5, 1])
    for (const under of [0, 1]) for (const renderMask of [0, .3, 1])
      for (const curtain of [false, true]) {
        const r = lighting({ ao, corner, under, renderMask, curtain });
        assert.ok(r.direct <= 1 && r.direct >= r.sky && r.sky >= ao - 1e-9);
        assert.ok(r.wash >= .219 && r.wash <= 1);
      }
  assert.match(source, /reflectedLight\.indirectDiffuse\*=paintSky;/);
});
