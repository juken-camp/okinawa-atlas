import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3, DirectionalLight, Vector4, PerspectiveCamera } from "three";
import { solarView } from "../drive/solar-view.ts";
import { streetShadow } from "../drive/street-shadow.ts";
import {
  clockParts,
  localInstant,
  hhmm,
  minuteOfDay,
  solarDay,
  sunTransmission,
  skyPosition,
  solarTimeline,
} from "../drive/solar-time.ts";

const naha = { lat: 26.2167, lon: 127.6667 },
  ishigaki = { lat: 24.34, lon: 124.15 },
  miyako = { lat: 24.81, lon: 125.27 },
  kume = { lat: 26.34, lon: 126.78 };
const d = "2026-12-22";
test("JST日付・閏日・日付変更を端末設定に依存させない", () => {
  assert.equal(
    localInstant("2027-01-01", "00:00"),
    Date.parse("2026-12-31T15:00:00Z"),
  );
  assert.equal(localInstant("2026-02-29", "00:00"), undefined);
  assert.equal(localInstant(d, "24:00"), undefined);
  assert.equal(localInstant(d, "9:17"), undefined);
  assert.equal(localInstant("", ""), undefined);
  for (let i = 0; i < 1440; i++) {
    const time = hhmm(i);
    assert.equal(minuteOfDay(time), i);
    assert.deepEqual(clockParts(localInstant("2028-02-29", time)), {
      date: "2028-02-29",
      time,
    });
  }
});
test("那覇の夏至と冬至を国立天文台の那覇表と分単位で照合", () => {
  // NAOJ, https://eco.mtk.nao.ac.jp/koyomi/dni/2026/s4812.html and s4806.html.
  for (const [date, rise, noon, set, alt] of [
    [d, "07:13", "12:28", "17:43", 40.4],
    ["2026-06-21", "05:37", "12:31", "19:25", 87.2],
  ]) {
    const times = solarDay(localInstant(date, "00:01"), naha);
    assert.deepEqual(times, solarDay(localInstant(date, "23:59"), naha));
    for (const key of ["rise", "noon", "set"]) {
      assert.ok(
        Math.abs(
          minuteOfDay(times[key]) - minuteOfDay({ rise, noon, set }[key]),
        ) <= 1,
        key,
      );
    }
    const pos = skyPosition(localInstant(date, noon), naha);
    assert.ok(Math.abs(pos.altitude - alt) < 0.1);
  }
  const t0 = localInstant(d, "12:00");
  const sets = [naha, kume, miyako, ishigaki].map((p) =>
    minuteOfDay(solarDay(t0, p).set),
  );
  assert.ok(sets[0] < sets[1] && sets[1] < sets[2] && sets[2] < sets[3]);
});
test("沖縄各地で朝は東、日没は西。梅雨明け前後の天頂付近でも実シャドウ行列が有限", () => {
  const lamp = new DirectionalLight();
  Object.assign(lamp.shadow.camera, { near: 0.1, far: 7 });
  lamp.shadow.camera.updateProjectionMatrix();
  const eye = new Vector3(-82, 1.07, -456),
    look = new Vector3(0.6, 0, 0.8);
  const cast = streetShadow(true);
  for (const p of [naha, ishigaki, miyako, kume]) {
    for (const date of [d, "2026-06-21", "2026-03-20", "2026-09-23"]) {
      const times = solarDay(localInstant(date, "12:00"), p);
      const angle = (time) => skyPosition(localInstant(date, time), p);
      assert.ok(angle(times.rise).x > 0.81);
      assert.ok(angle(times.set).x < -0.81);
      assert.ok(angle(times.noon).z > 0);
      assert.ok(angle("00:00").dark === 1 && angle("00:00").disk === 0);
      for (const minute of [
        124,
        647,
        minuteOfDay(times.noon),
        minuteOfDay(times.set) - 1,
        1256,
      ]) {
        const pos = angle(hhmm(minute));
        const v = new Vector3(pos.x, pos.y, pos.z);
        assert.ok(Math.abs(v.length() - 1) < 1e-10);
        if (pos.altitude > 0) {
          cast(lamp, eye, look, v, 1, 0, false, 0.43);
          lamp.updateMatrixWorld();
          lamp.target.updateMatrixWorld();
          lamp.shadow.updateMatrices(lamp);
          const a = new Vector4(eye.x, eye.y, eye.z, 1).applyMatrix4(
            lamp.shadow.matrix,
          );
          const b = new Vector4(
            eye.x + v.x * 0.1,
            eye.y + v.y * 0.1,
            eye.z + v.z * 0.1,
            1,
          ).applyMatrix4(lamp.shadow.matrix);
          assert.ok(
            Math.abs(a.x / a.w - b.x / b.w) < 1e-7 &&
              Math.abs(a.y / a.w - b.y / b.w) < 1e-7,
          );
          assert.ok(Math.abs(a.z / a.w - b.z / b.w) > 0.001);
          assert.ok(
            lamp.position.clone().sub(lamp.target.position).normalize().dot(v) >
              0.999999,
          );
        }
      }
    }
  }
});
test("日をまたぐシーク・停止・乗り換え・移動中の再計算と解除", () => {
  const clock = solarTimeline();
  const when = localInstant(d, "23:58");
  assert.equal(clock.position(0, naha), undefined);
  clock.anchor(when, 60);
  assert.equal(clock.read(60), when);
  const a = clock.position(60, naha);
  assert.equal(clock.position(60, naha), a);
  assert.equal(clock.position(61, naha), a);
  assert.notEqual(clock.position(62, naha), a);
  assert.notDeepEqual(clock.position(62, ishigaki), a);
  assert.deepEqual(clockParts(clock.read(300)), {
    date: "2026-12-23",
    time: "00:02",
  });
  assert.equal(clock.read(0), when - 60000);
  clock.anchor(clock.read(300), 0);
  assert.equal(clock.read(0), when + 240000);
  clock.anchor(undefined, 30);
  assert.equal(clock.read(0), undefined);
  assert.equal(clock.position(0, kume), undefined);
});
test("日中から薄明を経て消灯・点灯が連続し閾値の飛びがない", () => {
  let previous;
  const begin = localInstant(d, "16:00");
  for (let i = 0; i <= 4 * 3600; i += 5) {
    const v = skyPosition(begin + i * 1000, naha);
    for (const k of ["disk", "warm", "dark", "rooms", "fill", "key"]) {
      assert.ok(v[k] >= 0 && v[k] <= 1);
      if (previous) assert.ok(Math.abs(v[k] - previous[k]) < 0.045, k);
    }
    if (v.altitude < -1) assert.equal(v.disk, 0);
    previous = v;
  }
});

