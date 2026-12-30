import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { streetClock } from "../drive/street-clock.ts";
import { districtSounds } from "../drive/district-sound.ts";
import { stroll } from "../drive/roam.ts";
import { trafficFlow } from "../drive/flow.ts";
import { nearestPassing } from "../drive/ambience.ts";
import { shower } from "../drive/shower.ts";
import { solarTimeline } from "../drive/solar-time.ts";

const close = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, a + " vs " + b);

test("準備・停止・非表示・復帰での追いつきを防ぎ、早送りは景観の時計だけに反映", () => {
  const clock = streetClock();
  clock.reset(35);
  clock.advance(false, true, 3, 50, 0);
  assert.equal(clock.seconds, 35);
  assert.equal(clock.moving, false);
  clock.advance(true, true, 3, 50, 0);
  assert.equal(clock.seconds, 38);
  assert.equal(clock.weather, 0.05);
  clock.advance(true, false, 0, 120, 0);
  assert.equal(clock.moving, false);
  clock.advance(true, true, 0, 180, 0);
  assert.equal(clock.seconds, 38);
  assert.equal(clock.weather, 0);
  clock.advance(false, false, 0, 100, 0.1);
  assert.equal(clock.seconds, 38);
  clock.reset(7);
  assert.equal(clock.seconds, 7);
  assert.equal(clock.weather, 0);
  assert.equal(clock.moving, false);
});

// Run the real keyboard handlers and free-walking collision step without a
// renderer, browser clock, asset loader or coordinates from a user.
test("散策の実移動で雨・交通・日照・音の時計を進め、手放すか壁に着くと止める", (t) => {
  const window = new EventTarget();
  const element = () => ({
    dataset: {}, style: { setProperty() {} }, classList: { add() {}, remove() {} },
    querySelector: element, focus() {},
  });
  const doc = Object.assign(new EventTarget(), { createElement: element });
  for (const [key, value] of Object.entries({
    window, document: doc, matchMedia: () => ({ matches: false }),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  const panel = { ...element(), append(button) { this.open = button; } };
  const key = type => window.dispatchEvent(Object.assign(new Event(type), { code: "KeyW" }));
  const scene = new T.Scene(), cam = new T.PerspectiveCamera();
  scene.userData.walkWalls = [-1, -2 / 69, 1, -2 / 69];
  const clock = streetClock(), solar = solarTimeline(), showering = shower();
  const uniforms = showering.rain.material.uniforms;
  const stamp = Date.parse("2027-02-01T07:02:00+09:00");
  solar.anchor(stamp, 0);
  const flow = () => trafficFlow(120, clock.seconds, false).map(v => v.station);
  let playing = true;
  const roam = stroll(panel, scene, cam, () => { playing = false; }, () => {});
  function frame(ms = 50) {
    const walked = roam.step(ms, 0, 3.6, p => -p.z / 5);
    clock.advance(true, playing, 0, ms, walked);
    showering.update(cam.position, roam.floor, 1, clock.weather);
  }
  panel.open.onclick();
  frame();
  assert.ok(!playing && !clock.moving);
  const start = flow();
  key("keydown");
  for (let i = 0; i < 20; i++) frame();
  assert.ok(clock.moving);
  close(clock.seconds, 1);
  close(uniforms.elapsed.value, 1);
  close(roam.metres, 1);
  close(roam.floor * 69, 0.2);
  assert.ok(Math.abs(uniforms.eyeHeight.value - 1.61) < 0.028);
  assert.notDeepEqual(flow(), start);
  assert.equal(solar.read(clock.seconds), stamp + 1000);
  key("keyup");
  const paused = flow();
  frame(180);
  assert.ok(!clock.moving);
  assert.deepEqual(flow(), paused);
  close(clock.seconds, 1);
  close(uniforms.elapsed.value, 1);
  key("keydown");
  frame(180);
  close(clock.seconds, 1.14);
  close(clock.weather, 0.1);
  for (let i = 0; i < 20; i++) frame();
  assert.ok(!clock.moving && !roam.velocity);
  const blocked = flow(), stopped = uniforms.elapsed.value;
  frame();
  assert.deepEqual(flow(), blocked);
  assert.equal(uniforms.elapsed.value, stopped);
  key("keyup");
  roam.leave();
  showering.rain.geometry.dispose();
  showering.rain.material.dispose();
});

test("国際通りで表示中の走行車だけを視点と同じ座標系へ。非表示・停車・再表示も同期", () => {
  const root = new T.Group(), parent = new T.Group(), car = new T.Group();
  root.position.set(-120, 0, 85);
  root.scale.setScalar(1 / 69);
  root.rotation.y = Math.PI / 2;
  root.add(parent);
  parent.add(car);
  car.position.set(3, 4, -19);
  const audio = districtSounds(parent);
  audio.begin(72, false, 8.3);
  audio.add(3, car, false);
  const first = audio.passing[0];
  close(first.x, -120 * 69 - 19);
  close(first.y, 4);
  close(first.z, 85 * 69 - 3);
  close(first.speed, 24 / 3.6);
  const camera = { x: first.x - 5, y: 5.61, z: first.z };
  const near = nearestPassing(audio.passing, camera, 0);
  assert.ok(near.pan > 0 && near.id === 3);
  close(near.m, Math.hypot(5, 1.61 - 0.52));
  car.visible = false;
  audio.begin(73, false, 8.3);
  audio.add(3, car, false);
  assert.equal(audio.passing.length, 0);
  car.visible = true;
  audio.begin(73, false, 0);
  audio.add(35, car, true);
  assert.equal(audio.passing.length, 0);
  audio.begin(73, true, 0);
  audio.add(35, car, true);
  close(audio.passing[0].speed, 7.4);
  const station = t => 73 + 8.3 * t;
  const leading = t => station(t) + 23 + 5 * Math.sin(station(t) / 49 + 35);
  audio.begin(73, false, 8.3);
  audio.add(35, car, true);
  close(audio.passing[0].speed, (leading(0.001) - leading(-0.001)) / 0.002);
  car.position.x = 7;
  root.rotation.y = 0;
  audio.begin(74, false, 8.3);
  audio.add(3, car, false);
  assert.equal(audio.passing[0], first);
  close(first.x, -120 * 69 + 7);
});
