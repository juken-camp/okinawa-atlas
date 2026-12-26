import { test } from "node:test";
import assert from "node:assert/strict";
import schools from "./schools.json" with { type: "json" };
import tiles from "./tiles.json" with { type: "json" };
import { readFileSync } from "node:fs";
import "./generate.mjs";
const courses = schools.flatMap((s) => s.courses);
test("学校・学科の一意性と年度別の件数", () => {
  assert.equal(schools.length, 70);
  assert.equal(new Set(schools.map((s) => s.name)).size, 70);
  assert.equal(courses.length, 164);
  assert.equal(new Set(courses.map((c) => c.id)).size, 164);
  assert.equal(courses.filter((c) => c.v[0] == null).length, 17);
  assert.equal(
    courses.reduce((sum, c) => sum + c.v[3], 0),
    14720,
  );
  for (const c of courses) {
    assert.ok(c.dept.length > 0);
    assert.ok(c.v[3] > 0 && c.v[4] >= 20 && c.v[4] <= 50);
    for (const n of [...c.v, c.special])
      assert.ok(n == null || (Number.isFinite(n) && n >= 0));
  }
});
test("全校の座標が地形内にあり各校に表示値がある", () => {
  const counts = tiles.map(() => 0);
  for (const s of schools) {
    const x = ((s.lon + 180) / 360) * 2048,
      y = (1 - Math.asinh(Math.tan((s.lat * Math.PI) / 180)) / Math.PI) * 1024;
    const i = tiles.findIndex(
      ([a, b, w, h]) => x >= a && y >= b && x < a + w / 256 && y < b + h / 256,
    );
    assert.ok(i >= 0 && s.height >= 0 && s.height < 530);
    counts[i]++;
    if (s.private) {
      assert.match(s.private.phone, /^0980?-\d{2,3}-\d{4}$/);
      assert.equal(new URL(s.private.url).protocol, "https:");
      assert.equal(s.courses.length, 0);
      continue;
    }
    for (let k = 0; k < 5; k++)
      assert.ok(s.courses.some((c) => c.v[k] != null));
  }
  assert.deepEqual(counts, [62, 1, 3, 4]);
});
test("静的HTMLと検索メタデータ", () => {
  const html = readFileSync("index.html", "utf8");
  assert.equal(html.match(/<article>/g).length, 70);
  assert.equal(html.match(/<section>/g).length, 164);
  for (const s of schools)
    assert.ok(html.includes(s.name + (s.name.endsWith("学院") ? "" : "高校")));
  const schema = JSON.parse(
    html.split('application/ld+json">')[1].split("</script>")[0],
  );
  assert.ok(readFileSync("public/sitemap.xml", "utf8").includes(schema.url));
  assert.ok(html.includes("og:image"));
});

import { gunzipSync } from "node:zlib";
import index from "./map-index.json" with { type: "json" };
import marks from "./landmarks.json" with { type: "json" };
test("詳細地図の全ファイル、学校の収録範囲、周辺の目印", () => {
  let shapes = 0;
  for (const key of index) {
    const { data, build } = JSON.parse(
      gunzipSync(readFileSync("public/map/" + key + ".bin")),
    );
    for (const rings of Object.values(data))
      for (const ring of rings)
        assert.ok(ring.length % 2 === 0 && ring.every(Number.isFinite));
    for (const building of build)
      assert.ok(
        building.length % 2 === 1 &&
          building.length >= 7 &&
          building.every(Number.isFinite),
      );
    shapes += build.length;
  }
  assert.ok(shapes > 40000);
  for (const school of schools) {
    const x = Math.floor(((school.lon + 180) / 360) * 4096),
      y = Math.floor(
        (1 - Math.asinh(Math.tan((school.lat * Math.PI) / 180)) / Math.PI) *
          2048,
      );
    assert.ok(index.includes(x + "-" + y), school.name);
  }
  assert.ok(marks.some(([n]) => n === "普天間飛行場"));
  assert.ok(
    marks.every(
      ([n, lon, lat]) => n && lon > 123 && lon < 129 && lat > 24 && lat < 28,
    ),
  );
});

test("70校の校舎の形状が異なり、一覧の模型画像がある", async () => {
  const { motifs } = await import("./motifs.ts");
  const { school } = await import("./campus.ts");
  const { createHash } = await import("node:crypto");
  assert.equal(motifs.length, schools.length);
  assert.equal(new Set(motifs.map((m) => m.kind)).size, 12);
  const shapes = motifs.map((style) => {
    const digest = createHash("sha256");
    for (const geometry of school(style)) {
      const positions = geometry.getAttribute("position").array;
      assert.ok(positions.length > 0 && positions.every(Number.isFinite));
      digest.update(positions);
      geometry.dispose();
    }
    return digest.digest("hex");
  });
  assert.equal(new Set(shapes).size, schools.length);
  assert.equal(
    readFileSync("public/campuses.webp").toString("ascii", 8, 12),
    "WEBP",
  );
});
test("私立11校の課程区分と連絡先", () => {
  const info = schools.flatMap((s) => (s.private ? [s.private] : []));
  assert.equal(info.length, 11);
  for (const track of ["全日制", "通信制"])
    assert.equal(info.filter((s) => s.track.includes(track)).length, 6);
  assert.equal(new Set(info.map((s) => s.phone)).size, 11);
});

test("3D地図の検索データと地図の一元化", async () => {
  const { gunzipSync } = await import("node:zlib");
  const items = JSON.parse(gunzipSync(readFileSync("public/places.bin")));
  assert.ok(items.length >= 16000);
  for (const [name, lon, lat, category] of items) {
    assert.ok(
      name && category && lon > 122 && lon < 130 && lat > 23 && lat < 29,
    );
  }
  for (const kind of ["コンビニ", "カフェ", "バス停", "公園", "道路"]) {
    assert.ok(items.some((row) => row[3] === kind));
  }
  const html = readFileSync("index.html", "utf8");
  assert.match(html, /id="targetPin"/);
  assert.doesNotMatch(html, /街歩き地図|id="street"|Google マップ/);
});

import { Network } from "./foot.ts";
test("徒歩道路網の整合性・北谷高校から国道58号沿いへの徒歩経路", () => {
  for (let i = 0; i < 4; i++) {
    const n = new Network(
      Uint8Array.from(gunzipSync(readFileSync("public/foot-" + i + ".bin")))
        .buffer,
    );
    assert.ok(n.n > 10000);
    assert.equal(n.offsets[n.n], n.edges.length);
    assert.ok(n.edges.every((id) => id < n.n));
    if (i !== 0) continue;
    const from = schools.find((s) => s.name === "北谷"),
      to = { lon: 127.76139, lat: 26.30241 };
    const r = n.route(from, to);
    assert.ok(r && r.length > 3100 && r.length < 3500 && r.path.length > 100);
    assert.ok(r.gaps.every((d) => d > 0 && d < 200));
    assert.equal(n.route(from, { lon: 124.15, lat: 24.34 }), null);
  }
});

test("孤立した校内通路に架空の接続を足さず、近接道路で止める", () => {
  const n = new Network(
    Uint8Array.from(gunzipSync(readFileSync("public/foot-0.bin"))).buffer,
  );
  const stop = { lon: 127.7848, lat: 26.32022 },
    school = schools.find((s) => s.name === "球陽");
  assert.equal(n.route(stop, school), null);
  const r = n.route(stop, { ...school, campus: true });
  assert.ok(r && r.gaps[1] > 60 && r.gaps[1] < 100 && r.length > 0);
  const reverse = n.route({ ...school, campus: true }, stop);
  assert.ok(reverse && reverse.gaps[0] > 60);
});

