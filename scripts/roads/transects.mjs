// Inspect the GSI aerials perpendicular to the planned route. Local QA only.
// node scripts/roads/transects.mjs <reference cache> <private output folder>
// Three strips 30 m across with 1 m ticks. No rendered road is used to label them.
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { plan, selected, pathAt } from "./courses.mjs";

const [cache, out] = process.argv.slice(2);
if (!cache || !out) throw Error("Expected cache and output directories");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage({
    viewport: { width: 1080, height: 389 },
  });
  await page.setContent(
    '<style>body{margin:0;background:#0e2031}canvas{display:block}</style><canvas width="1080" height="389"></canvas>',
  );
  for (const c of selected()) {
    const { p, sources } = JSON.parse(
      readFileSync(cache + "/" + c.id + ".json"),
    );
    const { route } = plan(c);
    const { at } = pathAt(route);
    const scale = p.metresPerUnit;
    const photos = Object.entries(sources)
      .filter(([id, hash]) => id.startsWith("seamlessphoto/18/") && hash)
      .map(([id]) => {
        const [, , i, j] = id.split(/[/.]/);
        return [
          2 * i - 448512,
          2 * j - 222208,
          readFileSync(cache + "/" + id.replaceAll("/", "_"), "base64"),
        ];
      });
    const start = Math.max(
      3,
      Math.min(route.length - 35, Number(process.env.STATION ?? c.metres) - 16),
    );
    const distances = process.env.STATIONS
      ? process.env.STATIONS.split(",").map(Number)
      : [start, start + 16, start + 32];
    if (distances.length !== 3) throw Error("Need 3 positions");
    const cuts = distances.map((m) => {
      const pt = at(m / route.length);
      const v = at((m + 3) / route.length)
        .sub(at((m - 3) / route.length))
        .normalize();
      return { m, x: pt.x, z: pt.z, dx: v.x, dz: v.z };
    });
    await page.evaluate(
      async ({ cuts, scale, photos, id }) => {
        const ctx = document.querySelector("canvas").getContext("2d");
        const tiles = await Promise.all(
          photos.map(async ([x, z, b64]) => {
            const img = new Image();
            img.src = "data:image/jpeg;base64," + b64;
            await img.decode();
            return { img, x, z };
          }),
        );
        ctx.fillStyle = "#0e2031";
        ctx.fillRect(0, 0, 1080, 389);
        const label = (s, x, y) => {
          ctx.fillStyle = "white";
          ctx.font = "13px sans-serif";
          ctx.fillText(s, x, y);
        };
        label(
          id +
            "   進行↑     左 ←   中央は経路   → 右    横棒の間隔1 m ｜国土地理院 全国最新写真を加工",
          8,
          19,
        );
        const s = 12;
        for (const [i, q] of cuts.entries()) {
          ctx.save();
          ctx.translate(180 + i * 360, 197);
          ctx.beginPath();
          ctx.rect(-178, -146, 356, 292);
          ctx.clip();
          ctx.save();
          // d points up. Route-left in XZ is (dz,-dx).
          ctx.transform(-q.dz, -q.dx, q.dx, -q.dz, 0, 0);
          for (const tile of tiles) {
            ctx.drawImage(
              tile.img,
              (tile.x - q.x) * s * scale,
              (tile.z - q.z) * s * scale,
              2 * s * scale,
              2 * s * scale,
            );
          }
          ctx.restore();
          for (const sign of [-1, 1]) {
            ctx.strokeStyle = "rgba(16,31,44,.85)";
            ctx.lineWidth = 18;
            ctx.beginPath();
            ctx.moveTo(-180, sign * 138);
            ctx.lineTo(180, sign * 138);
            ctx.stroke();
          }
          ctx.strokeStyle = "rgba(255,255,255,.7)";
          ctx.lineWidth = 1;
          ctx.setLineDash([1, 11]);
          ctx.beginPath();
          ctx.moveTo(-180.5, 0.5);
          ctx.lineTo(180, 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
          for (let x = -14; x <= 14; x++) {
            const xx = x * s + 0.5;
            ctx.strokeStyle = x === 0 ? "#fcdb5e" : "white";
            for (const sign of [-1, 1]) {
              ctx.beginPath();
              ctx.moveTo(xx, sign * 128);
              ctx.lineTo(xx, sign * (x % 5 ? 123 : 116));
              ctx.stroke();
              if (x % 5 === 0)
                label(
                  x === 0 ? "0" : Math.abs(x),
                  xx - (Math.abs(x) > 9 ? 7 : 3),
                  sign * 138 + 5,
                );
            }
            ctx.fillStyle = x === 0 ? "#ffcf48" : "#f4f6ff";
            if (x % 5 === 0) ctx.fillRect(xx - 1.5, -1.5, 3, 3);
          }
          ctx.restore();
          label(
            q.m.toFixed(1) +
              " m     " +
              (((Math.atan2(q.dx, -q.dz) * 180) / Math.PI + 360) % 360).toFixed(
                0,
              ) +
              "°",
            i * 360 + 126,
            368,
          );
        }
      },
      { cuts, scale, photos, id: c.id },
    );
    await page.screenshot({ path: out + "/" + c.id + ".png" });
  }
} finally {
  await browser.close();
}
