import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  MeshStandardMaterial,
  PlaneGeometry,
  Texture,
} from "three";
import { channelColour, shorePaint } from "../../drive/roads/shore-paint.ts";
import { bridgeCells, shoreCells } from "../../drive/roads/offshore.ts";
import { shoreEdges } from "../../drive/roads/foreshore.ts";

const vertex = "#include <begin_vertex>";
const water = "water=mix(water,seaSide,tideCoverage);";
const old =
  "float ripples=(earth.r-.77)*(1.-smoothstep(.09,.54,length(fwidth(xy))));";

test("内陸の地形では水陸判定と標高を変えず、波だけに鏡像を使う", () => {
  const g = new PlaneGeometry();
  const mat = new MeshStandardMaterial({ map: new CanvasTexture({}) });
  const original = mat.onBeforeCompile,
    key = mat.customProgramCacheKey();
  const dispose = channelColour(g, mat);
  const shader = { vertexShader: vertex, fragmentShader: water + "\n" + old };
  mat.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /float ripples=\(grain-/);
  assert.match(shader.fragmentShader, /water>0\. \? textureGrad/);
  assert.equal(shader.vertexShader, vertex);
  assert.equal(shader.fragmentShader.split("vec2 wave")[0].trim(), water);
  assert.doesNotMatch(shader.fragmentShader, /channelWater|roadTide|seaClip/);
  assert.equal(g.attributes.channelWater, undefined);
  assert.notEqual(mat.customProgramCacheKey(), key);
  dispose();
  assert.equal(mat.onBeforeCompile, original);
  assert.equal(mat.customProgramCacheKey(), key);
  mat.map.dispose();
  mat.map = new Texture();
  assert.equal(channelColour(g, mat), undefined);
  mat.map.dispose();
  mat.dispose();
  g.dispose();
});

test("後着の海岸データは内陸の波処理を一度だけ置き換える", () => {
  const deck = () => 0;
  const road = new BufferGeometry();
  road.userData.deck = deck;
  road.setAttribute(
    "position",
    new Float32BufferAttribute([0, 1, 2, 0, 1, 2], 3),
  );
  const tile = new PlaneGeometry();
  tile.setAttribute("position", new Float32BufferAttribute([0, 0, 2], 3));
  const mat = new MeshStandardMaterial({ map: new CanvasTexture({}) });
  const original = mat.onBeforeCompile;
  shorePaint(tile, deck, 0, 0, 0, 0);
  const off = channelColour(tile, mat);
  const lake = mat.customProgramCacheKey();
  shoreCells(deck, shoreEdges(new Map([["bay", { coast: [-4, 0, 8, 0] }]])));
  bridgeCells(road, new Map([[0, { span: {}, m: 24 }]]));
  assert.ok(tile.hasAttribute("channelWater"));
  assert.notEqual(mat.customProgramCacheKey(), lake);
  const shader = { vertexShader: vertex, fragmentShader: water + "\n" + old };
  mat.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /attribute float channelWater/);
  assert.equal(shader.fragmentShader.split("vec2 wave").length, 2);
  off();
  assert.equal(mat.onBeforeCompile, original);
  mat.map.dispose();
  mat.dispose();
  tile.dispose();
  road.dispose();
});