import { mainlandArea, labelOrder } from "./regions.ts";
test("本島の地域別表示順は日本時間の日付に合わせて循環する", () => {
  const areas = schools
    .filter((s) => s.lon > 127)
    .map((s) => mainlandArea(s.address));
  assert.equal(areas.length, 62);
  assert.equal(areas.filter((d) => d === 6).length, 10);
  const now = Date.parse("2026-07-01T00:00:00+09:00");
  const order = labelOrder(areas, now);
  assert.deepEqual(order, labelOrder(areas, now + 86400000 - 1));
  assert.equal(new Set(order).size, 62);
  assert.deepEqual(
    order.slice(0, 4).map((i) => areas[i]),
    [6, 5, 4, 7],
  );
  for (const region of [4, 5, 6, 7]) {
    const n = areas.filter((a) => a === region).length;
    const first = new Set(
      Array.from({ length: n }, (_, i) =>
        labelOrder(areas, now + i * 86400000).find((j) => areas[j] === region),
      ),
    );
    assert.equal(first.size, n);
  }
});
test("検索用タイトルと説明文をOGPに反映し、画面のサイト名を維持", () => {
  const html = readFileSync("index.html", "utf8");
  const title = "沖縄の高校3Dマップ｜県立・私立70校の一覧・地図・通学ルート";
  assert.ok(html.includes('"@type":"WebSite"'));
  assert.ok(html.includes(`<title>${title}</title>`));
  assert.ok(html.includes(`property="og:title" content="${title}"`));
  const description = html.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.match(description, /70校.*県立59校.*私立11校.*徒歩ルート/);
  assert.ok(html.includes(`property="og:description" content="${description}"`));
  assert.ok(html.includes(`"description":"${description}"`));
  for (const prefix of [
    "<h1>",
    'property="og:site_name" content="',
    '"name":"',
  ])
    assert.ok(html.includes(prefix + "沖縄の高校３Ｄマップ"));
});

import photos from "./photos.json" with { type: "json" };
import { readdirSync } from "node:fs";
test("県立57校・私立7校の写真・撮影者・原典とクレジット", () => {
  const html = readFileSync("index.html", "utf8");
  const expected = schools
    .filter(
      (s) =>
        ![
          "久米島",
          "宮古総合実業",
          "仙台育英学園沖縄",
          "エナジックスポーツ高等学院",
          "つくば開成国際",
          "瑞穂MSC",
        ].includes(s.name),
    )
    .map((s) => s.name)
    .sort();
  assert.deepEqual(photos.map((p) => p.school).sort(), expected);
  assert.deepEqual(
    readdirSync("public/schools").sort(),
    photos.map((p) => p.file).sort(),
  );
  assert.equal(new Set(photos.map((p) => p.pageUrl)).size, 64);
  for (const photo of photos) {
    assert.equal(
      !!photo.direct,
      !!schools.find((s) => s.name === photo.school)?.private,
    );
    const data = readFileSync("public/schools/" + photo.file);
    assert.equal(data.readUInt16BE(0), 0xffd8);
    assert.equal(data.readUInt16BE(data.length - 2), 0xffd9);
    assert.match(
      photo.pageUrl,
      /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/,
    );
    assert.ok(
      photo.author &&
        html.includes(photo.author) &&
        html.includes(photo.pageUrl),
    );
    if (photo.license !== "Public domain")
      assert.match(photo.licenseUrl, /^https:\/\/creativecommons\.org\//);
  }
  assert.doesNotMatch(html, /id="brand"[^>]*><img/);
  assert.ok(html.includes("Designed by <b>JUKEN CAMP</b></small>"));
  assert.equal(photos.find((p) => p.school === "浦添").file, "20.jpg");
});

test("ホーム画面アイコンと共有画像", () => {
  const html = readFileSync("index.html", "utf8");
  assert.ok(html.includes('rel="manifest" href="./manifest.webmanifest"'));
  assert.ok(html.includes('rel="apple-touch-icon" sizes="180x180" href="./icon-180.png?v=2"'));
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest","utf8"));
  for (const n of [32,180,192,512]) {
    const file = `icon-${n}.png`;
    const png = readFileSync("public/" + file);
    assert.equal(png.readUInt32BE(16), n);
    assert.equal(png.readUInt32BE(20), n);
    if (n >= 192) assert.ok(manifest.icons.some(i => i.src === file + "?v=2" && i.sizes === `${n}x${n}`));
  }
  const base = html.match(/rel="canonical" href="([^"]+)"/)[1];
  const image = new URL("share-map.jpg?v=2",base);
  assert.ok(html.includes(`property="og:image" content="${image}"`));
  assert.ok(html.includes(`name="twitter:image" content="${image}"`));
  assert.ok(readFileSync("public/share-map.jpg").length > 0);
});

