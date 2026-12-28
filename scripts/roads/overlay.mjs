// Visual comparison on a common north-up 110 metre square. Local review only.
// node scripts/roads/overlay.mjs <reference cache> <capture directory>
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright";
import { plan, selected, project } from "./courses.mjs";
const [cache, shots] = process.argv.slice(2);
if (!cache || !shots)
  throw Error("Expected reference cache and capture directory");
const json = (file) => JSON.parse(readFileSync(file));
const data = (file) =>
  existsSync(file) ? JSON.parse(gunzipSync(readFileSync(file))) : [];
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
const page = await b.newPage({ viewport: { width: 1320, height: 500 } });
try {
  for (const course of selected()) {
    const id = course.id;
    const { focus, p, sources, lines } = json(cache + "/" + id + ".json");
    const { route } = plan(course);
    const rows = existsSync(shots + "/" + id + "/profile.json")
      ? json(shots + "/" + id + "/profile.json").samples
      : [];
    const statsFile = shots + "/" + id + "/stats.json";
    const cameras = existsSync(statsFile)
      ? json(statsFile).rows.map((r) => [r.camera[0], r.camera[2]])
      : [];
    const photos = Object.entries(sources)
      .filter(([k, h]) => k.startsWith("seamlessphoto") && h)
      .map(([k]) => {
        const [, , i, j] = k.split(/[/.]/);
        return [
          2 * i - 448512,
          2 * j - 222208,
          readFileSync(cache + "/" + k.replaceAll("/", "_")).toString("base64"),
        ];
      });
    const lanes = [],
      masks = [];
    for (const size of [128, 32])
      for (
        let i = Math.floor((focus.x - 1) / size);
        i <= Math.floor((focus.x + 1) / size);
        i++
      )
        for (
          let j = Math.floor((focus.z - 1) / size);
          j <= Math.floor((focus.z + 1) / size);
          j++
        ) {
          if (size === 128) {
            for (const [k, a, b, c, d, t = 0] of data(
              `public/lanes/${3504 + i}-${1736 + j}.bin`,
            )) {
              if (k < 0) continue;
              const x = i * 128 + a / 128,
                z = j * 128 + b / 128,
                u = i * 128 + c / 128,
                v = j * 128 + d / 128;
              if (
                Math.min(x, u) > focus.x + 1 ||
                Math.max(x, u) < focus.x - 1 ||
                Math.min(z, v) > focus.z + 1 ||
                Math.max(z, v) < focus.z - 1
              )
                continue;
              lanes.push([x, z, u, v, k, t]);
            }
          } else {
            for (const [a, b, c, d, rings] of data(
              `public/tran/${14016 + i}-${6944 + j}.bin`,
            )) {
              if (
                a > (focus.x + 1) * 690 ||
                c < (focus.x - 1) * 690 ||
                b > (focus.z + 1) * 690 ||
                d < (focus.z - 1) * 690
              )
                continue;
              masks.push(rings);
            }
          }
        }
    const points = route.path.map((v) => {
      const { x, z } = project(v);
      return [x, z];
    });
    await page.setContent(
      '<style>body{margin:0;background:#132233}canvas{display:block}</style><canvas width="1320" height="500"></canvas>',
    );
    await page.evaluate(
      async ({
        id,
        photos,
        focus,
        lines,
        lanes,
        masks,
        rows,
        points,
        p,
        cameras,
      }) => {
        const ctx = document.querySelector("canvas").getContext("2d");
        const s = p.metresPerUnit * 4,
          x = (a) => (a - focus.x) * s + 220,
          z = (b) => (b - focus.z) * s + 220;
        const stroke = (pts, col, w = 1, fill = false) => {
          ctx.beginPath();
          pts.forEach(([a, b]) => ctx.lineTo(x(a), z(b)));
          if (fill) {
            ctx.fillStyle = col;
            ctx.fill();
          } else {
            ctx.strokeStyle = col;
            ctx.lineWidth = w;
            ctx.stroke();
          }
        };
        ctx.fillStyle = "#fff";
        ctx.font = "14px sans-serif";
        for (const [i, title] of [
          "国土地理院 全国最新写真 z18",
          "地理院Vector z16（白）・z15（点線） / OSM（橙）",
          "PLATEAU（青）・車道（灰）・横位置（黄）・カメラ（赤）",
        ].entries()) {
          ctx.fillText(title, 440 * i + 8, 20);
          ctx.save();
          ctx.translate(440 * i, 28);
          ctx.beginPath();
          ctx.rect(0, 0, 439, 440);
          ctx.clip();
          ctx.fillStyle = "#24374b";
          ctx.fillRect(0, 0, 440, 440);
          if (i === 0)
            for (const [a, b, src] of photos) {
              const img = new Image();
              img.src = "data:image/jpeg;base64," + src;
              await img.decode();
              ctx.drawImage(img, x(a), z(b), s * 2 + 0.3, s * 2 + 0.3);
            }
          if (i === 1) {
            for (const l of lines) {
              ctx.setLineDash(l.level === 15 ? [4, 4] : []);
              stroke(l.xy, l.level === 15 ? "#73ddec" : "#f1f4f7", 1.35);
            }
            ctx.setLineDash([]);
            for (const [a, b, c, d, k, t] of lanes) {
              stroke(
                [
                  [a, b],
                  [c, d],
                ],
                k > 10 ? "#c2a9ff" : t & 1 ? "#8afda0" : "#ffb85c",
                2,
              );
              ctx.fillStyle = "#ffb85c";
              ctx.fillRect(x(a) - 1.5, z(b) - 1.5, 3, 3);
            }
          }
          if (i === 2) {
            for (const rings of masks) {
              ctx.beginPath();
              for (const ring of rings) {
                ctx.moveTo(x(ring[0] / 690), z(ring[1] / 690));
                for (let j = 2; j < ring.length; j += 2)
                  ctx.lineTo(x(ring[j] / 690), z(ring[j + 1] / 690));
                ctx.closePath();
              }
              ctx.fillStyle = "#2387bf";
              ctx.fill("evenodd");
            }
            const side = (r, delta) => {
              const span = Math.hypot(r[4] - r[1], r[6] - r[3]) * 69;
              if (!span) return [r[1], r[3]];
              delta = Math.max(-span / 2, Math.min(span / 2, delta));
              return [
                (r[1] + r[4]) / 2 + ((r[4] - r[1]) * delta) / span,
                (r[3] + r[6]) / 2 + ((r[6] - r[3]) * delta) / span,
              ];
            };
            for (let j = 1; j < rows.length; j++) {
              const a = rows[j - 1],
                b = rows[j];
              stroke(
                [
                  side(a, -a[7] / 2),
                  side(a, a[7] / 2),
                  side(b, b[7] / 2),
                  side(b, -b[7] / 2),
                ],
                "#9eafbc",
                1,
                true,
              );
            }
            if (rows[0]?.[16] != null)
              for (const sign of [-1, 1]) {
                stroke(
                  rows.map((r) =>
                    side(r, sign * (r[7] / 2 + r[sign > 0 ? 17 : 16])),
                  ),
                  "#93efb0",
                  1.8,
                );
              }
            for (const l of lines)
              if (l.level === 16) stroke(l.xy, "#ffffff95", 1);
            stroke(
              rows.map((r) => side(r, r[8])),
              "#ffdc51",
              3,
            );
          }
          if (i > 0) stroke(points, "#fa83bd", 1.6);
          if (i === 2 && cameras.length) {
            stroke(cameras, "#de2320", 2.25);
            ctx.fillStyle = "#aa1c02";
            for (const [a, b] of cameras)
              ctx.fillRect(x(a) - 1.5, z(b) - 1.5, 3, 3);
          }
          ctx.strokeStyle = "#ceff76";
          ctx.lineWidth = 1.7;
          ctx.beginPath();
          ctx.arc(220, 220, 6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(220, 220);
          ctx.lineTo(
            220 + 27 * Math.sin((p.bearing * Math.PI) / 180),
            220 - 27 * Math.cos((p.bearing * Math.PI) / 180),
          );
          ctx.stroke();
          ctx.fillStyle = "white";
          ctx.fillRect(12, 426, 40, 3);
          ctx.fillText("10 m", 12, 419);
          ctx.restore();
        }
        ctx.fillText(
          id +
            "  北が上　出典 国土地理院ベクトルタイル提供実験・全国最新写真（加工） / © OpenStreetMap contributors / 国土交通省 PLATEAU 那覇市 2020年度　桃＝経路中心　緑線＝路肩の外側",
          8,
          488,
        );
      },
      { id, photos, focus, lines, lanes, masks, rows, points, p, cameras },
    );
    await page.screenshot({ path: shots + "/" + id + "-overlay.png" });
  }
} finally {
  await b.close();
}
