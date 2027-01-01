import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { pedestrians } from "../drive/pedestrians.ts";
import { walkFlow, walkingDistance } from "../drive/walk-flow.ts";

const group = new T.Group();
const body = Uint8Array.from(
  gunzipSync(readFileSync("public/kokusai/walkers.bin")),
).buffer;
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
  const n = bytes.getUint32(offset, true);
  const column = (k) =>
    Uint8Array.from({ length: n }, (_, i) =>
      bytes.getUint8(offset + 8 + 12 * i + k),
    );
  const arm = column(10),
    tag = column(11);
  offset += 8 + 12 * n + 2 * bytes.getUint32(offset + 4, true);
  return {
    base: geometry.attributes.position,
    poses: geometry.morphAttributes.position,
    cloth: geometry.attributes.garment.array,
    index: geometry.index.array,
    arm,
    tag,
    style,
  };
});

test("４体の衣服の縫い目と手首・靴が歩行で伸び過ぎない", () => {
  // Ignore duplicated UV seam positions and edges shorter than 8 mm.
  // Count each undirected edge once per pose, including the longest stride.
  const bands = {
    shoe: { limit: 0.01, n: 0, over: 0 },
    wrist: { limit: 0.03, n: 0, over: 0 },
    sleeve: { limit: 0.12, n: 0, over: 0 },
    lower: { limit: 0.2, n: 0, over: 0 },
  };
  const cuff = { limit: 0.21, n: 0, over: 0 };
  function record(b, strain) {
    b.n++;
    if (strain > b.limit) b.over++;
  }
  const length = (p, a, b) =>
    Math.hypot(
      p.getX(a) - p.getX(b),
      p.getY(a) - p.getY(b),
      p.getZ(a) - p.getZ(b),
    );
  for (const { base, poses, cloth, index, arm, tag, style } of people) {
    const seen = new Set();
    for (let i = 0; i < index.length; i++) {
      const a = index[i],
        b = index[i % 3 === 2 ? i - 2 : i + 1];
      const key = Math.min(a, b) * base.count + Math.max(a, b);
      if (seen.has(key)) continue;
      seen.add(key);
      const rest = length(base, a, b);
      if (rest <= 0.008) continue;
      const y = Math.max(base.getY(a), base.getY(b));
      const armWeight = Math.min(arm[a], arm[b]) / 255;
      const band =
        tag[a] === 3 && tag[b] === 3 && y < 0.12
          ? bands.shoe
          : armWeight > 0.8 && y < (style % 2 ? 0.89 : 0.98)
            ? bands.wrist
            : cloth[a] === 1 && cloth[b] === 1 && armWeight > 0.4
              ? bands.sleeve
              : cloth[a] === -1 && cloth[b] === -1
                ? bands.lower
                : null;
      if (!band) continue;
      for (const pose of poses) {
        const ratio = length(pose, a, b) / rest;
        assert.ok(ratio > 0 && ratio < 2);
        const strain = Math.abs(ratio - 1);
        record(band, strain);
        if (band === bands.lower && y < 0.22) record(cuff, strain);
      }
    }
  }
  assert.ok(cuff.n > 4000 && cuff.over / cuff.n < 0.05);
  for (const band of Object.values(bands)) {
    assert.ok(band.n > 10000);
    assert.ok(band.over / band.n < 0.05);
  }
});

