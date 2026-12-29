// Small browser contact sheet. Keep all the pixels of the frame, with the
// capture position and source labels outside the game. Raw sequences stay local.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
const [before, after, dest, ...views] = process.argv.slice(2);
if (!views.length || !dest.endsWith(".jpg"))
  throw Error("Expected before after out.jpg id/view ...");
const width = Number(process.env.CELL ?? 210);
const data = views.map((view) => {
  // The optional @back column is a second real search captured
  // at the same world pose. Compare old vs new within that search.
  const back = view.endsWith("@back");
  const [id, name] = view.replace(/@back$/, "").split("/");
  return [before, after].map((dir) => {
    const path = dir + (back ? "-back" : "") + "/" + id;
    const shot = JSON.parse(readFileSync(path + "/stats.json"));
    if (back && !shot.reversed)
      throw Error("A reverse column requires REVERSE_PIN=1");
    const r = name.startsWith("frame-")
      ? shot.rows[Number(name.slice(6))]
      : shot.views[name];
    if (!r || shot.errors.length)
      throw Error("Missing or invalid capture " + path);
    return {
      file: back ? id + "/reverse" : view,
      m: r.metres,
      ...(process.env.BUDGET && { triangles: r.triangles, calls: r.calls }),
      fov: r.fov,
      camera: r.camera,
      above: r.camera[1] - r.deck,
      rotation: r.euler,
      url:
        "data:image/jpeg;base64," +
        readFileSync(path + "/" + name + ".jpg", "base64"),
    };
  });
});
for (const [a, b] of data) {
  if (Math.abs(a.m - b.m) > 0.001 || a.fov !== b.fov)
    throw Error("Different course station or lens");
  console.log(
    a.file,
    a.m.toFixed(2) + " m",
    "camera Δ",
    (Math.hypot(...a.camera.map((v, i) => v - b.camera[i])) * 69).toFixed(3),
    "m",
    "eye Δ",
    (69 * Math.abs(a.above - b.above)).toFixed(3) + " m",
    "rotation Δ",
    Math.max(...a.rotation.map((v, i) => Math.abs(v - b.rotation[i]))).toFixed(
      6,
    ),
    "rad",
  );
}
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage({
    viewport: { width: views.length * (width + 4) + 12, height: 600 },
  });
  await page.setContent(`<!doctype html><html lang="ja"><style>
  *{box-sizing:border-box}body{margin:0;padding:6px 6px 10px;background:#102031;
  color:#f6f8fb;font:14px/1.35 system-ui,sans-serif}
  h3{font-size:16px;margin:5px 3px 7px} section{display:flex}
  figure{margin:0 2px}img{display:block;width:${width}px}figcaption{font:13px/1.5 monospace;color:#f4cd90}
  footer{font-size:11px;margin:6px 2px 0;color:#d2dfeb}
  </style><body></body></html>`);
  await page.evaluate(
    async ({ data, labels }) => {
      for (const i of [0, 1]) {
        const title = document.createElement("h3");
        title.textContent = labels[i];
        const row = document.createElement("section");
        document.body.append(title, row);
        for (const pair of data) {
          const { url, m, file } = pair[i];
          const panel = document.createElement("figure"),
            label = document.createElement("figcaption");
          const img = new Image();
          img.src = url;
          await img.decode();
          label.textContent =
            file.replace("/frame-", " #") + " · " + m.toFixed(1) + "m";
          if (pair[i].triangles != null) {
            const detail = document.createElement("div");
            detail.textContent =
              pair[i].triangles.toLocaleString("en-US") +
              " triangles · " +
              pair[i].calls +
              " calls";
            detail.style.color = "#a5e4dc";
            label.append(detail);
          }
          panel.append(img, label);
          row.append(panel);
        }
      }
      const footer = document.createElement("footer");
      footer.textContent =
        "沖縄の高校３Ｄマップ・試験版　© OpenStreetMap contributors　国土地理院・PLATEAU・ESA WorldCover 2021 を加工";
      document.body.append(footer);
      await document.fonts.ready;
    },
    { data, labels: [process.env.OLD || "基点", process.env.NEW || "修正後"] },
  );
  await page.locator("body").screenshot({ path: dest, quality: 86 });
} finally {
  await browser.close();
}
