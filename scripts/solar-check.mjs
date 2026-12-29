import assert from "node:assert/strict";

// Observe uploaded WebGL state, not just status text in the controls.
// A cached uniform is associated with a draw before it counts.
export function recordSolar() {
  if (!window.WebGL2RenderingContext) return;
  const proto = WebGL2RenderingContext.prototype;
  const get = proto.getUniformLocation,
    upload = proto.uniform4f;
  const refs = new WeakMap(),
    values = new WeakMap(),
    current = new WeakMap();
  const use = proto.useProgram;
  const audit = (window.__sunlight = { count: 0, rays: [] });
  proto.useProgram = function (program) {
    current.set(this, program);
    return use.call(this, program);
  };
  proto.getUniformLocation = function (program, name) {
    const loc = get.call(this, program, name);
    if (loc && name === "solarRay") refs.set(loc, program);
    return loc;
  };
  proto.uniform4f = function (loc, x, y, z, w) {
    if (refs.has(loc)) values.set(refs.get(loc), [x, y, z, w]);
    return upload.apply(this, arguments);
  };
  const clear = proto.clear;
  proto.clear = function (mask) {
    if (
      mask & this.COLOR_BUFFER_BIT &&
      !this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) &&
      this.canvas.closest?.("#world")
    ) {
      audit.rays = [];
    }
    return clear.call(this, mask);
  };
  for (const call of [
    "drawElements",
    "drawArrays",
    "drawArraysInstanced",
    "drawElementsInstanced",
  ]) {
    const render = proto[call];
    proto[call] = function () {
      const v = values.get(current.get(this));
      if (v && this.canvas.closest?.("#world")) {
        audit.count++;
        audit.rays.push(v);
      }
      return render.apply(this, arguments);
    };
  }
}
export function asLocalTime(key) {
  return /^\d{4}$/.test(key) ? key.slice(0, 2) + ":" + key.slice(2) : undefined;
}
export async function setSun(f, date, time) {
  await f.evaluate(
    ({ date, time }) => {
      const fill = (id, value, type = "input") => {
        const e = document.getElementById(id);
        e.value = value;
        e.dispatchEvent(new Event(type, { bubbles: true }));
      };
      fill("weather", "choose", "change");
      fill("sunDay", date);
      fill("sunTime", time);
      document.getElementById("setSolar").click();
    },
    { date, time },
  );
  await checkInstant(f, date + "T" + time);
}
async function checkInstant(f, expected) {
  await f.waitForFunction(
    (stamp) =>
      document.querySelector("#tour").dataset.localTime === stamp &&
      document.querySelector("#weather").value === "clock" &&
      window.__sunlight?.rays?.length > 0,
    expected,
  );
  const v = await f.evaluate(() => {
    const panel = document.getElementById("tour");
    const d = panel.dataset;
    return {
      time: d.localTime,
      alt: +d.solarAltitude,
      az: +d.solarAzimuth,
      label: document.getElementById("weather").selectedOptions[0].textContent,
      rays: window.__sunlight.rays,
    };
  });
  assert.equal(v.label, expected.slice(-5));
  const rad = Math.PI / 180;
  const expectedRay = [
    Math.sin(v.az * rad) * Math.cos(v.alt * rad),
    Math.sin(v.alt * rad),
    -Math.cos(v.az * rad) * Math.cos(v.alt * rad),
  ];
  for (const ray of v.rays) {
    for (let i = 0; i < 3; i++)
      assert.ok(
        Math.abs(ray[i] - expectedRay[i]) < 0.0003,
        JSON.stringify({ ray, expectedRay }),
      );
    if (v.alt > 1) assert.equal(ray[3], 1);
    if (v.alt < -1) assert.equal(ray[3], 0);
  }
  console.log(
    "Solar",
    v.time,
    "azimuth",
    v.az,
    "altitude",
    v.alt,
    "draws",
    v.rays.length,
  );
}
export async function exerciseSun(f, page, prefix) {
  const weather = f.locator("#weather");
  const dialog = f.locator("#solarSheet");
  const read = () =>
    f.evaluate(() => document.querySelector("#tour").dataset.localTime);
  const stamp = await read();
  const original = await weather.inputValue();
  const shot = async (name) => {
    await f.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    await page.screenshot({ path: prefix + "-" + name + ".jpg", quality: 94 });
  };
  const inspect = async () => {
    const ui = await dialog.evaluate((node) => {
      const c = node.getBoundingClientRect();
      return {
        fit:
          c.left >= -0.5 &&
          c.right <= innerWidth + 0.5 &&
          c.top >= -0.5 &&
          c.bottom <= innerHeight + 0.5,
        overflow: node.scrollWidth - node.clientWidth,
        crops: [...node.querySelectorAll("button")]
          .filter(
            (b) =>
              b.scrollWidth > b.clientWidth + 1 ||
              b.scrollHeight > b.clientHeight + 1,
          )
          .map((b) => b.id),
        status: document.getElementById("solarStatus").textContent,
      };
    });
    assert.ok(
      ui.fit && ui.overflow <= 1 && !ui.crops.length,
      JSON.stringify(ui),
    );
    console.log("Solar editor", ui);
  };
  await weather.selectOption("choose");
  await dialog.waitFor({ state: "visible" });
  await f.fill("#sunDay", "2026-12-22");
  await f.click("[data-event=set]");
  await inspect();
  await shot("edit");
  const before = await f.inputValue("#seek");
  await f.click("#sunLook");
  await f.waitForFunction(() =>
    document.querySelector("#tour").classList.contains("solarLook"),
  );
  assert.equal(await f.getAttribute("#sunLook", "aria-pressed"), "true");
  await inspect();
  await shot("direction");
  await f.click("#sunOriginal");
  assert.equal(await f.getAttribute("#sunOriginal", "aria-pressed"), "true");
  assert.equal(await f.inputValue("#seek"), before);
  await f.click("#sunLook");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await f.locator("#tour.solarLook").count(), 0);
  await f.waitForFunction(
    (value) =>
      (document.querySelector("#tour").dataset.localTime ?? null) === value,
    stamp ?? null,
  );
  assert.equal(await weather.inputValue(), original);
  assert.equal(await f.locator("#play").textContent(), "再生");
  await weather.selectOption("choose");
  await f.fill("#sunDay", "2026-06-21");
  await f.fill("#sunTime", "06:29");
  await f.locator("#sunSlide").press("ArrowRight");
  assert.equal(await f.inputValue("#sunTime"), "06:30");
  await f.click("#setSolar");
  await checkInstant(f, "2026-06-21T06:30");
  assert.equal(await f.locator("#play").textContent(), "再生");
  await shot("applied");
  await weather.selectOption("choose");
  await f.fill("#sunDay", "");
  assert.ok(await f.locator("#setSolar").isDisabled());
  await f.click("#sunNow");
  assert.ok(await f.locator("#setSolar").isEnabled());
  await f.click("#cancelSolar");
  await checkInstant(f, "2026-06-21T06:30");
  await f.evaluate(() => {
    const e = document.getElementById("seek");
    e.value = String(+e.value + (+e.value > 5000 ? -3300 : 3300));
    e.dispatchEvent(new Event("input"));
  });
  await f.waitForFunction(
    () =>
      document.querySelector("#tour").dataset.localTime !== "2026-06-21T06:30",
  );
  await f.click("#play");
  await f.waitForFunction(
    () => document.querySelector("#play").textContent === "一時停止",
  );
  await weather.selectOption("choose");
  await f.waitForFunction(
    () => document.querySelector("#play").textContent === "再生",
  );
  await f.click("#cancelSolar");
  await f.waitForFunction(
    () => document.querySelector("#play").textContent === "一時停止",
  );
  await f.click("#play");
  await weather.selectOption("rain");
  await f.waitForFunction(
    () => !document.querySelector("#tour").dataset.localTime,
  );
  await weather.selectOption("choose");
  await f.click("#cancelSolar");
  assert.equal(await weather.inputValue(), "rain");
  await weather.selectOption("sun");
  assert.equal(await read(), undefined);
  console.log("Solar hold, seek, resume, cancel and reset passed");
}