test("４体両足で踵からつま先に体重が移り、接地中に靴が滑らない", () => {
  for (const { base, poses, tag } of people) {
    const n = poses.length;
    for (const side of [-1, 1]) {
      const shoe = [];
      for (let i = 0; i < base.count; i++)
        if (tag[i] === 3 && side * base.getX(i) > 0 && base.getY(i) < 0.055)
          shoe.push(i);
      const heel = shoe.filter((i) => base.getZ(i) < 0);
      const ball = shoe.filter((i) => base.getZ(i) > 0.115);
      const frame = (f) => poses[(f + (side < 0 ? n / 2 : 0)) % n];
      const gap = (part, f) => Math.min(...part.map((i) => frame(f).getY(i)));
      assert.ok(gap(heel, 0) < 0.001 && gap(ball, 0) > 0.012);
      for (const f of [2, 3, 4])
        assert.ok(gap(heel, f) < 0.003 && gap(ball, f) < 0.003);
      assert.ok(gap(ball, n / 2) < 0.001 && gap(heel, n / 2) > 0.03);

      for (let f = 0; f < n; f++) {
        const a = frame(f),
          b = frame(f + 1);
        for (const i of shoe) {
          // Add the actor's forward translation, including the wrap.
          const dz = b.getZ(i) - a.getZ(i) + 1.14 / n;
          if (f >= n / 2) {
            // Bound the last approach without moving the jerk to toe-off.
            const limit = f === n - 1 ? 0.08 : f === n / 2 ? 0.1 : 0.31;
            assert.ok(dz > 0 && dz < limit);
            continue;
          }
          // Only the portion of a linear morph within 3 mm of the ground
          // counts. A rising heel is allowed to travel over a planted toe.
          const low = Math.min(a.getY(i), b.getY(i));
          const high = Math.max(a.getY(i), b.getY(i));
          if (low >= 0.003) continue;
          const contact = high <= 0.003 ? 1 : (0.003 - low) / (high - low);
          assert.ok(Math.abs(dz) * contact < 0.0007);
        }
      }
    }
  }
});

// Estimate a joint from a ring of nearby vertices. Remove their resting
// offset before averaging, so UV duplication doesn't shift the centre.
function marker(person, side, height, across, depth, width, halfHeight, arm) {
  const { base, poses } = person;
  const ring = [];
  for (let i = 0; i < base.count; i++)
    if (
      Math.abs(base.getY(i) - height) < halfHeight &&
      Math.abs(side * base.getX(i) - across) < width &&
      (arm ? person.arm[i] > 0.36 * 255 : person.arm[i] < 0.22 * 255)
    )
      ring.push(i);
  assert.ok(ring.length >= 3);
  const samples = poses.map((p) => {
    const d = new T.Vector3();
    for (const i of ring) {
      d.y += p.getY(i) - base.getY(i);
      d.z += p.getZ(i) - base.getZ(i);
    }
    d.divideScalar(ring.length);
    d.y += height;
    d.z += depth;
    return d;
  });
  return (phase) => {
    const t = phase * samples.length,
      i = Math.floor(t);
    return samples[i].clone().lerp(samples[(i + 1) % samples.length], t - i);
  };
}
const direction = (a, b) => Math.atan2(b.z - a.z, a.y - b.y);

test("体格の違う４体で速歩きの補間中も膝は前、肘は後ろへ曲がる", () => {
  const fast = walkFlow(333).sort(
    (a, b) => b.pace + b.reach * b.rate - (a.pace + a.reach * a.rate),
  )[0];
  const peak = (2 * Math.PI - fast.phase) / fast.rate;
  assert.ok(fast.pace + fast.reach * fast.rate > 1.43);
  const heights = [];
  for (const person of people) {
    const compact = person.style % 2 === 1,
      hip = compact ? 0.85 : 0.92,
      axis = compact ? 0.007 : 0.019;
    let maxHip = -Infinity,
      maxShoulder = -Infinity;
    for (const side of [-1, 1]) {
      const leg = (height) =>
        marker(person, side, height, 0.096, axis, 0.064, 0.037, false);
      const H = leg(hip),
        K = leg((hip + 0.085) * 0.5),
        A = leg(0.085);
      const S = marker(
        person,
        side,
        compact ? 1.29 : 1.37,
        0.204,
        axis,
        0.058,
        0.058,
        true,
      );
      const E = marker(
        person,
        side,
        compact ? 0.992 : 1.051,
        0.207,
        axis,
        0.058,
        0.05,
        true,
      );
      const W = marker(
        person,
        side,
        hip - 0.09,
        0.216,
        axis + 0.043,
        0.058,
        0.04,
        true,
      );
      let flex = 0,
        extended = Infinity;
      // Two seconds at 60 Hz, including the fastest point of this walk.
      for (let f = -60; f <= 60; f++) {
        const phase = T.MathUtils.euclideanModulo(
          walkingDistance(fast, peak + f / 60) / 1.14,
          1,
        );
        const h = H(phase),
          k = K(phase),
          a = A(phase),
          s = S(phase),
          e = E(phase),
          w = W(phase);
        maxHip = Math.max(maxHip, h.y);
        maxShoulder = Math.max(maxShoulder, s.y);
        const knee = direction(h, k) - direction(k, a);
        const elbow = direction(e, w) - direction(s, e);
        assert.ok(knee > 0.1 && knee < 1.15);
        assert.ok(elbow > 0.04 && elbow < 0.75);
        flex = Math.max(flex, elbow);
        extended = Math.min(extended, elbow);
      }
      assert.ok(flex - extended > 0.12);
      assert.ok((W(0.5).z - W(0).z) * side > 0.24);
    }
    heights.push([maxHip, maxShoulder]);
  }
  for (const marker of [0, 1]) {
    assert.ok(
      Math.min(heights[0][marker], heights[2][marker]) -
        Math.max(heights[1][marker], heights[3][marker]) >
        0.05,
    );
  }
});

