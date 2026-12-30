import assert from "node:assert/strict";
import { test } from "node:test";
import { BRIDGE, SIDEWALK, UNPAVED } from "../../drive/street-profile.ts";
import { network } from "../../drive/roads/network.ts";
import { join } from "../../drive/roads/branches.ts";
import { continuation } from "../../drive/roads/continuation.ts";

function bend({
  reverse = false,
  layer = 1,
  base = 60,
  rise = 3,
  extra = [],
  mark = () => {},
  tip = {},
} = {}) {
  const b = [6, -1, 0, 0, 0, BRIDGE, { layer }],
    node = 31 / 69;
  const a = [6, 0, 0, node, 0, 0];
  const c = reverse
    ? [6, 48 / 69, rise / 69, node, 0, 0]
    : [6, node, 0, 48 / 69, rise / 69, 0];
  const { links } = network([b, a, c, ...extra]);
  const bridge = links.get(b),
    near = links.get(a),
    far = links.get(c);
  mark(bridge, near, far);
  const samples = [
    { index: 0, m: 0, x: -1, z: 0, dx: 1, dz: 0, forward: true },
    {
      index: 1,
      m: 69,
      x: 0,
      z: 0,
      dx: 1,
      dz: 0,
      bits: BRIDGE,
      forward: true,
      link: bridge,
      ...tip,
    },
  ];
  const terrain = [[], [], []];
  const geo = {
    userData: {},
    attributes: { position: { count: 4, getY: () => 80 / 69 } },
  };
  const grade = continuation(samples, geo, () => base / 69, terrain);
  const cross = join(near, near.b);
  function sample(f, along = 0) {
    const x = node + (f * cross.x + along) / 69,
      z = (f * cross.z) / 69;
    return [near, far].map((e) => grade(x, z, e, base / 69 + 0.00095));
  }
  return { sample, terrain };
}

test("mitre after a raised bridge keeps one edge in either way order", () => {
  for (const reverse of [false, true]) {
    const { sample, terrain } = bend({ reverse }),
      prior = bend({ reverse, layer: 0 });
    assert.deepEqual(terrain, prior.terrain);
    for (const f of [-1, -0.5, -0.25, 0, 0.25, 0.5, 1]) {
      const [a, b] = sample(f),
        [u, v] = prior.sample(f);
      assert.ok(Number.isFinite(a) && a === b);
      assert.ok(
        Math.abs(a - u) * 69 <= 0.0141 && Math.abs(b - v) * 69 <= 0.0561,
      );
      assert.deepEqual(sample(f, 0.002), prior.sample(f, 0.002));
    }
    assert.ok(
      [-1, 1].some((f) => {
        const [a, b] = prior.sample(f);
        return Math.abs(a - b) * 69 > 0.05;
      }),
    );
  }
});

test("no propagation across traffic layers, forks, resolved spans or broad gaps", () => {
  for (const options of [
    { rise: 6 },
    { base: 2 },
    { extra: [[6, 31 / 69, 0, 31 / 69, 1, 0]] },
    { tip: { span: {} } },
    { tip: { bankPath: true } },
    ...[SIDEWALK, BRIDGE, UNPAVED].map((bits) => ({
      mark: (b, n, f) => {
        f.bits = bits;
      },
    })),
    {
      mark: (b, n, f) => {
        n.fill = {};
      },
    },
    {
      mark: (b, n, f) => {
        f.detail = { layer: 1 };
      },
    },
    {
      mark: (b, n, f) => {
        f.width = 6.5;
      },
    },
  ]) {
    const after = bend(options),
      prior = bend({ ...options, layer: 0 });
    for (const t of [-1, -0.5, 0, 0.5, 1])
      assert.deepEqual(after.sample(t), prior.sample(t));
  }
});