test("本番SEO URLとGA4計測のホスト制限", async () => {
  const html = readFileSync("index.html", "utf8");
  const url = process.env.SITE_URL || "https://okinawa-map.jp/";
  assert.ok(html.includes(`rel="canonical" href="${url}"`));
  assert.ok(html.includes(`property="og:url" content="${url}"`));
  assert.ok(readFileSync("public/sitemap.xml", "utf8").includes(`<loc>${url}</loc>`));
  assert.ok(readFileSync("public/robots.txt", "utf8").includes(`Sitemap: ${url}sitemap.xml`));
  const tag = html.match(/<script>\s*(if \(window\.location\.hostname[\s\S]+?)<\/script>/)[1];
  const { runInNewContext } = await import("node:vm");
  for (const hostname of ["okinawa-map.jp", "okinawa-atlas.vercel.app", "localhost"]) {
    const window = {location: {hostname}};
    const scripts = [];
    const document = {createElement: () => ({}), head: {appendChild: script => scripts.push(script)}};
    runInNewContext(tag, {window, document});
    if (hostname === "okinawa-map.jp") {
      assert.equal(scripts.length, 1);
      assert.equal(scripts[0].src, "https://www.googletagmanager.com/gtag/js?id=G-FQL9J1QTR8");
      assert.equal(window.dataLayer[1][0], "config");
      assert.equal(window.dataLayer[1][1], "G-FQL9J1QTR8");
    } else {
      assert.equal(scripts.length, 0);
      assert.equal(window.dataLayer, undefined);
    }
  }
});

import {direct} from "./transit.ts";
test("通学体験は直通の順方向だけを使い、乗降前後は歩道網から計算する",()=>{
 const data=JSON.parse(readFileSync("public/bus.json","utf8"));
 for(const {stops,path} of data){
   assert.ok(stops.length>=2);
   stops.forEach(([name,index,x,y],i)=>{
     assert.ok(name && (!i||index>stops[i-1][1]));
     const [lon,lat]=path[index];
     assert.ok(Math.hypot((lon-x)*100000,(lat-y)*111000)<45.01);
   });
 }
 const network=new Network(Uint8Array.from(gunzipSync(readFileSync("public/foot-0.bin"))).buffer);
 const school=name=>({...schools.find(s=>s.name===name),campus:true});
 const trip=direct(data,network,school("那覇"),school("首里"));
 assert.equal(trip.board,"那覇高校前");
 assert.equal(trip.exit,"首里城公園入口");
 assert.ok(trip.legs.every(l=>l.length>0));
 assert.equal(direct(data,network,school("那覇"),school("八重山")),null);
});

test("県庁前駅と首里高校の車道は往復別に計算する",()=>{
 const net=new Network(Uint8Array.from(gunzipSync(readFileSync("public/car-0.bin"))).buffer);
 const a={lon:127.67933,lat:26.21438},s={...schools.find(v=>v.name==="首里"),campus:true};
 const outward=net.route(a,s),back=net.route(s,a);
 assert.ok(outward.length>3900&&back.length<3900);
 for(const route of [outward,back])assert.ok(route.length>3500&&route.length<4500);
});

test("街中の建物データと沖縄トリップの入口",()=>{
 let count=0;
 for(const key of index){
   const rows=JSON.parse(gunzipSync(readFileSync("public/blocks/"+key+".bin")));
   assert.ok(rows.every(b=>b.length>=7&&b.length%2===1&&b.every(Number.isFinite)&&b[0]>=2));
   count+=rows.length;
 }
 assert.equal(count,244826);
 const html=readFileSync("index.html","utf8");
 assert.match(html,/id="travelEntry".*沖縄トリップ/);
 assert.match(html,/id="pickDone"/);
});

import {
  BRIDGE,ONE_WAY,DARK,LIT,NO_WALK,UNPAVED,laneCount,crossWidth,laneOffset,
  vergeKind,vergePlan,allowOncoming,roadSpan
} from "./street-profile.ts";
test("街中の分岐・信号・橋・一方通行・車線・街灯の区間情報",()=>{
 const counts=[0,0,0];
 const styling=[0,0,0,0,0];
 for(const key of index){
   const rows=JSON.parse(gunzipSync(readFileSync("public/lanes/"+key+".bin")));
   for(const row of rows){
     const k=row[0],tags=row[5]||0;
     assert.ok(row.every(Number.isInteger));
     assert.ok(k>0&&k<20&&k%10>=3?row.length===5||row.length===6:(k===-1||k===-2)&&row.length===3);
     counts[k>0?0:-k]++;
     if(tags){
       assert.ok(tags<1024&&tags>0);
       assert.ok(!((tags&LIT)&&(tags&DARK)));
       assert.ok(crossWidth(k%10,tags)+2*1.95<=roadSpan);
       styling[0]++;
       if(tags&BRIDGE)styling[1]++;
       if(tags&ONE_WAY)styling[2]++;
       if(laneCount(tags))styling[3]++;
       if(tags&LIT)styling[4]++;
     }
   }
 }
 assert.ok(counts[0]>590000&&counts[1]>8000&&counts[2]>5000);
 assert.equal(counts.reduce((a,b)=>a+b),608405);
 assert.deepEqual(styling,[123649,5200,34601,111552,12427]);
});
test("車線数から表示幅を見積もり、一方通行と狭い車道では対向車を出さない",()=>{
 assert.equal(crossWidth(2,0),2);
 assert.equal(crossWidth(5,0),5);
 assert.equal(crossWidth(8,32|ONE_WAY),4.22);
 assert.ok(crossWidth(6,128)>11.5);
 assert.equal(laneCount(68),2);
 assert.equal(laneOffset(4.22,34),0);
 assert.equal(laneOffset(12,128),1.5);
 assert.equal(allowOncoming(5,0),true);
 assert.equal(allowOncoming(8,ONE_WAY),false);
 assert.equal(allowOncoming(8,71),false);
 assert.equal(allowOncoming(5,32),false);
 assert.equal(allowOncoming(4.3,0),false);
});
test("植栽と灯具を橋、林、歩道なし、消灯区間に応じて抑制",()=>{
 assert.equal(vergeKind(8,BRIDGE,1,2,9),"bridge");
 assert.equal(vergeKind(8,0,3,0,8),"rural");
 assert.equal(vergeKind(6,0,6,2,5),"park");
 assert.equal(vergeKind(6,UNPAVED,1,1,8),"narrow");
 assert.equal(vergeKind(7,NO_WALK,0,0,5),"narrow");
 assert.equal(vergeKind(7,LIT,0,0,8),"urban");
 let lights=0,beds=0;
 for(let i=0;i<100;i++)for(const side of [-1,1]){
   for(const kind of ["bridge","rural","narrow"]){
      const p=vergePlan(kind,DARK,8,side,i,128);
      assert.ok(!p.bed&&!p.tree&&!p.light);
   }
   const p=vergePlan("urban",LIT,7,side,i,128);
   if(p.light)lights++;
   if(p.bed)beds++;
   assert.equal(vergePlan("urban",DARK,7,side,i,128).light,false);
 }
 assert.ok(lights>=4&&lights<=6&&beds>0&&beds<24);
});
test("Blender製道路灯は金属・照明の2材質、1,500三角形以内",()=>{
 const model=readFileSync("public/street/road-lamp.glb");
 const json=JSON.parse(model.toString("utf8",20,20+model.readUInt32LE(12)));
 assert.deepEqual(json.materials.map(m=>m.name),["Zinc","LED panel"]);
 const shapes=json.meshes.flatMap(m=>m.primitives);
 assert.equal(shapes.length,2);
 const tris=shapes.reduce((n,s)=>n+json.accessors[s.indices].count/3,0);
 assert.ok(tris>=500&&tris<1500);
 assert.ok(model.length<30000);
});

import {corridor} from "./clearance.ts";
test("走行経路の内側と壁のそばだけを建物の除外対象にする",()=>{
 const blocked=corridor(t=>({x:128+t,z:-128}),69);
 const rect=(x,y,w,h)=>[5,x,y,x+w,y,x+w,y+h,x,y+h];
 assert.ok(blocked(rect(30,-24,42,48),128,-128));
 assert.ok(blocked(rect(34,2,22,17),128,-128));
 assert.ok(!blocked(rect(34,10,22,17),128,-128));
 assert.ok(!blocked(rect(150,-5,10,17),128,-128));
});

import ortho from "./ortho.json" with { type: "json" };
import education from "./education.json" with { type: "json" };

test("地理院の航空写真を全70校の中心で利用できる", () => {
  const keys = new Set(ortho);
  assert.equal(keys.size, 664);
  assert.equal(ortho.filter(k => k.startsWith("17/")).length,280);
  for (const s of schools) {
    const x = Math.floor(((s.lon + 180) / 360) * 16384);
    const y = Math.floor((1 - Math.asinh(Math.tan(s.lat * Math.PI / 180)) / Math.PI) * 8192);
    assert.ok(keys.has(`14/${x}/${y}`), s.name);
    const u=Math.floor((s.lon+180)/360*131072);
    const v=Math.floor((1-Math.asinh(Math.tan(s.lat*Math.PI/180))/Math.PI)*65536);
    assert.ok(keys.has(`17/${u}/${v}`), s.name);
  }
  for (const key of keys) {
    const data = readFileSync(`public/ortho/${key}.jpg`);
    assert.equal(data.readUInt16BE(0), 0xffd8);
    assert.equal(data.readUInt16BE(data.length - 2), 0xffd9);
  }
});
test("那覇DEM5Aの差分復号・欠測域・高度", () => {
  const bytes = gunzipSync(readFileSync("public/naha-dem.bin"));
  assert.equal(bytes.length, 1536 * 1280 * 2);
  let valid = 0, top = 0, v = 0;
  for (let i = 0; i < bytes.length / 2; i++) {
    if (i % 1536 === 0) v = 0;
    v = ((v + bytes.readInt16LE(i * 2)) << 16) >> 16;
    if (v === -32768) continue;
    assert.ok(v > -100 && v < 4000);
    top = Math.max(v,top);
    valid++;
  }
  assert.ok(top > 1000);
  assert.equal(valid,1555954);
});
test("那覇の広域表示と街中の建物形状・高さが一致する", () => {
  let high = 0;
  for (const key of ["3500-1738", "3501-1738", "3500-1739", "3501-1739"]) {
    const load = dir => JSON.parse(gunzipSync(readFileSync(`public/${dir}/${key}.bin`)));
    const detail = load("blocks");
    const shapes = new Set(detail.map(b => b.join(",")));
    for(const b of load("map").build) {
      assert.ok(shapes.has(b.join(",")));
      high = Math.max(high,b[0]);
    }
  }
  assert.equal(high,104);
});
test("国土数値情報の検索候補・電力設備・軽量3D素材", () => {
  assert.equal(education.length,437);
  assert.ok(education.every(([n,x,y])=>n && x>123 && x<129 && y>24 && y<28));
  const [poles,lines] = JSON.parse(readFileSync("public/power.json"));
  assert.deepEqual([poles.length,lines.length],[445,1638]);
  for(const name of ["tree","lamp"]){
    const model=readFileSync(`public/${name}.glb`);
    assert.equal(model.toString("ascii",0,4),"glTF");
    assert.equal(model.readUInt32LE(8),model.length);
    assert.ok(model.length < 1024 * 1024);
  }
  assert.equal(readFileSync("public/sky.hdr").toString("ascii",0,10),"#?RADIANCE");
});

import roofs from "./roofs.json" with { type: "json" };
test("那覇中心部のPLATEAU詳細モデルの面数・座標と写真の対応", () => {
  assert.equal(new Set(roofs.map(t => t[0])).size, 24);
  let triangles=0, photos=0;
  for (const [id,x,z,w,h,plain,count] of roofs) {
    const b=gunzipSync(readFileSync(`public/naha/${id}.bin`));
    assert.equal(b.length,10*count);
    assert.ok(plain<=count && plain%3===0 && count%3===0);
    assert.ok(x > -426 && x < -397 && z > 341 && z < 357);
    for(let i=0;i<count;i++) {
      assert.ok(b.readUInt16LE(i*2)/8192 <= w+.001);
      assert.ok(b.readUInt16LE((i+count)*2)/8192 <= h+.001);
    }
    if(plain!==count){
      const image=readFileSync(`public/naha/${id}.webp`);
      assert.equal(image.toString("ascii",8,12),"WEBP");
      photos++;
    }
    triangles+=count/3;
  }
  assert.equal(triangles,209193);
  assert.equal(photos,21);
});

import pilot from "./public/kokusai/city.json" with { type: "json" };
import drive from "./kokusai-route.json" with { type: "json" };
test("国際通りの建物ID・LOD2の面と写真タイルの対応", () => {
  const bytes = gunzipSync(readFileSync("public/kokusai/city.bin"));
  const n = pilot.buildings.reduce((n, b) => n + b[2], 0);
  assert.equal(n, 32391 * 3);
  assert.equal(bytes.length, n * 12);
  assert.equal(new Set(pilot.buildings.map(([id]) => id)).size, 622);
  for (const [id, tile, count, photo] of pilot.buildings) {
    assert.ok(id.startsWith("bldg_") && count % 3 === 0);
    assert.ok(
      roofs.some(
        ([key, , , , , plain, total]) =>
          key === tile && (!photo || plain < total),
      ),
    );
  }
  for (let i = 0; i < n; i++) {
    const x = bytes.readUInt16LE(2 * i) / 100 - 300;
    const s = 940 - bytes.readUInt16LE(2 * (i + n * 2)) / 50;
    assert.ok(Math.abs(x) < 175 && s > -160 && s < 750);
  }
});
test("国際通りの写真付き立面には面積を持つUVがある", () => {
  const bytes = gunzipSync(readFileSync("public/kokusai/city.bin"));
  const n = bytes.length / 12;
  const axis = (channel, vertex) =>
    bytes.readUInt16LE(2 * (channel * n + vertex));
  let start = 0,
    walls = 0,
    mapped = 0;
  for (const [, , count, photo] of pilot.buildings) {
    if (photo) {
      for (let i = start; i < start + count; i += 3) {
        const heights = [axis(1, i), axis(1, i + 1), axis(1, i + 2)];
        if (Math.max(...heights) - Math.min(...heights) < 300) continue;
        walls++;
        const du = (j) => axis(3, i + j) - axis(3, i);
        const dv = (j) => axis(4, i + j) - axis(4, i);
        if (Math.abs(du(1) * dv(2) - du(2) * dv(1)) > 1) mapped++;
      }
    }
    start += count;
  }
  assert.ok(walls > 12000 && mapped / walls > 0.999);
  const probe = readFileSync("public/kokusai/reflected.webp");
  assert.equal(probe.toString("ascii", 8, 16), "WEBPVP8X");
  assert.equal(probe.readUIntLE(24, 3) + 1, 4096);
  assert.equal(probe.readUIntLE(27, 3) + 1, 512);
  assert.ok(probe[20] & 16, "反射用の空抜きアルファ");
});
test("国際通りの走行位置と路面中心が全区間で一致する", () => {
  assert.equal(drive.length, 101);
  const [ox, oz] = pilot.origin,
    a = pilot.angle;
  drive.forEach(({ lon, lat }, i) => {
    const x = ((((lon + 180) / 360) * 2048 - 1752) * 256 - ox) * 69;
    const z =
      (((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 1024 -
        868) *
        256 -
        oz) *
      69;
    const [axis, y] = pilot.profile[32 + i];
    assert.ok(Math.abs(x * Math.cos(a) - z * Math.sin(a) - axis) < 0.001);
    assert.ok(Math.abs(x * Math.sin(a) + z * Math.cos(a) + 60 + 5 * i) < 0.001);
    assert.ok(y > 0 && y < 12);
  });
});

test("橋の標高スパイクを除去して左右の路肩とカメラの高さをそろえる", async () => {
  const { deck } = await import("./profile.ts");
  const points = [];
  for (let i = 0; i <= 80; i++) {
    const h = i === 10 ? 18 : i === 32 ? -5 : i > 46 ? 6 : 3;
    points.push(-1, h / 69, i, 1, h / 69, i);
  }
  const y = deck(points, 80);
  assert.equal(y(-1), y(0));
  assert.equal(y(2), y(1));
  for (let i = 0; i <= 80; i++) {
    assert.equal(points[6*i+1], points[6*i+4]);
    assert.equal(points[6*i+1], y(i/80));
    assert.ok(Math.abs(y(i/80)-y((i-1)/80))*69 <= .14501);
    if (i < 20) assert.ok(Math.abs(y(i/80)*69-3) < .001);
  }
});

test("通常経路用のBlender車両は塗装・灯具・立体形状を含む", () => {
  for (const name of ["kei","taxi"]) {
    const asset = readFileSync("public/street/"+name+".glb");
    assert.equal(asset.toString("ascii",0,4),"glTF");
    const model = JSON.parse(asset.toString("utf8",20,20+asset.readUInt32LE(12)));
    for(const label of ["AxleFront","AxleRear"]){
      const hub=model.nodes.find(n=>n.name===label);
      assert.ok(Math.abs(hub.translation[1]-.315)<.001);
      assert.ok((label==="AxleFront"?-1:1)*hub.translation[2]>1);
    }
    const names = model.materials.map(m=>m.name);
    assert.ok(names.includes("Paint") && names.includes("Headlight"), JSON.stringify(names));
    assert.ok(model.meshes.flatMap(m=>m.primitives).reduce((n,p)=>n+model.accessors[p.indices].count,0)>3000);
    assert.ok(asset.length < 190000);
  }
});

test("国際通りの歩行者4体の頂点・UV・三角形の整合性", () => {
  const bytes = gunzipSync(readFileSync("public/kokusai/walkers.bin"));
  let off = 0;
  for (let i = 0; i < 4; i++) {
    const n=bytes.readUInt32LE(off), count=bytes.readUInt32LE(off+4);
    assert.ok(n>3000 && n < 7000 && count % 3 === 0);
    off+=8;
    const parts=new Set();
    for(let j=0; j<n; j++,off+=12){
      const height=bytes.readInt16LE(off+2)/10000;
      assert.ok(height>-.05 && height<2.1);
      assert.ok(bytes.readUInt16LE(off+6)>0 && bytes.readUInt16LE(off+8)>0);
      const armWeight = bytes[off+10], part = bytes[off+11];
      if (part === 3 || height < 0.48) {
        assert.equal(armWeight, 0, "腕の動きで足元が変形しない");
        assert.ok(Math.abs(bytes.readInt16LE(off+4)) < 2500, "足元の前後幅");
      }
      parts.add(part);
    }
    assert.equal(parts.size,7);
    for(let j=0; j<count; j++,off+=2)assert.ok(bytes.readUInt16LE(off)<n);
    assert.ok(readFileSync("public/kokusai/walker"+i+".webp").length>10000);
  }
  assert.equal(bytes.length,off);
});

test("軽量化後の果物・かごに元の画像を貼るUVが残っている", () => {
  for(const name of ["food_lime_01","food_apple_01","food_lychee_01","wicker_basket_01"]){
    const bytes=readFileSync("public/kokusai/"+name+".glb");
    const doc=JSON.parse(bytes.toString("utf8",20,20+bytes.readUInt32LE(12)));
    const part=doc.meshes[0].primitives[0];
    const {POSITION,TEXCOORD_0}=part.attributes;
    assert.equal(doc.accessors[TEXCOORD_0].count,doc.accessors[POSITION].count);
    assert.ok(doc.accessors[part.indices].count <= 2400);
    assert.ok(readFileSync("public/kokusai/"+name+".webp").length>5000);
  }
});

import { bounds, overlaps, supplement } from "./infill.ts";
import { streetGrid } from "./verge.ts";
import { Vector3 } from "three";
import wayside from "./wayside.json" with { type: "json" };

test("全地域の街路設備を元タイルと照合し、70校の周辺が収録範囲内にある",()=>{
  assert.deepEqual(wayside.slice().sort(),index.slice().sort());
  const counts={};
  for (const key of wayside) {
    const rows=JSON.parse(gunzipSync(readFileSync("public/wayside/"+key+".bin")));
    for(const [kind,...v] of rows){
      assert.equal(v.length,["tree","light","bench"].includes(kind)?2:4);
      assert.ok(v.every(Number.isFinite));
      counts[kind]=(counts[kind]||0)+1;
      const u=(v[0]+(v[2]??v[0]))/2, z=(v[1]+(v[3]??v[1]))/2;
      assert.equal(key,(3504+Math.floor(u/8832))+"-"+(1736+Math.floor(z/8832)));
    }
  }
  for (const s of schools) {
    const x=Math.floor((s.lon+180)/360*4096),y=Math.floor((1-Math.asinh(Math.tan(s.lat*Math.PI/180))/Math.PI)*2048);
    assert.ok(wayside.includes(x+"-"+y),s.name);
  }
  assert.ok(counts.coast>120000 && counts.bench>450 && counts.light>2200 && counts.tree>3000);
});

test("地理院の補完建物を既存の建物や道路に重ねない",()=>{
  const old=bounds([[7,128,0,160,0,160,16,128,16]],-128,0);
  const overlap=bounds([[4,128,2,145,2,145,14,128,14]],-128,0)[0];
  assert.ok(overlaps(overlap,old));
  const newSite=[5,160,32,178,32,178,54,160,54];
  assert.ok(!overlaps(bounds([newSite],-128,0)[0],old));
  const blocked=corridor(t=>({x:-127+t,z:.33}),69);
  assert.ok(blocked(newSite,-128,0));
});
test("地理院の追加取得は初期状態でオフ、同時2件まで、解除時に中断",async(t)=>{
  const calls=[];
  t.mock.method(globalThis,"fetch",(url,{signal})=>new Promise((resolve,reject)=>{
    calls.push({url,signal});
    signal.addEventListener("abort",()=>reject(Error("cancel")));
  }));
  const layer=supplement(()=>{});
  layer.update(0,0,false);
  assert.equal(calls.length,0);
  layer.update(0,0,true);layer.update(0,0,true);
  assert.equal(calls.length,2);
  assert.ok(calls.every(c=>c.url.startsWith("https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/15/")));
  layer.update(0,0,false);
  assert.ok(calls.every(c=>c.signal.aborted));
});
test("斜面の粗い地形が道路や歩行者を覆わないようにする",()=>{
  const route={at:t=>new Vector3(-1+2*t,0,0),deck:()=>.25,t:.5,length:138};
  const adjacent=[-128,0].map(x=>streetGrid(x,0,0,0,()=>.3,route));
  for(const [j,g] of adjacent.entries()){
    const pos=g.getAttribute("position");
    let samples=0;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i)+(j-1)*128,z=pos.getZ(i);
      if(Math.abs(x)<.9&&z<.09){
        samples++;
        assert.ok(pos.getY(i)<.25);
      }
      if(z>8)assert.ok(Math.abs(pos.getY(i)-.3)<.00001);
    }
    assert.ok(samples>25);
    g.dispose();
  }
});