test("靴と足首から太腿まで左右の脚の間に隙間がある", () => {
  // Both feet use identical weights between poses, so the smaller gap
  // at the endpoints bounds the gap throughout interpolation.
  for (const { base, poses, style } of people) {
    const hip = style % 2 ? 0.85 : 0.92;
    for (const pose of poses) {
      for (const [top, minimum] of [
        [0.22, 0.055],
        [hip - 0.17, 0.015],
      ]) {
        let left = -Infinity,
          right = Infinity;
        for (let i = 0; i < base.count; i++) {
          if (base.getY(i) >= top) continue;
          const x = pose.getX(i);
          if (base.getX(i) < 0) left = Math.max(left, x);
          else right = Math.min(right, x);
        }
        assert.ok(Number.isFinite(right - left) && right - left > minimum);
      }
    }
  }
});

test("手の内側が腰の衣服を突き抜けない", () => {
  // Cast from outside through the inner palm towards the waist. Unlike
  // overlapping bounding boxes this allows an arm to swing past the hip.
  const ray = new T.Ray(),
    a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    hit = a.clone();
  for (const { base, poses, index, cloth, arm, style } of people) {
    for (const side of [-1, 1]) {
      const hip = style % 2 ? 0.85 : 0.92;
      const hand = Array.from({ length: base.count }, (_, i) => i)
        .filter(
          (i) =>
            arm[i] > 0.92 * 255 &&
            base.getX(i) * side > 0 &&
            base.getY(i) < hip + 0.12,
        )
        .sort((i, j) => side * (base.getX(i) - base.getX(j)))
        .slice(0, 12);
      assert.equal(hand.length, 12);
      ray.direction.set(-side, 0, 0);
      let raysHit = 0;
      for (const pose of poses) {
        for (let k = 0; k < index.length; k += 3) {
          if (cloth[index[k]] !== -1) continue;
          a.fromBufferAttribute(pose, index[k]);
          b.fromBufferAttribute(pose, index[k + 1]);
          c.fromBufferAttribute(pose, index[k + 2]);
          if (
            Math.max(a.y, b.y, c.y) < hip - 0.33 ||
            Math.max(a.x * side, b.x * side, c.x * side) < 0.05
          )
            continue;
          for (const i of hand) {
            ray.origin.set(side, pose.getY(i), pose.getZ(i));
            if (ray.intersectTriangle(a, b, c, false, hit)) {
              raysHit++;
              assert.ok((pose.getX(i) - hit.x) * side > 0.004);
            }
          }
        }
      }
      assert.ok(raysHit > 0);
    }
  }
});

