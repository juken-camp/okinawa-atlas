// Offline street probe for the Kokusai pilot. Two 640 x 40 m elevations,
// sharing the metre coordinate frame of city.json. Alpha marks open sky.
import { createServer } from "vite";
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
const server = await createServer({
  server: { host: "127.0.0.1" },
  plugins: [
    {
      name: "probe",
      resolveId(id) {
        if (id === "/probe.js") return id;
      },
      load(id) {
        if (id === "/probe.js") return 'export * from "three";';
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
  const p = await browser.newPage();
  p.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await p.route("**/__bake", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<select id="weather"><option>sun</option></select>',
    }),
  );
  await p.goto(server.resolvedUrls.local[0] + "__bake");
  const url = await p.evaluate(async () => {
    const T = await import("/probe.js");
    const { districtScene } = await import("/kokusai.ts");
    const city = await districtScene(true);
    const { root } = city;
    root.position.setScalar(0);
    root.rotation.set(0, 0, 0);
    root.children[1].visible = false;
    const scene = new T.Scene(),
      sun = new T.DirectionalLight(0xffebca, 2.7),
      sky = new T.HemisphereLight(0xe5f5ff, 0xfce6cc, 2.35);
    scene.add(root, sun, sky);
    for (const o of [sky, sun]) o.layers.set(1);
    const c = new T.OrthographicCamera(
      -320 / 69,
      320 / 69,
      20 / 69,
      -20 / 69,
      0.001,
      55 / 69,
    );
    c.layers.set(1);
    const gl = new T.WebGLRenderer({ alpha: true, antialias: true });
    gl.setSize(4096, 256);
    const result = document.createElement("canvas");
    result.width = 4096;
    result.height = 512;
    const ctx = result.getContext("2d");
    for (const side of [-1, 1]) {
      sun.position.set(-side, 1, 0.5);
      c.position.set(-2.6 / 69, 18 / 69, -320 / 69);
      c.lookAt(side, 18 / 69, -320 / 69);
      gl.render(scene, c);
      ctx.drawImage(gl.domElement, 0, side < 0 ? 0 : 256);
    }
    if (gl.info.programs.some((p) => p.diagnostics?.runnable === false))
      throw Error("Probe shader compilation failed");
    city.dispose();
    gl.dispose();
    return result.toDataURL("image/webp", 0.88);
  });
  if (!url.startsWith("data:image/webp;") || url.length < 20000)
    throw Error("Empty map");
  await writeFile(
    "public/kokusai/reflected.webp",
    Buffer.from(url.split(",")[1], "base64"),
  );
} finally {
  await browser?.close();
  await server.close();
}
