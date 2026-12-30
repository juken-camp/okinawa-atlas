import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { pedestrians } from "../drive/pedestrians.ts";

const body = Uint8Array.from(
  gunzipSync(readFileSync("public/kokusai/walkers.bin")),
).buffer;
const group = new T.Group();
pedestrians(
  group,
  () => 0,
  () => 0,
  () => false,
  new T.MeshBasicMaterial(),
  { body, shadows: [] },
  Array.from({ length: 4 }, () => new T.Texture()),
);
const bytes = new DataView(body);
let offset = 0;
const people = group.children.slice(0, 4).map(({ geometry }, style) => {
  const base = geometry.attributes.position;
  const original = Array.from({ length: base.count }, (_, i) => {
    const at = offset + 8 + 12 * i;
    return {
      x: bytes.getInt16(at, true) / 1e4,
      y: bytes.getInt16(at + 2, true) / 1e4,
      z: bytes.getInt16(at + 4, true) / 1e4,
      arm: bytes.getUint8(at + 10),
      tag: bytes.getUint8(at + 11),
      i,
    };
  });
  offset += 8 + base.count * 12 + 2 * bytes.getUint32(offset + 4, true);
  return { style, base, original, poses: geometry.morphAttributes.position };
});
assert.equal(people.length, 4);
assert.equal(offset, body.byteLength);

test("両手の指先が掌に向かって曲がり、手首は元の形を保つ", () => {
  for (const { style, original, base } of people) {
    const compact = style % 2;
    const height = compact ? 0.771 : 0.776;
    const unit = compact ? 0.85 : 1;
    for (const side of [-1, 1]) {
      const hand = original.filter(
        (p) => p.tag === 0 && side * p.x > 0.115 && p.arm > 245,
      );
      const tips = hand.filter((p) => p.y < height - 0.048 * unit);
      const wrist = hand.filter(
        (p) => p.y > height + 0.085 * unit && p.y < height + 0.15 * unit,
      );
      assert.ok(tips.length >= 20);
      assert.ok(wrist.length >= 3);
      const displacement = ({ x, y, z, i }) =>
        new T.Vector3()
          .fromBufferAttribute(base, i)
          .sub(new T.Vector3(x, y, z));
      const inward = new T.Vector3(-side * 0.83, 0, -0.56);
      const mean =
        tips.reduce((sum, t) => sum + displacement(t).dot(inward), 0) /
        tips.length;
      assert.ok(mean > 0.009 && mean < 0.038);
      for (const p of wrist) assert.ok(displacement(p).length() < 0.00001);
      for (const p of tips) assert.ok(displacement(p).length() < 0.045);
    }
  }
});

// The first harmonic gives the phase of the swing even when the two
// joints reach their maxima within one interval between poses.
function phase(series) {
  const f = (2 * Math.PI) / series.length;
  const project = (wave) => series.reduce((n, x, i) => n + x * wave(i * f), 0);
  return Math.atan2(project(Math.sin), project(Math.cos));
}

test("上腕が切り返した少し後に肘が伸び縮みし、前に振る手が肩の幅に戻る", () => {
  const pitch = (a, b) => Math.atan2(b.z - a.z, a.y - b.y);
  for (const { style, original, base, poses } of people) {
    const compact = style % 2;
    for (const side of [-1, 1]) {
      // Approximate each joint by the motion of a ring of the mesh.
      const joint = (x, y, z, height) => {
        const ring = original.filter(
          (p) =>
            p.arm > 91 &&
            Math.abs(p.y - y) < height &&
            Math.abs(side * p.x - x) < 0.058,
        );
        assert.ok(ring.length >= 3);
        return poses.map((pose) => {
          const motion = new T.Vector3();
          for (const { i } of ring) {
            const old = new T.Vector3().fromBufferAttribute(base, i);
            motion.add(new T.Vector3().fromBufferAttribute(pose, i).sub(old));
          }
          return motion
            .divideScalar(ring.length)
            .add(new T.Vector3(side * x, y, z));
        });
      };
      const shoulder = joint(0.204, compact ? 1.29 : 1.37, 0, 0.058);
      const elbow = joint(0.207, compact ? 0.992 : 1.051, 0, 0.05);
      const wrist = joint(
        compact ? 0.217 : 0.244,
        compact ? 0.842 : 0.872,
        0.043,
        0.032,
      );
      const upper = shoulder.map((s, i) => pitch(s, elbow[i]));
      const flex = elbow.map((e, i) => pitch(e, wrist[i]) - upper[i]);
      const lag = phase(flex) - phase(upper);
      const delay = Math.atan2(Math.sin(lag), Math.cos(lag));
      assert.ok(delay > 0.05 && delay < 0.45);
      const reach = wrist.map((v, i) => v.z - shoulder[i].z);
      const front = reach.indexOf(Math.max(...reach));
      assert.ok(Math.abs(wrist[front].x - shoulder[front].x) < 0.025);
    }
  }
});