import { appearance, combine } from "./frontage.ts";
test("建物外周・用途・駐車場が既存の街区と対応し、既存建物を置き換えない", () => {
  let total = 0, lots = 0, fronts = 0, tagged = 0;
  for (const key of index) {
    const load = dir => JSON.parse(gunzipSync(readFileSync("public/"+dir+"/"+key+".bin")));
    const rows = load("blocks"), data = load("frontage");
    const [base, added, styles, parking] = data;
    assert.equal(base, rows.length);
    assert.equal(base + added.length, styles.length);
    const merged = combine(rows, data);
    assert.equal(merged.length, styles.length);
    for (let i = 0; i < merged.length; i++) {
      const b = merged[i], meta = appearance(b, 37);
      if (i < base) assert.equal(rows[i], b);
      else assert.ok([3.3,6.6,9.9].includes(b[0]) && b.length >= 7 && b.length % 2 === 1 && b.every(Number.isFinite));
      assert.equal(meta.surveyed, i >= base);
      assert.ok(Number.isInteger(styles[i]) && styles[i] >= 0);
      assert.ok(meta.edge < (b.length - 1) / 2);
      if (meta.edge >= 0) fronts++;
      if ((styles[i]&7) === 1) tagged++;
    }
    assert.ok(parking.every(p => p.length >= 6 && p.length%2 === 0 && p.every(Number.isInteger)));
    total += added.length;
    lots += parking.length;
  }
  assert.equal(total, 69693);
  assert.equal(lots, 7937);
  assert.equal(tagged, 5512);
  assert.ok(fronts > 200000);
});
test("住宅を店舗にせず、区画情報の欠落や別版の混在時には元の建物だけを使う", () => {
  const homes = [[7,1,2,3,4,5,6]];
  assert.equal(combine(homes), homes);
  assert.equal(combine(homes, [0,[homes[0]],[1],[]]), homes);
  assert.equal(appearance(homes[0], 7).edge, -1);
  combine(homes, [1,[],[18],[]]);
  for(let n=0;n<100;n++){
    const style=appearance(homes[0],n);
    assert.equal(style.edge,1);
    assert.equal(style.entrance,2);
  }
});
test("海岸の砂浜は収録範囲内の地物で、北谷を含む", () => {
  const shores = JSON.parse(gunzipSync(readFileSync("public/shores.bin")));
  assert.ok(shores["3501-1737"].length);
  assert.ok(Object.keys(shores).every(k => index.includes(k)));
  const all = Object.values(shores).flat();
  assert.equal(all.length,835);
  assert.ok(all.every(p => p.length>=6 && p.length%2===0 && p.every(Number.isInteger)));
});

