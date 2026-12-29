import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { readFleet, parkFleet } from "../drive/park-fleet.ts";
import { tyreContacts } from "../drive/parked-pose.ts";
import { instanceView } from "../drive/instance-view.ts";
const packed = readFileSync("public/street/parked.bin");
const block = Uint8Array.from(gunzipSync(packed));

test("遠景車の車軸・四輪の支持点・材質は既存車と一致し、2車種を合計50KB以内に抑える", () => {
  assert.ok(packed.byteLength < 50000);
  for (const [id, g] of Object.entries(readFleet(block.buffer))) {
    const { position: p, normal, finish, color } = g.attributes;
    const contacts = tyreContacts(id);
    const tyres = contacts.map(() => Infinity);
    assert.ok(g.index.count <= 3000);
    assert.ok(p.count < 3000);
    const surface = new Set(finish.array);
    for (const tag of [0, 10, 22, 41, 42, 128, 255])
      assert.ok(surface.has(tag));
    g.computeBoundingBox();
    const dimensions = g.boundingBox.getSize(new T.Vector3());
    const [w, h, l] = id === "kei" ? [1.76, 1.79, 3.43] : [2.08, 1.54, 4.2];
    assert.ok(
      Math.abs(dimensions.x - w) < 0.035 &&
        Math.abs(dimensions.y - h) < 0.035 &&
        Math.abs(dimensions.z - l) < 0.035,
    );
    assert.equal(g.boundingBox.min.y, 0);
    for (let i = 0; i < p.count; i++) {
      const f = new T.Vector3().fromBufferAttribute(normal, i);
      assert.ok(Math.abs(f.length() - 1) < 0.013);
      if (finish.getX(i) === 0) {
        contacts.forEach(([x, z], j) => {
          if (Math.abs(p.getX(i) - x) < 0.14 && Math.abs(p.getZ(i) - z) < 0.14)
            tyres[j] = Math.min(tyres[j], p.getY(i));
        });
      }
      if (finish.getX(i) === 1) assert.equal(color.getX(i), color.getZ(i));
    }
    assert.deepEqual(tyres, [0, 0, 0, 0]);
    for (let i = 0; i < g.index.count; i += 3) {
      const a = finish.getX(g.index.getX(i));
      for (let j = 1; j < 3; j++)
        assert.equal(a, finish.getX(g.index.getX(i + j)));
    }
    g.dispose();
  }
});
test("遠景車の破損や中途のダウンロードは検出する", () => {
  for (const length of [0, 6, 82, block.byteLength - 1])
    assert.throws(() => readFleet(block.slice(0, length).buffer));
  const corrupt = block.slice();
  corrupt[1] = 0;
  assert.throws(() => readFleet(corrupt.buffer));
  const extra = new Uint8Array(block.length + 12);
  extra.set(block);
  assert.throws(() => readFleet(extra.buffer));
  const bad = block.slice();
  bad[bad.length - 2] = bad[bad.length - 1] = 255;
  assert.throws(() => readFleet(bad.buffer));
});
test("遠景車の上限は車種間で共有し、視界を往復しても姿勢・塗色・影を保持する", () => {
  const scene = new T.Scene(),
    root = new T.Group();
  scene.add(root);
  const group = parkFleet(root, readFleet(block.buffer), 3);
  assert.equal(root.children.length, 2);
  const [kei, hatch] = root.children;
  assert.equal(kei.material, hatch.material);
  const pose = [0.7, 0.025, -0.023];
  assert.ok(group.place("kei", 8, 0, 900, ...pose, 0xebe5d4));
  assert.ok(group.place("kei", 0, 0, -8, ...pose, 0xa63d32));
  assert.ok(group.place("hatch", 0, 0, -13, ...pose, 0xbec6ca));
  assert.equal(group.place("hatch", 2, 0, -10, ...pose, 0), false);
  scene.updateMatrixWorld(true);
  const clip = instanceView(),
    sun = new T.DirectionalLight(),
    eye = new T.PerspectiveCamera(70, 1, 0.1, 120);
  const c = new T.Color(),
    m = new T.Matrix4();
  for (let i = 0; i < 3; i++) {
    clip.start(scene, eye, sun, 852);
    assert.equal(kei.count, 1);
    kei.getColorAt(0, c);
    assert.equal(c.getHex(), 0xa63d32);
    kei.getMatrixAt(0, m);
    assert.equal(m.elements[14], -8);
    assert.ok(
      new T.Quaternion()
        .setFromEuler(new T.Euler(0.025, 0.7, -0.023, "YXZ"))
        .angleTo(new T.Quaternion().setFromRotationMatrix(m).normalize()) <
        0.0001,
    );
    clip.restore();
    assert.ok(kei.castShadow && kei.receiveShadow);
    assert.equal(kei.count, 2);
    kei.getColorAt(0, c);
    assert.equal(c.getHex(), 0xebe5d4);
  }
  group.clear();
  assert.equal(kei.count + hatch.count, 0);
  assert.ok(group.place("hatch", 2, 0, -20, ...pose, 0x225577));
  group.dispose();
  assert.equal(root.children.length, 0);
});
