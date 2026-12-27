import { chromium } from "playwright";
import { createServer } from "vite";
import { writeFileSync } from "node:fs";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5192 },
});
await server.listen();
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage();
  await p.goto(server.resolvedUrls.local[0]);
  const data = await p.evaluate(async () => {
    const { motifs } = await import("/motifs.ts");
    const { campusKit } = await import("/campus.ts");
    const T = await import("/node_modules/.vite/deps/three.js");
    const kit = campusKit(),
      scene = new T.Scene(),
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
    const cam = new T.OrthographicCamera(-6, 6, 6, -6, 0.1, 100);
    cam.position.set(-9, 14, 22);
    cam.lookAt(0, 2.68, 0);
    const sun = new T.DirectionalLight(0xfff7e9, 2.14);
    sun.position.set(-4, 8, 5);
    scene.add(sun, new T.AmbientLight(0xffffff, 1.92));
    const tile = 160;
    renderer.setSize(tile, tile);
    const sheet = document.createElement("canvas");
    sheet.width = sheet.height = 9 * tile;
    const ctx = sheet.getContext("2d");
    motifs.forEach((style, i) => {
      const { model, tint } = kit(style);
      tint.color.set(
        ["#028486", "#245bbb", "#e36231", "#006c95", "#b64c54"][
          style.variant % 5
        ],
      );
      scene.add(model);
      renderer.render(scene, cam);
      ctx.drawImage(
        renderer.domElement,
        (i % 9) * tile,
        Math.floor(i / 9) * tile,
      );
      scene.remove(model);
    });
    return sheet.toDataURL("image/webp", 0.93);
  });
  writeFileSync(
    "artwork/campuses.webp",
    Buffer.from(data.split(",")[1], "base64"),
  );
} finally {
  await b.close();
  await server.close();
}