import { clearance, roofSite } from "./rooftop.ts";
test("屋上設備は凹形状の外に出ず、細い屋根や小さな物置には載せない",()=>{
  const ring = [[0,0],[17,0],[17,6],[7,6],[7,18],[0,18]].map(([x,y])=>({x,y}));
  assert.equal(clearance(ring,10,10),0);
  assert.equal(clearance(ring,3,3),3);
  const fittings=new Set();
  for(let seed=0;seed<200;seed++){
    const p=roofSite(ring,7,seed);
    if(!p)continue;
    assert.deepEqual(p,roofSite(ring,7,seed));
    fittings.add(p.kind);
    const [r,h]=({solar:[2.16,.786],condenser:[1.19,1.458],reservoir:[1.07,1.955]})[p.kind];
    assert.ok(clearance(ring,p.x,p.z) >= r*p.h/h+.64);
  }
  assert.equal(fittings.size,3);
  const narrow=[{x:0,y:0},{x:50,y:0},{x:50,y:2},{x:0,y:2}];
  assert.equal(roofSite(narrow,7,7),undefined);
  assert.equal(roofSite(ring,2,0),undefined);
});
test("屋上用Blenderモデルは各1プリミティブで、頂点色、法線と床レベルを保持する",()=>{
  for(const name of ["reservoir","solar","condenser"]){
    const glb=readFileSync("public/street/"+name+".glb");
    assert.equal(glb.readUInt32LE(8),glb.length);
    const model=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
    assert.equal(model.meshes.length,1);
    const [prim]=model.meshes[0].primitives;
    assert.equal(model.meshes[0].primitives.length,1);
    const pos=model.accessors[prim.attributes.POSITION];
    assert.ok(Math.abs(pos.min[1])<.001);
    assert.equal(model.accessors[prim.attributes.COLOR_0].count,pos.count);
    assert.equal(model.accessors[prim.attributes.NORMAL].count,pos.count);
    assert.ok(model.accessors[prim.indices].count<=1800);
  }
});

