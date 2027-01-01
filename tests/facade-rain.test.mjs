import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Exercise the actual scalar shader equations. No GPU or sample images
// are required for the material guards and distance cutoffs.
const source = (base) => readFileSync(new URL("../drive/" + base + ".ts", import.meta.url), "utf8");
const wall = source("streets");
const bays = source("facade-shader");
const clamp = (x, a, b) => Math.min(Math.max(a, x), b);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const builtins = { abs: Math.abs, max: Math.max, min: Math.min, clamp, smoothstep,
  fract: x => x - Math.floor(x), step: (a, x) => Number(x >= a) };
const scalar = (args, code) => Function(...Object.keys(builtins),
  '"use strict";return (' + args + ')=>{' + code.replaceAll("float ", "let ") + "}"
)(...Object.values(builtins));
const base = {
  pane: 0, hasEntry: 0, renderMask: 1, role: 0, fadeRC: 1,
  salt: .96, shadeID: .6, modUV: { x: .06 },
  spout: { x: 0, y: .041 }, pixel: { x: .01, y: .01 },
};
const film = scalar("{" + Object.keys(base).join(",") + "}",
  "let porousFilm=0,streak=.174,rainGloss=0,drip=0,splash=0;" +
  wall.slice(wall.indexOf("float renderFace="), wall.indexOf("vec3 tide="))
    .replace("dot(normalWall,viewMatrix[2].xyz)", "0.") +
  "}return porousFilm;"
);
const at = (changes) => film({ ...base, ...changes });

test("窓端の雨筋は水切りの下だけ。幅の狭い遠景、塗り直した面と扉やガラスには乗らない", () => {
  assert.ok(at({}) > .1 && at({}) <= 1);
  for (const v of [133, 135, 136, 149, 154, 160, 214])
    assert.equal(at({ pane: 2 * (1 - v / 255) }), 0);
  for (const p of [{ role: 6 }, { hasEntry: 1 }, { renderMask: 0 }, { fadeRC: 0 },
    { salt: .05 }, { spout: { x: .17, y: .04 } }, { spout: { x: 0, y: -.01 } },
    { pixel: { x: .046, y: .01 } }]) assert.equal(at(p), 0);
});

test("白い壁の室外機と縦配管は推定の雨筋から保護する", () => {
  const block = bays.match(/float unit=[^;]+;\s*renderMask=[^;]+;\s*renderMask\s*\*=[^;]+;/);
  assert.ok(block);
  const mask = scalar("px, storeyY, upper", "let renderMask;" + block[0] + "return renderMask;");
  assert.equal(mask(245, .1, 1), 1);
  assert.equal(mask(108, .1, 0), 1);
  for (const x of [74, 108, 141]) assert.equal(mask(x, .137, 1), 0);
  for (const x of [10, 180, 184, 501])
    for (const y of [.01, .21, .84]) assert.equal(mask(x, y, 1), 0);
});
