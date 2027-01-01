import test from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute, Camera, Scene } from "three";
import { BRIDGE } from "../drive/street-profile.ts";
import { localFloor } from "../drive/walk-height.ts";
import { stroll } from "../drive/roam.ts";

const scale = 69;
function corner(slope = 0.03, reach = 10) {
  const g = new BufferGeometry(), rows = [];
  for (let j = -reach; j <= reach; j++) {
    const x = Math.max(j, 0), z = Math.max(-j, 0), y = j * slope;
    for (const d of [-1, 1]) rows.push(x + (j <= 0 ? d : 0), y, z + (j >= 0 ? d : 0));
  }
  g.setAttribute("position", new Float32BufferAttribute(rows.map(a => a / scale), 3));
  g.userData.tags = new Uint16Array(2 * reach + 1);
  g.userData.under = new Uint8Array(2 * reach + 1);
  return g;
}

function sample(g, x, z = 4.5) {
  const args = [g, g.getAttribute("position").count / 2 - 1, 0.5, x / scale, z / scale, 0, 0];
  let shift = 0;
  const y = localFloor(...args, (index, distance, delta) => { shift = delta; });
  assert.equal(y, localFloor(...args));
  return { floor: y, eye: y + shift };
}

test("散策中の角の内側。床の高さは正確に保ち、目線だけをつなぐ", () => {
  const g = corner();
  const a = sample(g, 4.495), b = sample(g, 4.505);
  assert.ok((b.floor - a.floor) * scale > 0.26);
  assert.ok(Math.abs(b.eye - a.eye) * scale < 0.001);
  const path = Array.from({ length: 81 }, (_, j) => 2.5 + j * 0.05);
  const ahead = path.map(x => sample(g, x));
  assert.deepEqual(path.reverse().map(x => sample(g, x)).reverse(), ahead);
  for (let i = 1; i < ahead.length; i++) {
    const h = ahead[i];
    assert.ok(Math.abs(h.eye - ahead[i - 1].eye) * scale < 0.017);
    assert.ok(Math.abs(h.eye - h.floor) * scale < 0.2);
  }
});

test("橋、高架下、標高差の大きい区間、不明な路面は混ぜない", () => {
  for (const change of [
    g => { g.userData.tags[10] = BRIDGE; },
    g => { g.userData.under[7] = 1; },
    g => { g.setAttribute("cover", new Float32BufferAttribute(Array(42).fill(1), 1)); },
    g => { delete g.userData.tags; },
    g => { delete g.userData.under; },
    g => { g.userData.footLift = () => 0.16; },
  ]) {
    const g = corner();
    change(g);
    for (const x of [4.45, 4.55]) {
      const { eye, floor } = sample(g, x);
      assert.equal(eye, floor);
    }
  }
  const high = sample(corner(0.08), 4.51);
  assert.equal(high.eye, high.floor);
});

test("散策開始時は元の高さ。立ち止まれば目線も止まり、乗り直しに補間を残さない", t => {
  const element = () => ({
    dataset: {}, classList: { add() {}, remove() {} }, style: { setProperty() {} },
    querySelector: element, focus() {},
  });
  const panel = { ...element(), append(button) { this.open = button; } };
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { createElement: element });
  for (const [key, value] of Object.entries({ window, document, matchMedia: () => ({ matches: false }) })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const g = corner(), cam = new Camera();
  const walk = stroll(panel, new Scene(), cam, () => {}, () => {});
  const key = type => window.dispatchEvent(Object.assign(new Event(type), { code: "KeyW" }));
  const step = () => walk.step(40, -Math.PI / 2, 3.6, p => sample(g, p.x * scale));
  cam.position.set(4.31 / scale, 1.47 / scale, 4.5 / scale);
  panel.open.onclick();
  step();
  assert.ok(Math.abs(cam.position.y * scale - 1.47) < 1e-8);
  key("keydown");
  for (let j = 0; j < 5; j++) step();
  key("keyup");
  const stop = cam.position.clone();
  for (let j = 0; j < 12; j++) step();
  assert.deepEqual(cam.position, stop);
  assert.equal(walk.floor, sample(g, stop.x * scale).floor);
  walk.leave();
  cam.position.set(2 / scale, 1.64 / scale, 4.5 / scale);
  panel.open.onclick();
  step();
  assert.ok(Math.abs(cam.position.y * scale - 1.64) < 1e-8);
});

test("路外の緩い坂でのみ大きい段差を許容し、別階や急坂には適用しない", () => {
  const g = corner(0.03, 22);
  const a = sample(g, 12.99, 13), b = sample(g, 13.01, 13);
  assert.ok(Math.abs(a.floor - b.floor) * scale > 0.5);
  assert.ok(Math.abs(a.eye - b.eye) * scale < 0.006);
  assert.ok(Math.abs(a.eye - a.floor) * scale < 0.36);
  const higher = corner(0.03, 22);
  higher.userData.tags[22] = BRIDGE;
  const steep = corner(0.03, 22);
  steep.getAttribute("position").setY(44, 0.14 / scale);
  for (const scene of [higher, steep, corner(0.06, 22)]) {
    const sampleAt = sample(scene, 12.99, 13);
    assert.equal(sampleAt.eye, sampleAt.floor);
  }
});

test("3区間が近い場所で二番目の候補が入れ替わっても、目線を反対側へ跳ばさない", () => {
  const g = new BufferGeometry(), rows = [];
  const side = Math.sqrt(3) * 4;
  const points = [[0, -8], [side, 4], [-side, 4], [0, -8]];
  for (let k = 0; k <= 36; k++) {
    const i = Math.min(Math.floor(k / 12), 2), f = (k - 12 * i) / 12;
    const [x, z] = points[i].map((v, j) => v + f * (points[i + 1][j] - v));
    for (const d of [-1, 1]) rows.push(x + d, k * 0.01, z);
  }
  g.setAttribute("position", new Float32BufferAttribute(rows.map(a => a / scale), 3));
  g.userData.tags = new Uint16Array(37);
  g.userData.under = new Uint8Array(37);
  const a = sample(g, -0.01, 0.04), b = sample(g, 0.01, 0.04);
  assert.ok(Math.abs(a.eye - b.eye) * scale < 0.005);
});

test("折れ目の両側に数cm差で投影されても同じ区間は二重に数えない", () => {
  const g = corner(0.02), p = g.getAttribute("position");
  for (let j = 0; j <= 10; j++) {
    for (const side of [0, 1]) {
      const i = (10 + j) * 2 + side;
      p.setZ(i, p.getZ(i) + 0.005 * Math.abs(j - 5) / scale);
    }
  }
  const a = sample(g, 4.97, 5.5), b = sample(g, 5, 5.5), c = sample(g, 5.03, 5.5);
  assert.ok((b.eye - b.floor) * scale > 0.05);
  assert.ok(Math.abs(a.eye - b.eye) * scale < 0.006);
  assert.ok(Math.abs(b.eye - c.eye) * scale < 0.006);
});