import survey from "./scripts/plateau-audit.json" with { type: "json" };
import areas from "./tran.json" with { type: "json" };
import { lotRow } from "./parking.ts";
test("PLATEAU原版との照合済み建物タイルと配信版が一致する",async()=>{
 const {createHash}=await import("node:crypto");
 let total=0;
 for(const [key,audit] of Object.entries(survey)){
  const data=readFileSync("public/blocks/"+key+".bin");
  assert.equal(createHash("sha256").update(data).digest("hex"),audit.sha256);
  const rows=JSON.parse(gunzipSync(data));
  assert.ok(rows.length>=audit.rows);
  assert.ok(rows.slice(0,audit.rows).every(b=>b.length>=7&&b[0]>=2));
  total+=audit.rows;
 }
 assert.equal(total,63475);
});
test("那覇市の道路面が地図と同じ原点で復元できる",()=>{
 assert.equal(areas.length,21);
 let total=0;
 for(const key of areas){
  const [u,v]=key.split("-").map(Number);
  const data=JSON.parse(gunzipSync(readFileSync("public/tran/"+key+".bin")));
  for(const [a,b,c,d,rings] of data){
   assert.ok(Math.abs((a+c)/2-(u-14016+.5)*22080)<20000);
   assert.ok(Math.abs((b+d)/2-(v-6944+.5)*22080)<20000);
   for(const ring of rings){
    assert.ok(ring.length>=8&&ring.length%2===0);
    assert.ok(ring.every((x,i)=>Number.isInteger(x)&&(i%2?b<=x&&x<=d:a<=x&&x<=c)));
    assert.equal(ring[0],ring.at(-2));
    assert.equal(ring[1],ring.at(-1));
   }
   total++;
  }
 }
 assert.equal(total,31641);
});
test("駐車枠は平面駐車場内に収まり、狭い敷地と出口のない列は使わない",()=>{
 const lot=[0,0,41,0,41,19,31,19,31,5,11,5,11,19,0,19];
 const row=lotRow(lot);
 assert.deepEqual(row,lotRow(lot));
 assert.ok(row.bays.length>0);
 for(const p of row.bays){
  assert.ok(p.x<11||p.x>31);
  assert.equal(p.z,3.05);
 }
 assert.equal(lotRow([0,0,20,0,20,6,0,6]).bays.length,0);
 assert.equal(lotRow([0,0,20,0,20,7,0,7]).bays.length,0);
});

import {crossingDistance} from "./crossings.ts";
import {serviceLines} from "./service-lines.ts";
test("横断歩道の停止線は前後で車線を変え、信号だけの場所には描かない",()=>{
 const controls=new Map([[9,-2],[29,-1],[47,-2]]);
 assert.equal(crossingDistance(14,controls),-4);
 assert.equal(crossingDistance(18,controls),0);
 assert.equal(crossingDistance(21,controls),3);
 assert.equal(crossingDistance(58,controls),20);
 assert.equal(crossingDistance(85,controls),-9);
});
test("架線の補完では登録済み電柱の周辺、トンネル、建物を横切る区間を避ける",()=>{
 const sites=Array.from({length:6},(_,n)=>({ring:[{x:10,y:n*16},{x:16,y:n*16},{x:16,y:n*16+7}],b:[8]}));
 function count(known=[[],[]],under=0,clear=()=>true){
  return serviceLines({box(){},quad(){}},32,64,m=>({x:0,z:m,y:0,w:6,dx:0,dz:1,under}),sites,known,0,0,clear,()=>false,[]);
 }
 assert.equal(count(),3);
 assert.equal(count([[[1,1]],[]]),0);
 assert.equal(count(undefined,1),0);
 assert.equal(count(undefined,0,(x,z)=>z!==32),0);
 sites.push({ring:[{x:-10,y:8},{x:2,y:8},{x:2,y:60},{x:-10,y:60}],b:[12]});
 assert.equal(count(),0);
});

import { transform as mapTransform, fitRoute, scaleBar, intersects } from "./inset-view.ts";
test("ミニマップは方位が変わっても進行方向を上、右折方向を右に保つ", () => {
  const center = { x: -432, z: 256 };
  for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 5.93]) {
    const toScreen = mapTransform(center, 20, angle, 55, 66);
    const step = (a) => toScreen({ x: center.x + Math.sin(a), z: center.z - Math.cos(a) });
    assert.deepEqual(toScreen(center), { x: 55, y: 66 });
    assert.ok(Math.abs(step(angle).x - 55) < 1e-8 && Math.abs(step(angle).y - 46) < 1e-8);
    assert.ok(Math.abs(step(angle + Math.PI/2).x - 75) < 1e-8 && Math.abs(step(angle + Math.PI/2).y - 66) < 1e-8);
  }
});
test("全経路は南北・東西・極短経路を縦横いずれの画面でも枠内に収める", () => {
  for (const [w,h] of [[364,512],[654,248]]) {
    for (const [x,z] of [[0,800],[1300,0],[-127,8],[0,0],[.001,.03]]) {
      const track = [{x:0,z:0},{x,z}];
      const focus = fitRoute(track,w,h);
      assert.ok(Number.isFinite(focus.scale));
      const project = mapTransform(focus,focus.scale,0,w/2,h/2);
      for (const p of track.map(project)) {
        assert.ok(p.x >= 44 && p.x <= w-74 && p.y >= 49 && p.y <= h-49);
      }
    }
  }
});
test("経路地図の縮尺は緯度に追従し、経路上の文字だけを避ける", () => {
  const naha = scaleBar(40, 485, 85);
  assert.equal(naha.label, "100 m");
  assert.ok(naha.width > 57 && naha.width < 60);
  assert.ok(scaleBar(40, 1900, 85).width < naha.width);
  assert.ok(intersects(0,0,20,20,9,9,12,12));
  assert.ok(!intersects(0,0,20,20,2,13,5,16));
  assert.ok(intersects(15,0,15,12,14,10,19,15));
  assert.ok(!intersects(13,0,13,12,14,10,19,15));
});

