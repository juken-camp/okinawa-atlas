// Repeatable, eye-level camera positions for comparing street detail. These
// controls are injected only into this test's ephemeral loopback dev server.
import { createServer } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const server = await createServer({
  server: { host: "127.0.0.1", hmr: false },
  plugins: [
    {
      name: "inspection-camera",
      enforce: "pre",
      transform(src, id) {
        if (!id.endsWith("/tour.ts")) return;
        return src.replace(
          "dome.position.copy(cam.position);",
          `
    if(city && window.probe){
      const [station,x,yaw,tilt]=window.probe;
      const anchor=new T.Vector3(city.profile(station,0)+x,0,-station);
      cam.position.copy(city.root.localToWorld(anchor));
      cam.position.y=city.groundAt(cam.position)+1.61/69;
      cam.rotation.set(tilt,city.root.rotation.y+yaw,0,'YXZ');
      canvas.dataset.point=String(station);
    }
    dome.position.copy(cam.position);`,
        );
      },
    },
  ],
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
    args: ["--enable-unsafe-swiftshader"],
  });
  const p = await browser.newPage({
    viewport: { width: 840, height: 526 },
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(180000);
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e);
    console.error(e);
  });
  p.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.error(m.text().slice(0, 550));
    }
  });
  await p.goto(server.resolvedUrls.local[0] + "#kokusai");
  await p.waitForSelector('canvas[data-plateau-features="622"]');
  await p.waitForFunction(() => +document.querySelector("#seek").value > 0);
  await p.evaluate(() => {
    document.getElementById("play").click();
    document.getElementById("panorama").click();
  });
  const views = {
    market: [241, -5.94, 0.82, -0.09],
    walk: [250.45, -6.26, 0.29, -0.11],
    shop: [239.75, -5.86, 1.48, -0.044],
    street: [241, -1.8, 0, -0.034],
    cross: [224.3, -6.32, 0.33, -0.14],
  };
  for (const [name, pos] of Object.entries(views)) {
    await p.evaluate((pos) => {
      window.probe = pos;
      const seek = document.getElementById("seek");
      seek.value = "3620";
      seek.dispatchEvent(new Event("input"));
    }, pos);
    await p.waitForFunction(
      (s) =>
        document.querySelector("canvas[data-point]")?.dataset.point ===
        String(s),
      pos[0],
    );
    await p.screenshot({
      path: "/tmp/" + (process.env.TAG || "after") + "-" + name + ".png",
    });
    console.log(name);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