test("低い太陽は長い光路を通る。青、緑の順に弱まり、日没後は雲の光も消える", () => {
  assert.equal(sunTransmission(90).path, 1);
  assert.ok(Math.abs(sunTransmission(0).path - 37.92) < 0.05);
  assert.ok(Math.abs(sunTransmission(30).path - 1.994) < 0.01);
  assert.equal(sunTransmission(-7).cloudLight, 0);
  assert.equal(sunTransmission(0.1).cloudLight, 1);
  let prev = sunTransmission(-90);
  for (let a = -89.5; a <= 90; a += 0.5) {
    const v = sunTransmission(a);
    assert.ok(v.path >= 1 && v.path <= prev.path + 1e-6);
    assert.ok(v.green >= v.blue && v.blue > 0 && v.green <= 1);
    assert.ok(
      v.blue >= prev.blue &&
        v.green >= prev.green &&
        v.cloudLight >= prev.cloudLight,
    );
    prev = v;
  }
});

test("太陽の方角は元の目の位置を保ち、日差しパネルの外へ投影。終了時はレンズを復元する", () => {
  const view = solarView(),
    cam = new PerspectiveCamera(68, 1, 0.002, 12);
  const eye = new Vector3(7, 1.42, 81),
    solar = new Vector3();
  cam.position.copy(eye);
  const angles = [0, 1, 90, 175, 290, 355];
  for (const [width, height, left, top] of [
    [320, 568, 8, 232],
    [393, 852, 9, 502],
    [844, 390, 505, 55],
    [1366, 820, 970, 466],
  ]) {
    cam.aspect = width / height;
    cam.updateProjectionMatrix();
    const matrix = cam.projectionMatrix.clone();
    for (const azimuth of angles)
      for (const altitude of [0, 5, 55, 89.25]) {
        const q = { altitude, azimuth, left, top };
        const rad = Math.PI / 180;
        solar.setFromSphericalCoords(
          1,
          (90 - altitude) * rad,
          (180 - azimuth) * rad,
        );
        cam.rotation.set(-0.05, -3.05, 0.005, "YXZ");
        let count = 0;
        while (view.align(cam, q, width, height, 16, false)) {
          assert.ok(++count < 72);
        }
        cam.updateMatrixWorld();
        const screen = solar.add(eye).project(cam);
        const x = ((screen.x + 1) / 2) * width,
          y = ((1 - screen.y) / 2) * height;
        assert.ok(x > 0 && y > 0 && x < width && y < height);
        assert.ok(x < left - 8 || y < top - 8);
        assert.deepEqual(cam.position, eye);
        assert.equal(
          view.align(cam, undefined, width, height, 0, false),
          false,
        );
        assert.deepEqual(cam.projectionMatrix, matrix);
        assert.equal(view.align(cam, q, width, height, 0, true), false);
        view.restore(cam);
      }
  }
});