import { guide, towns, streets, sights } from "./street-guide.ts";

test("街の実況は全70校の町名と、沖縄本島・離島の実在する通りを照合できる", () => {
  const layer = name => JSON.parse(gunzipSync(readFileSync("public/guide-" + name + ".bin")));
  const areas = layer("towns");
  const locate = towns(areas), street = streets(layer("roads"));
  assert.equal(new Set(areas.map(t => t[0])).size, 40); // 渡名喜村には町名の付いた区域なし
  for (const s of schools) {
    const town = locate(s);
    assert.ok(town?.name && s.address.includes(town.city), s.name);
  }
  for (const [lon, lat, dx, dy, city, label] of [
    [127.693102, 26.217941, 0.93, 0.36, "那覇市", "国際通り"],
    [127.75586, 26.367555, -0.08, -0.997, "嘉手納町", "国道58号"],
    [123.8291615, 24.3985475, 0.668, 0.744, "竹富町", "県道215号白浜南風見線"],
  ]) {
    assert.equal(locate({lon, lat})?.city, city);
    assert.equal(street({lon, lat}, dx, dy, false), label);
  }
});

test("街の実況で交差する道や延長線を誤案内せず、歩道だけに並行道路の補足を付ける", () => {
  const lookup = streets([["東西通り", [-1000,0,1000,0]],["南北通り", [0,-1000,0,1000]]]);
  const p = {lon:0,lat:0};
  assert.equal(lookup(p, 0, 1, false), "南北通り");
  assert.equal(lookup(p, -1, 0, false), "東西通り");
  assert.equal(lookup({lon:0,lat:0.00006}, 1, 0, false), "");
  assert.equal(lookup({lon:0,lat:0.00006}, 1, 0, true), "東西通り沿い");
  assert.equal(lookup({lon:0.00101,lat:0}, 1, 0, true), "");
  assert.equal(lookup({lon:0,lat:0.0002}, 1, 0, true), "");
  const nearby = sights([{name:"海浜公園",kind:"公園",lon:0.0004,lat:0}]);
  assert.equal(nearby(p,0,1),"右手に海浜公園");
  assert.equal(nearby(p,0,-1),"左手に海浜公園");
});

test("街の実況は町内の穴を除き、先の町名・シーク・散策・到着・データ未取得に対応する", () => {
  const a = {lon:0,lat:0}, b = {lon:0.0008,lat:0};
  const g = guide();
  assert.equal(g.sample(a,()=>0,"car","那覇市",()=>a,100).address,"那覇市");
  const outer = [-1000,-1000,1000,-1000,1000,1000,-1000,1000];
  const inner = [-500,-500,500,-500,500,500,-500,500];
  g.areas([["那覇市","外町",[outer,inner]],["那覇市","内町",[inner]]]);
  g.roads([["東西通り", [-1000,0,1000,0]]]);
  const at = (p,mode)=>g.sample(p,()=>Math.PI/2,mode,"",()=>b,100);
  assert.deepEqual(at(a,"car"),{address:"那覇市 内町 ・ 東西通り",note:"この先は外町",compass:"東"});
  assert.equal(at(a,"car"),undefined);
  g.reset();
  assert.ok(at(a,"car"));
  assert.match(at(b,"car").address,/外町/);
  assert.equal(at(a,"roam").address,"那覇市 内町");
  assert.equal(at(a,"done").note,"目的地の周辺です");
});

import * as THREE from "three";
import { instanceView } from "./instance-view.ts";
test("街路の描画を視界と日影に絞り、向きを変えても車色や歩行の位相を維持", () => {
  const root = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  sun.position.set(0, 10, 0);
  sun.castShadow = true;
  root.add(sun, sun.target);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
  const geometry = new THREE.SphereGeometry(0.2, 16, 16);
  const batch = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshBasicMaterial(),
    5,
  );
  batch.castShadow = true;
  batch.frustumCulled = false;
  root.add(batch);
  const positions = [80, 2, -16, -3, 3];
  const actor = new THREE.Mesh(geometry);
  positions.forEach((z, i) => {
    batch.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, z));
    batch.setColorAt(i, new THREE.Color(i, 0, 1));
    actor.morphTargetInfluences = [i / 8, 1 - i / 8];
    batch.setMorphAt(i, actor);
  });
  const matrices = batch.instanceMatrix.array,
    colors = batch.instanceColor.array,
    weights = batch.morphTexture.image.data;
  root.updateMatrixWorld();
  const clip = instanceView();
  const ids = () =>
    Array.from({ length: batch.count }, (_, k) => {
      const i = batch.instanceColor.array[k * 3];
      assert.equal(batch.morphTexture.image.data[k * 3 + 1], i / 8);
      assert.equal(batch.instanceMatrix.array[k * 16 + 14], positions[i]);
      return i;
    }).sort();
  clip.start(root, camera, sun);
  assert.deepEqual(ids(), [2, 3]);
  batch.onBeforeShadow();
  assert.deepEqual(ids(), [1, 2, 3, 4]);
  batch.onAfterShadow();
  assert.deepEqual(ids(), [2, 3]);
  clip.restore();
  assert.equal(batch.instanceMatrix.array, matrices);
  assert.equal(batch.instanceColor.array, colors);
  assert.equal(batch.morphTexture.image.data, weights);
  assert.deepEqual(ids(), [0, 1, 2, 3, 4]);
  sun.castShadow = false;
  camera.rotateY(Math.PI);
  camera.updateMatrixWorld();
  clip.start(root, camera, sun);
  assert.deepEqual(ids(), [1, 4]);
  clip.restore();
  assert.equal(batch.castShadow, true);
  assert.deepEqual(ids(), [0, 1, 2, 3, 4]);
});

