// Browser test only. Observe what reached the colour pass, independently
// of the renderer’s station metadata. Do not ship instrumentation in the app.
import assert from "node:assert/strict";

export function recordWeather() {
  if (!window.WebGL2RenderingContext) return;
  const proto = WebGL2RenderingContext.prototype;
  const clear = proto.clear;
  const draw = proto.drawArrays;
  const location = proto.getUniformLocation;
  const rgb = proto.uniform3f;
  const lamp = new WeakSet();
  const audit = (window.__weather = { frames: 0, rain: 0, headlamp: 0 });
  proto.getUniformLocation = function (program, key) {
    const loc = location.call(this, program, key);
    if (loc && key === "spotLights[0].color") lamp.add(loc);
    return loc;
  };
  proto.uniform3f = function (u, r, g, b) {
    if (lamp.has(u) && this.canvas.parentElement?.id === "world")
      audit.headlamp = r;
    return rgb.call(this, u, r, g, b);
  };
  proto.clear = function (mask) {
    if (
      mask & this.COLOR_BUFFER_BIT &&
      this.canvas.parentElement?.id === "world" &&
      !this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)
    ) {
      ++audit.frames;
      audit.rain = 0;
    }
    return clear.call(this, mask);
  };
  proto.drawArrays = function (mode, first, count) {
    if (
      mode === this.LINES &&
      count === 900 &&
      this.canvas.parentElement?.id === "world"
    )
      audit.rain += count / 2;
    return draw.call(this, mode, first, count);
  };
}

export function checkWeather(sample, aerial) {
  const { stats, atmosphere, name } = sample;
  const shade = Number(stats.shelter);
  const wet = name.endsWith("-rain");
  const vehicle = name[1] === "c";
  assert.ok(atmosphere.frames > 0, "no WebGL colour pass");
  assert.ok(shade >= 0 && shade <= 1, name + " cover");
  if (!wet || aerial || shade >= 0.86)
    assert.equal(atmosphere.rain, 0, name + " precipitation under cover");
  if (wet && !aerial && shade < 0.75)
    assert.equal(atmosphere.rain, 450, name + " exterior precipitation");
  if (vehicle && !aerial && (name.endsWith("-night") || shade > 0.97))
    assert.ok(atmosphere.headlamp > 4, name + " headlamps");
  if (!vehicle || aerial || (shade === 0 && !name.endsWith("-night")))
    assert.equal(atmosphere.headlamp, 0, name + " stray headlamps");
}