test("２体目の長い前髪が目を隠さず、靴下が裾から突き出さない", () => {
  const { base, poses, tag, cloth, index } = people[1];
  const ray = new T.Ray(),
    a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    hit = a.clone();
  function distance(select, pose = base) {
    let d = Infinity;
    for (let k = 0; k < index.length; k += 3) {
      if (!select(index[k])) continue;
      a.fromBufferAttribute(pose, index[k]);
      b.fromBufferAttribute(pose, index[k + 1]);
      c.fromBufferAttribute(pose, index[k + 2]);
      if (ray.intersectTriangle(a, b, c, false, hit))
        d = Math.min(d, hit.distanceTo(ray.origin));
    }
    return d;
  }
  const eyes = [];
  for (let i = 0; i < base.count; i++)
    if (tag[i] === 4) eyes.push(base.getY(i));
  const y = eyes.reduce((sum, v) => sum + v, 0) / eyes.length;
  for (const side of [-1, 1]) {
    for (const x of [0.02, 0.03, 0.04]) {
      ray.origin.set(x * side, y, 0.22);
      ray.direction.set(0, 0, -1);
      assert.ok(distance((i) => tag[i] === 4) < distance((i) => tag[i] === 2));
    }
    // Cast outwards from inside the sock. Track the centre of each
    // ring through the bend instead of casting from a stationary ankle.
    const sock = [];
    for (let i = 0; i < base.count; i++)
      if (tag[i] === 3 && base.getY(i) >= 0.135 && base.getX(i) * side > 0)
        sock.push(i);
    assert.ok(sock.length >= 35);
    const shift = new T.Vector3();
    for (const i of sock) {
      const ring = sock.filter(
        (j) => Math.abs(base.getY(i) - base.getY(j)) < 0.03,
      );
      for (const pose of [base, ...poses]) {
        shift.set(0, 0, 0);
        for (const j of ring)
          shift
            .add(a.fromBufferAttribute(pose, j))
            .sub(b.fromBufferAttribute(base, j));
        ray.origin
          .set(0.096 * side, base.getY(i), 0.005)
          .addScaledVector(shift, 1 / ring.length);
        ray.direction.fromBufferAttribute(pose, i).sub(ray.origin);
        const r = ray.direction.length();
        ray.direction.normalize();
        const d = distance((k) => cloth[k] === -1 && base.getY(k) < 0.35, pose);
        assert.ok(Number.isFinite(d) && d > r + 0.001);
      }
    }
  }
});

test("同じ骨格の服装違いでも肩幅と前傾が異なり、視線が動いても顔の幅は一定", () => {
  const average = (values) => values.reduce((sum, n) => sum + n, 0) / values.length;
  const shape = people.map(({ style, arm, tag, base, poses }) => {
    const shoulder = style % 2 ? 1.29 : 1.37;
    const hip = style % 2 ? 0.85 : 0.92;
    const ids = Array.from({ length: base.count }, (_, i) => i);
    const ring = (y, x, joint) => [-1, 1].map((side) => {
      const points = ids.filter((i) =>
        Math.abs(base.getY(i) - y) < 0.055 &&
        Math.abs(side * base.getX(i) - x) < 0.055 &&
        (joint ? arm[i] > 91 : arm[i] < 55),
      );
      assert.ok(points.length > 2);
      return poses.map((pose) => {
        const target = new T.Vector3();
        for (const i of points) {
          target.add(new T.Vector3().fromBufferAttribute(pose, i));
          target.sub(new T.Vector3().fromBufferAttribute(base, i));
        }
        return target.divideScalar(points.length).add(new T.Vector3(side * x, y, 0));
      });
    });
    const [left, right] = ring(shoulder, 0.204, true);
    const [a, b] = ring(hip, 0.096, false);
    const widths = left.map((s, f) => s.distanceTo(right[f]));
    const pitch = left.map((s, f) => Math.atan2(
      s.z + right[f].z - a[f].z - b[f].z,
      s.y + right[f].y - a[f].y - b[f].y,
    ));
    const eyes = [-1, 1].map((side) => ids.filter((i) =>
      tag[i] === 4 && side * base.getX(i) > 0,
    ));
    const gaze = poses.map((pose) => {
      const [near, far] = eyes.map((part) => {
        const center = new T.Vector3();
        for (const i of part) center.add(new T.Vector3().fromBufferAttribute(pose, i));
        return center.divideScalar(part.length);
      });
      return far.sub(near);
    });
    const span = gaze.map((axis) => axis.length());
    assert.ok(Math.min(...widths) > 0.35 && Math.max(...widths) < 0.47);
    assert.ok(Math.max(...widths) - Math.min(...widths) < 0.013);
    assert.ok(Math.min(...span) > 0.056 && Math.max(...span) < 0.07);
    assert.ok(Math.max(...span) - Math.min(...span) < 0.0003);
    // Smooth side-to-side head movement, including the loop boundary.
    assert.ok(gaze.some((axis) => Math.abs(axis.y) > 0.0006));
    for (let i = 0; i < gaze.length; i++)
      assert.ok(gaze[i].angleTo(gaze[(i + 1) % gaze.length]) < 0.035);
    return { width: average(widths), lean: average(pitch) };
  });
  for (const [i, j] of [[0, 2], [1, 3]]) {
    assert.ok(Math.abs(shape[i].width - shape[j].width) > 0.018);
    assert.ok(Math.abs(shape[i].lean - shape[j].lean) > 0.035);
  }
});