import {
  coverCell,
  coverKey,
  coverCount,
  coverPixels,
  habitat,
  photoCover,
  protectedLand,
} from "./cover.ts";
test("全103区画の衛星分類を道路と同じ地図座標で参照、境界と負座標に対応", () => {
  assert.equal(coverCell(0, 0), 0);
  assert.equal(coverCell(-0.001, -0.001), coverCount - 1);
  assert.equal(coverCell(-128, 128), 0);
  assert.equal(coverKey(-14, 1), "3490-1737");
  const codes = new Set([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100]);
  let n = 0;
  for (const key of index) {
    const pixels = gunzipSync(readFileSync("public/land/" + key + ".bin"));
    assert.equal(pixels.length, coverCount);
    for (const code of new Set(pixels)) assert.ok(codes.has(code));
    if (key === "3490-1737") {
      const focus = coverCell(
        (3490.248965071034 - 3504) * 128,
        (1737.162984666826 - 1736) * 128,
      );
      assert.equal(focus, 166 * 1024 + 254);
      const weights = coverPixels(pixels);
      assert.equal(weights.length, coverCount);
      for (const [category, rgba] of [
        [10, 0xf000],
        [30, 0x0f00],
        [40, 0x00f0],
        [50, 0],
        [80, 0],
      ])
        assert.equal(weights[pixels.indexOf(category)], rgba);
    }
    n++;
  }
  assert.equal(n, 103);
  assert.throws(() => coverPixels(new Uint8Array(12)));
});
test("航空写真の欠測と植生なしを分け、水面や舗装を畑や林にしない", () => {
  assert.deepEqual(
    [
      ...photoCover(
        new Uint8ClampedArray([
          0, 0, 0, 0, 150, 147, 144, 255, 74, 99, 48, 255, 113, 142, 96, 255,
        ]),
      ),
    ],
    [255, 0, 2, 1],
  );
  assert.equal(habitat(10, 0, -1), 2);
  assert.equal(habitat(10, 1, 0), 0);
  assert.equal(habitat(40, 0, -1), 3);
  assert.equal(habitat(80, 2, 2), 0);
  assert.equal(habitat(50, 1, 2), 2);
  assert.equal(habitat(0, 0, -1), 0);
});
test("植生の配置判定が建物の内部、駐車場の縁、道路面を除外し、中庭は残す", () => {
  const no = protectedLand();
  no.add(
    [
      [-32, -26, 45, -26, 45, 56, -32, 56],
      [-17, -13, 14, -13, 14, 10, -17, 10],
    ],
    0.8,
  );
  no.add([[88, 33, 98, 33, 90, 59]], 1);
  assert.ok(no.contains(30, 30));
  assert.ok(no.contains(-22, 0));
  assert.ok(!no.contains(0, 0));
  assert.ok(no.contains(45.45, 45));
  assert.ok(!no.contains(46.45, 45));
  assert.ok(no.contains(89, 41));
  assert.ok(!no.contains(98, 52));
});

import {
  decodePlots, plotSize, paintPlots, plotPixels, plotCell,
  plotsInRange, plotHabitat, wallInterval
} from "./plots.ts";

test("OSM 土地利用・塀は全103区画で独立して展開でき、座標範囲と形状が正しい", () => {
  const counts = new Array(13).fill(0);
  let holes=0,measured=0;
  for (const id of index) {
    const rows=JSON.parse(gunzipSync(readFileSync("public/plots/"+id+".bin")));
    for (const [kind,h,...parts] of rows) {
      assert.ok(kind>=1 && kind<=12 && Number.isInteger(kind));
      assert.ok(h>=0 && Number.isInteger(h));
      if(kind>=10 && h>0) measured++;
      counts[kind]++;
      assert.ok(parts.length>0);
      holes+=parts.length-1;
      for(const ring of parts){
        assert.ok(ring.length%2===0 && ring.length>=(kind<10 ? 6:4));
        assert.ok(ring.every(n=>Number.isInteger(n)&&n>=0&&n<=16384));
      }
    }
  }
  assert.deepEqual(counts,[0,7176,4518,12175,656,1604,3508,623,469,1216,3484,1073,763]);
  assert.ok(holes>0 && measured>0);
});
test("敷地の中庭、重なる舗装面、隣接タイルでも地面と植生の判断が一致",()=>{
  const west=decodePlots("3503-1736",[
    [9,0,[16374,50,16384,50,16384,60,16374,60]],
    [1,0,[16256,0,16384,0,16384,128,16256,128],[16280,20,16300,20,16300,110,16280,110]]
  ]);
  const east=decodePlots("3504-1736",[
    [3,0,[0,0,100,0,100,128,0,128]],
    [12,18,[0,0,0,128]],
  ]);
  const {land,walls}=plotsInRange([west,east],0,0);
  assert.equal(walls.length,1);
  assert.equal(walls[0].bottom,69);
  assert.equal(walls[0].height,1.8);
  const cells=new Uint8Array(plotSize**2);
  const pixels=new Uint16Array(cells.length);
  paintPlots(cells,land,0,0);
  plotPixels(cells,pixels);
  assert.equal(plotCell(cells,-58,22),1);
  assert.equal(plotCell(cells,-50,22),0);
  assert.equal(plotCell(cells,-2,30),9);
  assert.equal(plotCell(cells,-.1,20),1);
  assert.equal(plotCell(cells,0,20),3);
  assert.equal(plotCell(cells,55,20),0);
  assert.equal(plotCell(pixels,-.1,20),0xf000);
  assert.equal(plotCell(pixels,0,20),0x00f0);
  assert.equal(plotCell(pixels,-2,30),0x0ff0);
  paintPlots(cells,land,24,9);
  assert.equal(plotCell(cells,-26,21),9);
  assert.equal(plotCell(cells,39,20),0);
  assert.equal(plotCell(cells,-999,20),0);
  assert.equal(plotsInRange([west,east],510,0).land.length,0);
});
test("耕地は樹林に化けず、運動場・工事用地・非緑地の写真と水面には生やさない",()=>{
  assert.equal(plotHabitat(3,2,false,-1),3);
  assert.equal(plotHabitat(1,0,false,-1),2);
  assert.equal(plotHabitat(1,2,true,2),0);
  assert.equal(plotHabitat(1,2,false,0),0);
  for(const id of [4,7,8,9])assert.equal(plotHabitat(id,2,false,2),0);
  assert.equal(plotHabitat(0,1,false,1),1);
});
test("長い塀を現在地の近くで切り出しても支柱の間隔が変わらない",()=>{
  assert.deepEqual(wallInterval(-500,0,500,0,100),[.4,.6]);
  assert.deepEqual(wallInterval(30,-200,30,200,100),[.25,.75]);
  assert.deepEqual(wallInterval(15,-20,5,15,100),[0,1]);
  assert.equal(wallInterval(120,0,120,110,100),undefined);
  assert.equal(wallInterval(0,0,0,0,100),undefined);
});

test("日陰の葉は周りの色むらと植生の根拠がある時だけ使い、海・道路には使わない",()=>{
  const px=new Uint8ClampedArray(7*7*4);
  for(let i=0;i<49;i++)px.set([45,63,65,255],4*i);
  const key=3*7+3;
  assert.equal(photoCover(px,7)[key],0);
  px.set([55,78,77,255],4*(key+2));
  assert.equal(photoCover(px)[key],0);
  assert.equal(photoCover(px,7)[key],3);
  assert.equal(habitat(10,0,3),2);
  assert.equal(habitat(50,0,3),0);
  assert.equal(habitat(80,2,3),0);
  assert.equal(plotHabitat(9,2,false,3),0);
  px.fill(0,4*(key+2));
  assert.equal(photoCover(px,7)[key],0);
});
import { coastField,seaAt } from "./coast.ts";
test("海岸の向きと入江に応じた波打ち際を地表だけに描き、移動後に残さない",()=>{
  const field=new Uint8Array(128*128*2);
  const rows=[["coast",-55,0,55,0],["coast",55,11,-55,11],["tree",0,0]];
  assert.equal(coastField(field,128,128,rows,0,0),2);
  assert.ok(!seaAt(field,128,128,2,-1));
  assert.ok(seaAt(field,128,128,2,1));
  assert.ok(seaAt(field,128,128,2,9));
  assert.ok(!seaAt(field,128,128,2,13));
  coastField(field,128,128,rows,40,33);
  assert.ok(seaAt(field,128,128,-38,-32));
  assert.equal(coastField(field,128,128,rows,340,230),0);
  assert.ok(!field.some(Boolean));
});
