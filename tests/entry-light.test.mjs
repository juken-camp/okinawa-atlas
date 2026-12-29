import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { entryLight, paintEntries } from "../drive/entry-light.ts";
import { elevation } from "../drive/elevations.ts";
import {
  transmission,
  verifyImage,
  surfaces,
} from "../scripts/window-transmission.mjs";

test("Packed window materials keep the original VP8, plus lossless transmission in less than 16 KB", () => {
  let bytes = 0;
  for (const name of Object.keys(surfaces)) {
    const data = readFileSync(
      new URL("../public/" + name + ".webp", import.meta.url),
    );
    const chunks = verifyImage(data, name);
    assert.ok(chunks.get("ALPH")?.length > 600);
    bytes += data.length - chunks.get("VP8 ").length - 12;
  }
  assert.ok(bytes < 16384);
});
test("Apartment and office glass excludes condenser casings, screens, plants and rails", () => {
  const rgb = Buffer.alloc(1024 * 1024 * 3, 82);
  // A gap next to a green leaf, plus a flower and a stem.
  rgb.set([32, 109, 24], 3 * (64 + 156 * 1024));
  rgb.set([151, 10, 50], 3 * (294 + 416 * 1024));
  rgb.set([11, 15, 13], 3 * (749 + 156 * 1024));
  const plane = transmission("facades", rgb);
  const sample = (x, y) => plane[x + y * 1024];
  for (const [x, y] of [
    [65, 156],
    [137, 144],
    [293, 159],
    [386, 151],
    [639, 117],
    [788, 339],
    [904, 372],
    [69, 676],
    [800, 659],
    [789, 947],
  ])
    assert.ok(sample(x, y) < 185);
  for (const [x, y] of [
    [109, 145],
    [64, 156],
    [294, 416],
    [411, 168],
    [749, 156],
    [455, 72],
    [188, 321],
    [114, 740],
    [772, 705],
    [723, 600],
    [171, 790],
    [177, 86],
    [157, 415],
  ])
    assert.equal(sample(x, y), 255, [x, y].join());
});
test("Lobby downlight and pendant lights are distinct from shop glazing; no luminous mailboxes or posters", () => {
  const plane = transmission("entrances");
  const sample = (x, y) =>
    plane[Math.round((x * 1254) / 900) + Math.round((y * 1254) / 900) * 1254];
  for (const [x, y] of [
    [537, 206],
    [407, 321],
    [358, 578],
    [546, 788],
  ])
    assert.ok(sample(x, y) < 195 && sample(x, y) > 96);
  for (const [x, y] of [
    [445, 265],
    [231, 545],
    [669, 545],
    [622, 105],
  ])
    assert.ok(sample(x, y) < 64);
  for (const [x, y] of [
    [275, 335],
    [445, 353],
    [191, 37],
    [580, 603],
    [293, 807],
    [434, 477],
    [414, 122],
    [168, 154],
  ])
    assert.equal(sample(x, y), 255);
});
const panel = { family: 2, entrance: 2, edge: 0 };
const A = { x: -7, y: 4 },
  B = { x: 11, y: 4 },
  C = { x: 11, y: 11 },
  D = { x: -7, y: 11 };
test("Ground spill follows the real entrance bay including clockwise and counterclockwise rings", () => {
  const forward = entryLight([A, B, C, D], 1, panel, 8124, 10);
  assert.equal(forward.x, 6.5);
  assert.equal(forward.z, 4);
  assert.equal(forward.nz, -1);
  assert.equal(forward.nx, 0);
  const back = entryLight([B, A, D, C], -1, panel, 8124, 10);
  assert.equal(back.x, -2.5);
  assert.equal(back.nz, -1);
  for (const style of [
    panel,
    { ...panel, entrance: 1 },
    { ...panel, entrance: 3 },
    { ...panel, entrance: 4, family: 1 },
  ]) {
    for (const length of [4, 6, 9, 13, 15, 21, 26, 44, 64, 152]) {
      const u = 0.6 * length,
        v = 0.8 * length;
      const a = entryLight(
        [A, { x: A.x + u, y: A.y + v }, C],
        1,
        style,
        200,
        6,
      );
      const wall = elevation(style, 200, 0, length, 6);
      const bay = Math.floor(Math.min(62, wall.span / 2));
      assert.ok(Math.abs(((a.x - A.x) / u) * wall.span - 0.5 - bay) < 1e-9);
      assert.ok(Math.abs(((a.z - A.y) / v) * wall.span - 0.5 - bay) < 1e-9);
      assert.ok(Math.abs(a.nx * 0.8 - a.nz * 0.6 - 1) < 1e-9);
      assert.ok(a.power > 0 && a.power <= 0.54);
    }
  }
});
test("No invented pools for blank service returns, distant walls or absent frontage metadata", () => {
  for (const change of [
    { industrial: true },
    { edge: -1 },
    { edge: 4 },
    { entrance: 0 },
    { entrance: 5 },
  ])
    assert.equal(
      entryLight([A, B, C, D], 1, { ...panel, ...change }, 500, 10),
      undefined,
    );
  assert.equal(entryLight([A, B, C, D], 1, panel, 500, 2), undefined);
  assert.equal(
    entryLight([{ x: 3, y: 0 }, { x: 6, y: 0 }, C, D], 1, panel, 500, 5),
    undefined,
  );
  assert.equal(
    entryLight(
      [A, B, C, D].map(({ x, y }) => ({ x: x + 105, y })),
      1,
      panel,
      500,
      6,
    ),
    undefined,
  );
});
test("A single local footprint leaves the day field in unassociated RGB, and restores the drawing state", () => {
  const p = entryLight([A, B, C, D], 1, panel, 800, 10);
  const fades = [];
  let level = 0,
    painted = 0;
  const ctx = {
    save() {
      level++;
    },
    restore() {
      level--;
    },
    transform(a, b, c, d, x, y) {
      assert.equal(a * d - b * c, 1);
      assert.equal(x, 6.5);
      assert.equal(y, 4);
    },
    scale(x, y) {
      assert.ok(x < 3 && y < 3);
    },
    createRadialGradient() {
      return {
        addColorStop(_, value) {
          fades.push(parseFloat(value.split(",").pop()));
        },
      };
    },
    fillRect(x, y, w, h) {
      painted++;
      assert.equal(this.globalCompositeOperation, "destination-out");
      assert.ok(y > -0.1 && y + h > 1);
    },
  };
  paintEntries(ctx, [p]);
  assert.equal(level, 0);
  assert.equal(painted, 1);
  assert.equal(fades[0], p.power);
  assert.equal(fades.at(-1), 0);
  for (let i = 1; i < fades.length; i++) assert.ok(fades[i] < fades[i - 1]);
});
