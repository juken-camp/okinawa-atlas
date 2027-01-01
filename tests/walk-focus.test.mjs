import test from 'node:test';
import assert from 'node:assert/strict';
import { Float32BufferAttribute, Vector3 } from 'three';
import { cameraPath, wrap } from '../drive/journey-camera.ts';
import { walkFocus } from '../drive/walk-focus.ts';

function trial(gap = 5, lateral = gap, rotation = 0) {
  const points = [[0, 36], [0, 0], [-gap, 0], [-gap, -36]]
    .map(([x, z]) => new Vector3(x / 69, 0, z / 69)
      .applyAxisAngle(new Vector3(0, 1, 0), rotation));
  const length = 72 + Math.abs(gap);
  const offsets = [];
  for (let i = 0; i <= length; i++) {
    const d = i <= 36 ? lateral : 0;
    offsets.push(d, d);
  }
  const focus = walkFocus({ points, length, ...cameraPath(points) });
  return { length, focus, offset: new Float32BufferAttribute(offsets, 1) };
}

test('a continuous footway through a short map jog keeps the exit in view on either side', () => {
  for (const side of [1, -1]) {
    for (const direction of [0, 1.5, -2.6, 3.1]) {
      const { focus, offset } = trial(5 * side, 5 * side, direction);
      const yaw = wrap(direction + side * Math.PI / 2);
      const exit = focus.heading(offset, 0.5, yaw, 0);
      assert.ok(Math.abs(wrap(direction - exit)) < Math.PI / 9);
      assert.equal(focus.heading(offset, 0.5, yaw, 1), yaw);
      assert.equal(focus.heading(offset, 0, yaw, 0), yaw);
      assert.equal(focus.heading(offset, 1, yaw, 0), yaw);
      assert.equal(focus.heading(offset, 0.5, direction + Math.PI, 0), direction + Math.PI);
    }
  }
});

test('keep actual crossings, ordinary corners and ambiguous samples unchanged', () => {
  for (const side of [0, 1.6, -5, 8, NaN]) {
    const { focus, offset } = trial(5, side);
    assert.equal(focus.heading(offset, 0.5, 1.45, 0), 1.45);
  }
  assert.equal(trial(18).focus, undefined);
  const points = [new Vector3(0, 0, 1), new Vector3(), new Vector3(1, 0, 0)];
  assert.equal(walkFocus({ length: 138, points, ...cameraPath(points) }), undefined);
});

test('late sidewalk data can settle before paint without rotating a paused view', () => {
  const { focus, offset } = trial();
  const flat = trial(5, 0).offset;
  const frame = (sample, t = 0.5, lift = 0) => focus.heading(sample, t, 1.5, lift);
  assert.equal(frame(flat), 1.5);
  const ready = frame(offset);
  assert.ok(ready < 0.3);
  focus.painted();
  assert.equal(frame(flat), ready);
  focus.painted();
  assert.equal(frame(flat, 0.5, 1), 1.5);
  focus.painted();
  assert.equal(frame(flat), ready);
  focus.painted();
  frame(flat, 0);
  focus.painted();
  assert.equal(frame(flat), 1.5);
  focus.painted();
  assert.equal(frame(offset), 1.5);
});

test('a lift on a sidewalk jog follows the short arc to the overhead bearing', () => {
  const { focus, offset } = trial();
  const level = 1.35, upper = 0.32;
  const at = (s) => {
    const rise = s * (upper - level);
    const bearing = focus.heading(offset, 0.5, level + rise, s, rise);
    focus.painted();
    return bearing;
  };
  const first = at(0);
  for (let i = 0; i <= 40; i++) {
    const s = 1 - Math.abs(i - 20) / 20;
    assert.ok(Math.abs(at(s) - first - s * (upper - first)) < 1e-10);
  }
});
