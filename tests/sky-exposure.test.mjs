import { porchLights } from "../drive/porch-light.ts";
import { localSky, receiveBlockLight } from "../drive/block-light.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  below,
  cells,
  size,
  step,
  pitch,
  roofSamples,
  skyExposure,
} from "../drive/sky-exposure.ts";

const rectangle = (x, z, w, h, y) => ({
  ring: [
    { x, y: z },
    { x: x + w, y: z },
    { x: x + w, y: z + h },
    { x, y: z + h },
  ],
  y,
});
const render = (sites) => skyExposure(roofSamples(0, 0, 0, sites));
// Cell centre (1.5, 1.5). Four lobes face east, south, west and north.
function read(volume, level = 0, i = 32, j = 32) {
  const p = 4 * (size * (size * ((below + level) / step) + j) + i);
  return [...volume.slice(p, p + 4)];
}
test("空き地と屋上では天空を塞がず、建物の方向、高さ、距離で遮蔽が変わる", () => {
  const open = render([]);
  assert.equal(open.length, size * size * cells * 4);
  assert.ok(!open.some(Boolean));
  const wall = (y) => rectangle(9, -24, 9, 51, y);
  const tall = render([wall(16)]);
  const low = render([wall(4)]);
  const far = render([rectangle(33, -24, 9, 51, 16)]);
  assert.ok(read(tall)[0] > 175);
  assert.equal(read(tall)[2], 0);
  assert.equal(read(tall)[1], read(tall)[3]);
  assert.equal(read(tall, 16)[0], 0);
  assert.ok(read(tall)[0] > read(low)[0]);
  assert.ok(read(tall)[0] > read(tall, 8)[0]);
  assert.ok(read(tall)[0] > read(far)[0]);
});
test("重なる外形は高い方を採用し、回転・平行移動で同じ向きの遮蔽を保つ", () => {
  const a = rectangle(9, -24, 9, 51, 21);
  const b = rectangle(9, -24, 9, 51, 3);
  const c = rectangle(-24, 9, 51, 9, 21);
  assert.deepEqual(render([a, b]), render([b, a]));
  const volume = render([a]);
  assert.deepEqual(read(render([c])), [
    read(volume)[3],
    ...read(volume).slice(0, 3),
  ]);
  const data = roofSamples(pitch * 15 - 1, step * 2, 1, [
    rectangle(9 - pitch * 15 + 1, -25, 9, 51, 21 + step * 2),
  ]);
  assert.equal(data.sitesUsed, 1);
  assert.deepEqual(read(skyExposure(data), 0, 17), read(volume));
});
test("外周だけの区画、凹形の敷地、遠方、非数値で無効なセルを作らない", () => {
  const ring = [
    [6, -21],
    [21, -21],
    [21, 24],
    [6, 24],
    [6, 15],
    [15, 15],
    [15, -12],
    [6, -12],
  ].map(([x, y]) => ({ x, y }));
  const list = [
    { ring, y: 14 },
    rectangle(-800, 0, 1, 1, 42),
    rectangle(0, 0, 8, 8, NaN),
    { ring: [], y: 6 },
  ];
  const info = roofSamples(0, 0, 0, list);
  assert.equal(info.sitesUsed, 1);
  assert.equal(info.max, 14);
  assert.deepEqual(skyExposure(info), render(list.slice(0, 1)));
});

test("早送り時に古い遮蔽をアップロードせず、新しい区画と終了処理を守る", () => {
  const original = globalThis.Worker;
  let requests = [],
    worker,
    frames = 0;
  globalThis.Worker = class {
    constructor() {
      worker = this;
    }
    postMessage(data) {
      requests.push(data);
    }
    terminate() {
      this.closed = true;
    }
    finish() {
      const data = requests.shift();
      this.onmessage({
        data: {
          ...data,
          bytes: data.windows
            ? porchLights(data, skyExposure(data))
            : skyExposure(data),
          lamps: 0,
        },
      });
    }
  };
  const shader = { uniforms: {}, fragmentShader: "#include <aomap_fragment>" };
  receiveBlockLight(shader);
  const { blockCentre, blockLight, blockEvening } = shader.uniforms;
  const sky = localSky(() => frames++);
  try {
    const send = (x) =>
      sky.update(x, 0, 0, [rectangle(9, -24, 9, 51, 13)], [], []);
    assert.equal(blockCentre.value.w, 0);
    send(0);
    send(54);
    send(93);
    assert.equal(requests.length, 1);
    worker.finish();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].origin.x, 93);
    assert.equal(blockCentre.value.w, 0);
    assert.equal(sky.sites, 0);
    assert.equal(frames, 0);
    worker.finish();
    assert.equal(sky.sites, 1);
    assert.deepEqual(blockCentre.value.toArray(), [93, 0, 0, 1]);
    assert.ok(blockLight.value?.isData3DTexture);
    assert.equal(frames, 1);
    assert.equal(blockLight.value.image.depth, 14);
    assert.equal(requests.length, 0);
    sky.refresh();
    assert.equal(requests.length, 0);
    let dropped = 0;
    blockLight.value.addEventListener("dispose", () => dropped++);
    blockEvening.value = 0.23;
    sky.refresh();
    assert.ok(requests[0].windows);
    worker.finish();
    assert.equal(dropped, 1);
    assert.equal(blockLight.value.image.depth, 24);
    assert.equal(blockCentre.value.w, 2);
    blockEvening.value = 1;
    sky.refresh();
    assert.equal(requests.length, 0);
    blockEvening.value = 0;
    sky.refresh();
    assert.equal(requests[0].windows, undefined);
    worker.finish();
    assert.equal(blockLight.value.image.depth, 14);
    assert.equal(blockCentre.value.w, 1);
    send(-5000);
    assert.equal(sky.sites, 0);
    sky.dispose();
    worker.finish();
    assert.equal(worker.closed, true);
    assert.equal(frames, 3);
    assert.equal(blockLight.value, null);
    assert.equal(blockCentre.value.w, 0);
  } finally {
    sky.dispose();
    blockEvening.value = 0;
    if (original) globalThis.Worker = original;
    else delete globalThis.Worker;
  }
});
