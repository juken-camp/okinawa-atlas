import { test } from "node:test";
import assert from "node:assert/strict";
import { DirectionalLight, Matrix4, Vector3, Vector4 } from "three";
import { streetShadow } from "../drive/street-shadow.ts";
import { sunDirection } from "../drive/sun.ts";
import { shadowResolution } from "../drive/shadow-budget.ts";

function stage(mobile, pilot) {
  const sun = new DirectionalLight();
  const s = sun.shadow;
  s.mapSize.setScalar(mobile ? 512 : 1024);
  s.camera.near = 0.1;
  s.camera.far = 7;
  const cast = streetShadow(mobile);
  // Match the scale and large world offsets of the Okinawa view.
  const eye = new Vector3(-29469.5135, 6.8518, 23843.2275).divideScalar(69);
  function render(
    degrees,
    lift = 0,
    dusk = false,
    field = mobile ? 0.41 : 1.068,
  ) {
    const a = (degrees * Math.PI) / 180;
    const front = new Vector3(Math.cos(a), -0.036, Math.sin(a)).normalize();
    const light = sunDirection(pilot, dusk);
    const deck = eye.y - 0.024;
    const camera = eye.clone().setY(deck + 0.024 + 1.626 * lift * lift);
    cast(sun, camera, front, light, deck, lift, pilot, field);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    s.updateMatrices(sun);
    const proj = (q) => q.clone().applyMatrix4(s.matrix);
    const at = (m, x = 0, y = 0) =>
      eye
        .clone()
        .addScaledVector(new Vector3(Math.cos(a), 0, Math.sin(a)), m / 69)
        .addScaledVector(new Vector3(-Math.sin(a), 0, Math.cos(a)), x / 69)
        .setY(deck + y / 69);
    return { at, proj, front, light };
  }
  return { sun, s, render };
}
test("太陽の１本の光線上は同じ画素。全方位で影の近・遠とカメラの逆変換を維持", () => {
  for (const mobile of [true, false])
    for (const pilot of [true, false]) {
      const { s, render } = stage(mobile, pilot);
      for (let d = 0; d < 360; d += 5) {
        const { at, proj, light } = render(d);
        const det = s.camera.projectionMatrix
          .clone()
          .multiply(s.camera.projectionMatrixInverse);
        const id = new Matrix4().elements;
        assert.ok(det.elements.every((v, i) => Math.abs(v - id[i]) < 1e-8));
        for (const m of [0, 4, 15, 30, 44]) {
          for (const side of [-1, 0, 1]) {
            const p = at(m, side * Math.min(9, 2 + 0.24 * m)),
              q = p.clone().addScaledVector(light, 0.041);
            const u = proj(p),
              v = proj(q);
            assert.ok(u.distanceTo(new Vector3(v.x, v.y, u.z)) < 1e-10);
            assert.ok(v.z < u.z);
            assert.ok(
              s.getFrustum().containsPoint(p),
              JSON.stringify({ d, m, side, mobile, pilot, u }),
            );
          }
        }
      }
    }
});
test("歩行者の足元に画素を集中し、上空・夕方・停止・再開で同じ地上の影に戻る", () => {
  const { s, sun, render } = stage(true, false);
  shadowResolution(sun, 1024);
  const sample = () => {
    const { at, proj } = render(318 - 90);
    const a = proj(at(4, -0.06)),
      b = proj(at(4, 0.06));
    const projected = Math.hypot(a.x - b.x, a.y - b.y) * s.mapSize.x;
    assert.ok(projected > 3, "12 cm の幅が３画素を超える");
    return [a, b, s.bias, s.normalBias, s.camera.projectionMatrix.clone()];
  };
  const start = sample();
  for (const width of [512, 768, 1024]) {
    shadowResolution(sun, width);
    for (const [lift, dusk] of [
      [0.14, false],
      [1, false],
      [0, true],
      [0, false],
    ]) {
      render(31, lift, dusk);
      assert.equal(s.mapSize.x, width);
      const e = s.camera.projectionMatrix.elements;
      assert.ok(e.every(Number.isFinite));
      if (lift === 1 || dusk) assert.equal(Math.abs(e[3]) + Math.abs(e[7]), 0);
    }
  }
  assert.deepEqual(sample(), start);
});
test("投影の背後まで街区があっても画面の裏側から偽の影を読まない", () => {
  const { s, render } = stage(true, false);
  for (let d = 0; d < 360; d += 8) {
    render(d);
    const p = s.camera.projectionMatrix;
    const gain =
      s.camera.right * (Math.abs(p.elements[3]) + Math.abs(p.elements[7]));
    assert.ok(gain < 0.69);
    for (let k = 0; k < 10; k++) {
      const q = new Vector4(
        Math.sin(k) * 5,
        Math.cos(k) * 5,
        -3.4,
        1,
      ).applyMatrix4(p);
      if (q.w <= 0)
        assert.ok(Math.max(Math.abs(q.x), Math.abs(q.y)) > Math.abs(q.w));
    }
  }
});
