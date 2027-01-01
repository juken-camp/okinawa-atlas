import { test } from "node:test";
import assert from "node:assert/strict";
import schools from "./schools.json" with { type: "json" };
import tiles from "./tiles.json" with { type: "json" };
import { readFileSync } from "node:fs";
import "./generate.mjs";
const courses = schools.flatMap((s) => s.courses);
test("学校・学科の一意性と年度別の件数", () => {
  assert.equal(schools.length, 71);
  assert.equal(new Set(schools.map((s) => s.name)).size, 71);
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
  assert.deepEqual(counts, [62, 1, 4, 4]);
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

test("71校の校舎の形状が異なり、一覧の模型画像がある", async () => {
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
    readFileSync("artwork/campuses.webp").toString("ascii", 8, 12),
    "WEBP",
  );
});
test("私立12校の課程区分と連絡先", () => {
  const info = schools.flatMap((s) => (s.private ? [s.private] : []));
  assert.equal(info.length, 12);
  for (const track of ["全日制", "通信制"])
    assert.equal(info.filter((s) => s.track.includes(track)).length, track==="全日制"?6:7);
  assert.equal(new Set(info.map((s) => s.phone)).size, 12);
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
  assert.ok(!/id="street"|Google マップ/.test(readFileSync("index.html","utf8")));
});

import { Network } from "./foot.ts";
test("徒歩道路網の整合性・北谷高校から国道58号沿いへの徒歩経路", () => {
  for (let i = 0; i < 4; i++) {
    const n = new Network(
      Uint8Array.from(gunzipSync(readFileSync("public/walk-" + i + ".bin")))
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
    Uint8Array.from(gunzipSync(readFileSync("public/walk-0.bin"))).buffer,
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
import photos from "./photos.json" with { type: "json" };
import { readdirSync } from "node:fs";
test("県立57校・私立7校の写真・撮影者・原典とクレジット", () => {
  const html = readFileSync("index.html", "utf8");
  const expected = schools
    .filter(
      (s) =>
        ![
          "久米島", "沖縄中央",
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
    assert.ok(photo.author)
    const thumb=readFileSync("public/thumb/"+photo.file.replace(".jpg",".webp"))
    assert.equal(thumb.toString("ascii",8,12),"WEBP")
    if (photo.license !== "Public domain")
      assert.match(photo.licenseUrl, /^https:\/\/creativecommons\.org\//);
  }
  assert.doesNotMatch(html, /id="brand"[^>]*><img/);
  assert.ok(html.includes("Designed by JUKEN CAMP"));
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
  const image = new URL("share-map.jpg?v=4",base);
  assert.ok(html.includes(`property="og:image" content="${image}"`));
  assert.ok(html.includes(`name="twitter:image" content="${image}"`));
  assert.ok(readFileSync("public/share-map.jpg").length > 0);
});

import {direct} from "./transit.ts";
test("直通バス検索は直通の順方向だけを使い、乗降前後は歩道網から計算する",()=>{
 const data=JSON.parse(gunzipSync(readFileSync("public/bus.bin")));
 for(const {stops,path} of data){
   assert.ok(stops.length>=2);
   stops.forEach(([name,index,x,y],i)=>{
     assert.ok(name && (!i||index>stops[i-1][1]));
     const [lon,lat]=path[index];
     assert.ok(Math.hypot((lon-x)*100000,(lat-y)*111000)<45.01);
   });
 }
 const network=new Network(Uint8Array.from(gunzipSync(readFileSync("public/walk-0.bin"))).buffer);
 const school=name=>({...schools.find(s=>s.name===name),campus:true});
 const [trip]=direct(data,network,school("那覇"),school("首里"));
 assert.equal(trip.board,"那覇高校前");
 assert.equal(trip.exit,"首里城公園入口");
 assert.ok(trip.legs.every(l=>l.length>0));
 assert.equal(direct(data,network,school("那覇"),school("八重山")).length,0);
});
import ortho from "./ortho.json" with { type: "json" };
import education from "./education.json" with { type: "json" };

test("地理院の航空写真を全71校の中心で利用できる", () => {
  const keys = new Set(ortho);
  assert.ok(keys.size>=1928);
  assert.equal(keys.size,ortho.length)
  assert.equal(keys.size,readdirSync("public/ortho",{recursive:true}).filter(s=>s.endsWith(".jpg")).length)
  for (const s of schools) {
    const x = Math.floor(((s.lon + 180) / 360) * 16384);
    const y = Math.floor((1 - Math.asinh(Math.tan(s.lat * Math.PI / 180)) / Math.PI) * 8192);
    assert.ok(keys.has(`14/${x}/${y}`), s.name);
    const u=Math.floor((s.lon+180)/360*131072);
    const v=Math.floor((1-Math.asinh(Math.tan(s.lat*Math.PI/180))/Math.PI)*65536);
    assert.ok(keys.has(`18/${Math.floor((s.lon+180)/360*262144)}/${Math.floor((1-Math.asinh(Math.tan(s.lat*Math.PI/180))/Math.PI)*131072)}`),s.name)
    for(const z of [15,16,17])assert.ok(keys.has(`${z}/${u>>(17-z)}/${v>>(17-z)}`), s.name);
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
test("国土数値情報の検索候補", () => {
  assert.equal(education.length,437);
  assert.ok(education.every(([n,x,y])=>n && x>123 && x<129 && y>24 && y<28));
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

import {catalog,blankFilter,filterSchools,normal,range,rollup,safe,bySlug} from "./catalog.ts";
import {districtState,zoneOf,subdivisions,cities} from "./zones.ts"
import {calendarFile,milestones,todayJST,nextEvent,relativeDay} from "./calendar.ts"
import {courseRows} from "./directory.ts"
import {coursesById} from "./school-view.ts"
import {filterCompare} from "./session.ts"
import {labelFor} from "./ui.ts"
import {areaOf,slopePalette} from "./map-state.ts"
import {sources} from "./sources.ts"
const search=(overrides={},times,saved)=>filterSchools({...blankFilter(),...overrides},times,saved)
const count=(arr,k)=>Object.fromEntries(Object.entries(Object.groupBy(arr,row=>row[k])).map(([k,v])=>[k,v.length]))
const all=catalog.flatMap(s=>s.courses)
const sum=(arr)=>arr.reduce((a,b)=>a+b,0)
test("71校の詳細データと公式の課程別在籍者を照合",()=>{
  assert.equal(catalog.length,71)
  assert.equal(catalog.filter(s=>s.isPrivate).length,12)
  assert.equal(catalog.filter(s=>s.guide).length,59)
  assert.equal(new Set(catalog.map(s=>s.slug)).size,71)
  for(const s of catalog){
    assert.equal(s.island,areaOf(s))
    assert.match(s.slug,/^[a-z0-9-]+$/)
    assert.equal(bySlug(s.slug),s)
    assert.ok(cities.includes(s.city),s.name+s.city)
    assert.match(s.contact.phone,/^0980?-\d{2,3}-\d{4}$/)
    assert.match(s.contact.postal,/^[0-9]{3}-[0-9]{4}$/)
    assert.ok(s.contact.kana)
    if(!s.isPrivate)assert.ok(s.guide.length>=25)
    for(const u of [s.contact.url,s.contact.exam,s.private?.url].filter(Boolean))assert.equal(new URL(u).protocol,"https:")
    for(const c of s.courses){
      assert.equal(coursesById.get(c.id).s,s)
      assert.match(c.id,/^[a-z0-9-]+$/)
      assert.ok(!/定時制.*定時制/.test(labelFor(c)))
      assert.ok(!s.isPrivate||c.v.every(n=>n==null))
    }
  }
  assert.equal(sum(catalog.filter(s=>s.isPrivate).flatMap(s=>Object.values(s.contact.enrollment))),27192)
  assert.equal(sum(catalog.filter(s=>!s.isPrivate).flatMap(s=>Object.values(s.contact.enrollment))),40710)
  assert.equal(catalog.find(s=>!s.admission).short,"昭和薬科大学附属")
  assert.equal(search({available:true}).length,70)
})
test("県立全日・定時164件に通信2件と私立13件を重複なく追加",()=>{
 assert.equal(all.length,179)
 assert.equal(coursesById.size,179)
 assert.deepEqual(count(all,"track"),{"全日制":162,"定時制":8,"通信制":9})
 const standard=all.filter(c=>!c.other)
 assert.equal(standard.length,164)
 assert.deepEqual(count(standard,"ratio"),{"5:5":143,"4.5:5.5":11,"4:6":10})
 assert.deepEqual(count(standard,"frame"),{"◎":27,"○":28,"×":109})
 assert.equal(rollup(standard,3),14720)
 assert.equal(rollup(all.filter(c=>c.track==="通信制"),3),330)
 assert.equal(rollup(all.filter(c=>c.zone==="private"),3),null)
 assert.equal(standard.filter(c=>!!c.zone).length,42)
 assert.equal(search({query:"西原高校"})[0].courses.length,2)
 assert.equal(search({query:"那覇商業",track:"定時制"}).length,0)
 assert.equal(search({group:"public",track:"通信制"}).length,2)
 assert.equal(search({group:"private",track:"通信制"}).length,7)
})
test("高校検索で表記ゆれ・正式名・略称・学科と市町村の組み合わせを扱う",()=>{
 for(const [q,s] of [["沖縄県立那覇高等学校","那覇"],["ナハコクサイ","那覇国際"],["Ｎ高校","N"],["沖尚","沖縄尚学"],["伊良部","沖縄中央"],["那覇市 染織","首里"],["未来工科","美来工科"],["豊見城南高校","豊見城南"]]){
   assert.equal(search({query:q})[0]?.school.short,s,q)
 }
 for(const s of catalog)assert.ok(search({query:s.name}).some(m=>m.school===s))
 assert.equal(search({query:"首里 染織",field:"普通科"}).length,0)
 assert.equal(search({group:"private",low:"35"}).length,0)
 assert.equal(search({query:"* <script>"}).length,0)
 assert.equal(search({region:"0"}).length,62)
 assert.equal(search({region:"6"}).length,10)
 assert.equal(search({region:"2"}).length,4)
 assert.equal(search({ratio:"4:6",frame:"×"}).flatMap(m=>m.courses).length,standardCount())
 function standardCount(){return all.filter(c=>c.ratio==="4:6"&&c.frame==="×").length}
 assert.equal(search({},new Map(),new Set(["首里","N"])).length,2)
 assert.equal(normal("首里高等学校"),normal("首里高校"))
 assert.equal(safe("<b>高校&A</b>"),"&lt;b&gt;高校&amp;A&lt;/b&gt;")
})
test("絞り込みの値は学科単位で扱い、徒歩の未計算校を並び順の末尾へ",()=>{
 const times=new Map([[5,20],[2,15],[24,42]])
 const rows=search({minutes:"20",sort:"near"},times)
 assert.deepEqual(rows.map(m=>m.time),[15,20])
 const matches=search({field:"調理"})
 assert.equal(matches.length,0)
 for(const val of ["dev","quota","ratio","grades","cap","near"]){
   const sorted=courseRows(search({},times),val,false)
   const k=["dev","grades","ratio","quota","cap","near"].indexOf(val)
   const nums=sorted.map(({t,c})=>k===5?t:c.v[k])
   assert.equal(nums.length,179)
   for(let i=1;i<nums.length;i++){
    if(nums[i]!=null)assert.ok(nums[i-1]!=null&&nums[i-1]>=nums[i])
   }
 }
 const top=search({query:"開邦",low:"65"})
 assert.ok(top.length&&top[0].courses.every(c=>c.v[0]>=65))
 assert.equal(range(top[0].courses,0),"67")
})
test("保護者の住所として全41市町村と規則の追加区域を判別",()=>{
 assert.equal(cities.length,41);assert.equal(new Set(cities).size,41)
 assert.equal(districtState("首里","那覇","南風原町",""),"special")
 assert.equal(districtState("首里","那覇","八重瀬町",""),"outside")
 assert.equal(districtState("首里","那覇","那覇市",""),"within")
 assert.equal(districtState("首里","那覇","本部町","水納中"),"special")
 assert.equal(districtState("首里","那覇","本部町","other"),"outside")
 assert.equal(districtState("北山","国頭","竹富町",""),"special")
 assert.ok(subdivisions("浦添市").includes("港川中"))
 assert.equal(districtState("宜野湾","中頭","浦添市",""),"check")
 assert.equal(districtState("宜野湾","中頭","浦添市","港川中"),"special")
 assert.equal(districtState("宜野湾","中頭","浦添市","other"),"outside")
 assert.equal(zoneOf("小禄","oroku-gei","全日制","普通科"),"")
 assert.equal(zoneOf("南風原","haebaru-kyodo","全日制","普通科"),"")
 assert.equal(zoneOf("首里","shuri-g","全日制","普通科"),"那覇")
 assert.ok(search({town:"名護市",zoneOnly:true,query:"首里高校"})[0].courses.every(c=>c.dept.includes("染織")))
 for(const town of cities){
  const matches=search({town,zoneOnly:true})
  assert.ok(matches.length && matches.every(m=>!m.school.isPrivate))
 }
})
test("共有URLは実際の学科IDだけを最大4件受け付ける",()=>{
 const ids=Array.from(coursesById.keys())
 assert.deepEqual(filterCompare(["<script>",null,"",ids[1],"自宅",ids[1],ids[3]]),[ids[1],ids[3]])
 assert.deepEqual(filterCompare(ids),ids.slice(0,4))
 assert.deepEqual(filterCompare({}),[])
 assert.deepEqual(filterCompare(null),[])
})
test("入試日程は日本時間。日をまたがない申出と複数日の日程をカレンダーで区別",()=>{
 assert.equal(todayJST(Date.parse("2027-01-17T14:59:59Z")),"2027-01-17")
 assert.equal(todayJST(Date.parse("2027-01-17T15:00:00Z")),"2027-01-18")
 assert.equal(relativeDay(nextEvent("2027-01-19"),"2027-01-19"),"期間中")
 assert.equal(relativeDay(nextEvent("2027-01-28"),"2027-01-28"),"今日まで")
 assert.equal(nextEvent("2027-04-01"),undefined)
 const text=calendarFile(milestones)
 const lines=text.split("\r\n")
 assert.equal(milestones.length,16)
 assert.equal(new Set(lines.filter(t=>t.startsWith("UID:"))).size,16)
 assert.equal(lines.filter(t=>t==="END:VEVENT").length,16)
 assert.ok(lines.every(line=>Buffer.byteLength(line)<=75))
 assert.match(text,/DTSTART;VALUE=DATE:20270118\r\nDTEND;VALUE=DATE:20270129/)
 assert.match(text,/DTSTART;VALUE=DATE:20270205\r\nDTEND;VALUE=DATE:20270206/)
 assert.match(text,/DTSTART;VALUE=DATE:20270208\r\nDTEND;VALUE=DATE:20270209/)
 assert.ok(text.replaceAll("\r\n ","").includes(sources.entries))
})


import rail from "./rail.json" with {type:"json"}
import {railway} from "./transit.ts"
import {profile,walkingTime,cutOff} from "./commute.ts"
import {steps,structure,signalNode,crossingNode} from "./foot.ts"
const loadWalk=(key)=>Uint8Array.from(gunzipSync(readFileSync("public/"+key+".bin"))).buffer
const network=(id)=>{
 const n=new Network(loadWalk("walk-"+id))
 n.setElevation(loadWalk("elevation-"+id))
 return n
}
const station=n=>({lat:rail.stops[n][3],lon:rail.stops[n][2]})
const campus=(name)=>({...catalog.find(s=>s.short===name),campus:true})
test("全島の歩行グラフと標高の識別子が一致し、標高の欠測値が補間に混入しない",()=>{
 let valid=0,total=0
 for(let i=0;i<4;i++){
   const g=network(i)
   total+=g.n
   assert.equal(g.n,[594191,13887,50456,48656][i])
   assert.equal(g.n,g.heights.length)
   assert.equal(g.n,g.flags.length)
   assert.equal(g.attributes.length,g.edges.length)
   for(const h of g.heights){if(h===-32768)continue;valid++;assert.ok(h>=-300&&h<6000)}
   assert.ok(g.attributes.every(a=>a<16))
   assert.ok(g.flags.every(a=>!(a&~48)))
   for(const school of catalog.filter(s=>s.island===i)){
     const hit=g.route(school,school)
     assert.ok(hit&&hit.gaps[0]<201,school.name)
     assert.equal(hit.length,0)
   }
 }
 assert.equal(total,707190)
 assert.equal(valid,706584)
 assert.throws(()=>new Network(new ArrayBuffer(36)))
 assert.throws(()=>new Network(loadWalk("walk-1").slice(0,-1)))
})
test("陸橋・トンネル・欠測の空白を跨いで標高差を架空の坂にしない",()=>{
 const path=Array.from({length:7},(_,i)=>({lon:127,lat:26+.00018*i}))
 const r={path,length:120,gaps:[0,0],flags:[signalNode|crossingNode,steps,structure,structure,steps,steps],elevation:[1,2,3,190,107,108,109]}
 const a=profile(r)
 assert.equal(a.summary.ascent,null)
 assert.ok(a.summary.observedGain!==null&&a.summary.observedGain<7)
 assert.equal(a.summary.structures,1)
 assert.equal(a.summary.flights,2)
 assert.equal(a.summary.signals,1)
 assert.equal(a.summary.crossings,1)
 assert.equal(a.samples[3].metres,null)
 assert.ok(a.colorsForMap.includes(slopePalette.missing))
 const missing=profile({...r,elevation:undefined})
 assert.equal(missing.summary.observedGain,null)
 assert.equal(missing.summary.coverage,0)
 assert.ok(missing.samples.every(p=>p.grade==null&&p.metres==null))
 const straightforward=profile({...r,flags:[],elevation:[0,2,4,6,8,10,12]})
 assert.equal(straightforward.summary.ascent,12)
 assert.equal(straightforward.summary.descent,0)
 assert.equal(straightforward.summary.uphill,120)
 assert.equal(straightforward.summary.coverage,100)
 assert.equal(straightforward.steep.start,0)
 assert.ok(straightforward.colorsForMap.every(c=>c===slopePalette.up))
})
test("県庁前駅から首里高校の道路距離・登り・地図上の区間と階段を避ける代替路",()=>{
 const net=network(0),shuri=campus("首里"),origin=station(6)
 const leg=net.route(origin,shuri)
 const p=profile(leg)
 assert.equal(Math.round(leg.length),3791)
 assert.equal(walkingTime(leg.length,80),48)
 assert.equal(walkingTime(leg.length,60),64)
 assert.equal(leg.elevation.length,leg.path.length)
 assert.equal(leg.flags.length,leg.path.length-1)
 assert.ok(p.summary.coverage>90&&!p.summary.known&&p.summary.structures)
 assert.ok(p.steep.end-p.steep.start>240)
 assert.equal(p.colorsForMap.length,p.pathForMap.length-1)
 for(const colour of ["up","flat","missing"])assert.ok(p.colorsForMap.includes(slopePalette[colour]))
 const stepsRoute=net.route(station(15),shuri)
 const detour=net.route(station(15),shuri,true)
 assert.ok(profile(stepsRoute).summary.flights>0)
 assert.equal(profile(detour).summary.flights,0)
 assert.ok(detour.length>stepsRoute.length)
 const many=[shuri,campus("那覇"),campus("那覇西"),campus("辺土名"),campus("八重山")]
 const allRoutes=net.routes(origin,many,false,cutOff)
 for(let i=0;i<3;i++)assert.ok(Math.abs(allRoutes[i].length-net.route(origin,many[i]).length)<.01)
 assert.deepEqual(allRoutes.slice(-2),[null,null])
})
test("ゆいレール全19駅の双方向342区間、駅順と運賃・所要時間・通学定期",()=>{
 assert.equal(rail.stops.length,19)
 assert.equal(rail.path.length,831)
 assert.equal(new Set(rail.slugs).size,19)
 assert.equal(rail.stops[0][0],"那覇空港駅")
 assert.equal(rail.stops.at(-1)[0],"てだこ浦西駅")
 assert.deepEqual(rail.fares[6][13],[290,12,6540,18640])
 for(const [i,[name,n,x,y]] of rail.stops.entries()){
   assert.ok(name.endsWith("駅"))
   assert.deepEqual(rail.path[n],[x,y])
   assert.deepEqual(marks.find(([label])=>label===name).slice(1,3),[x,y])
   assert.ok(!i||rail.stops[i-1][1]<n)
   assert.equal(rail.fares[i].length,19)
   for(const [j,fare] of rail.fares[i].entries()) {
      if(i===j){assert.equal(fare,null);continue}
      assert.equal(fare.length,4)
      assert.ok(fare.every(v=>Number.isInteger(v)&&v>0))
      assert.deepEqual(fare,rail.fares[j][i])
   }
 }
 const net=network(0),a=station(6),s=campus("首里")
 const result=railway(net,a,s)
 assert.equal(result.board,"県庁前駅");assert.equal(result.exit,"儀保駅")
 assert.deepEqual(result.fare,[290,12,6540,18640])
 assert.equal(result.stops.length,6)
 assert.equal(result.legs[0].length,0)
 assert.equal(walkingTime(result.legs[0].length,80)+result.fare[1]+walkingTime(result.legs[2].length,80),27)
 const reverse=railway(net,s,a)
 assert.equal(reverse.board,result.exit);assert.equal(reverse.exit,result.board)
 assert.deepEqual(reverse.stops,result.stops.toReversed())
 assert.deepEqual(reverse.legs[1].path,result.legs[1].path.toReversed())
 assert.equal(railway(net,station(5),campus("名護")),null)
})

import {selection,admissionDetails,admissionUrl} from "./admission.ts"
test("特色選抜は2027年度の164学科。学校の出願情報に直接つなぎ、前年資料と通信制を区別",()=>{
  const all=new Set(courses.map(c=>c.id))
  assert.deepEqual(new Set(Object.keys(selection)),all)
  assert.equal(new Set(Object.values(selection).map(s=>s.url)).size,64)
  for(const s of catalog)for(const c of s.courses){
    const guide=selection[c.id]
    const text=admissionDetails(c)
    const page=new URL(admissionUrl(s,c))
    assert.equal(page.protocol,"https:")
    if(c.other){assert.equal(text,"");continue}
    assert.ok(guide.points.length>0&&guide.points.every(x=>x.length>4))
    assert.match(guide.checked,/^2026-(10|11|12)-\d\d$/)
    assert.doesNotMatch(guide.points.join(" "),/令和8年度|未確認|前年度|推測|暫定/)
    assert.match(page.hostname,/(^|\.)(note\.jp|open\.ed\.jp|sites\.google\.com)$/)
    assert.equal(page.search,"")
    assert.ok(text.includes(guide.url)&&text.includes("2027年度"))
  }
  assert.match(selection["shuri-f"].url,/n41649ae4d827/)
  assert.match(selection["shuri-sen"].note,/第3号.*第4号.*第12号/)
  assert.match(selection["nago-f"].note,/過年度卒業者のみ/)
  assert.match(selection["chubuno-sk"].points.join(" "),/評定平均3\.6以上.+Bランク以上なら平均の要件は免除/)
  assert.match(selection["chubuno-fk"].points.join(" "),/評定平均3\.3以上.+Bランク以上なら平均の要件は免除/)
  for(const id of ["chubuno-sk","chubuno-fk"]){
    const text=selection[id].points.join(" ")
    assert.match(text,/評定1があれば対象外/)
    assert.match(text,/無届欠席.+欠席が30回以上の場合は審議対象/)
  }
  assert.match(selection["miyasou-sh"].points.join(" "),/3\.5以上.+集団面接/)
  assert.match(selection["miyasou-kc"].points.join(" "),/3\.0以上.+個人面接/)
  assert.match(selection["miyasou-sf"].points.join(" "),/欠席総数が20日以内/)
  assert.match(selection["misatoko-ke"].points[0],/3\.0/)
  assert.match(selection["misatoko-ch"].points[0],/3\.5/)
})
import {schoolViews} from "./scripts/photo-viewports.mjs"
import {parentTile,originX,originZ,cellKey} from "./aerial-tiles.ts"
import {Raycaster,Plane,Vector2,Vector3} from "three"

test("縦長・横長・回転・真上でも全71校の航空写真を画面の四隅まで覆う",()=>{
 const keys=new Set(ortho),missed=new Set(),holes=[]
 let views=0
 for(const s of catalog){
  for(const {cam,aspect,pitch,y,plan} of schoolViews(s)){
    const {size,wanted,zoom,clipped}=plan
    assert.ok(!clipped&&wanted.length>0&&wanted.length<=49)
    views++
    const cells=new Set(wanted.map(t=>t.k))
    for(const cell of wanted)if(!keys.has(cell.k)){
      const parent=parentTile(cell,zoom,keys)
      if(!parent||parent.scale>4||zoom>17)missed.add(cell.k)
    }
    const ground=new Plane(new Vector3(0,1,0),-y)
    const ray=new Raycaster(),pt=new Vector3()
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
      ray.setFromCamera(new Vector2(i/2,j/2),cam)
      assert.ok(ray.ray.intersectPlane(ground,pt))
      const key=cellKey(zoom,Math.floor((pt.x+originX)/size),Math.floor((pt.z+originZ)/size))
      if(!cells.has(key))holes.push([s.name,aspect,pitch,key])
    }
  }
 }
 assert.deepEqual(holes,[])
 assert.equal(views,1704)
 assert.deepEqual([...missed],[])
})

import {minuteOfDay,clockText,walkClock,travelClock,createClock,serviceKey} from "./arrival.ts"

test("出発時刻は到着目標から逆算。日付、未入力、端数と行き帰りを区別",()=>{
 const c=createClock()
 assert.equal(walkClock(c.there,360,80),null)
 assert.equal(minuteOfDay("24:00"),null)
 assert.equal(minuteOfDay("08:60"),null)
 assert.equal(minuteOfDay("00:00"),0)
 assert.equal(minuteOfDay("08:00:01"),null)
 assert.equal(clockText(-1441),"2日前 23:59")
 assert.equal(clockText(1441),"翌日 00:01")
 c.there.time="00:10"
 assert.equal(c.back.time,"")
 assert.equal(clockText(walkClock(c.there,240.1,80).start),"前日 23:56")
 assert.equal(walkClock(c.there,0,80).walk,0)
 for(let i=0;i<1440;i++)assert.equal(minuteOfDay(clockText(i)),i)
})
test("便の時刻は別の路線や逆方向に引き継がず、未入力のバス乗車時間を作らない",()=>{
 const goal={time:"08:30",early:10,boarding:5}
 const trip={kind:"bus",line:"A",board:"北",exit:"南",legs:[{length:800},{path:[{},{}]},{length:400}]}
 const solve=(d,a)=>travelClock(goal,trip,80,{depart:d,arrive:a})
 assert.notEqual(serviceKey(trip),serviceKey({...trip,line:"B"}))
 assert.notEqual(serviceKey(trip),serviceKey({...trip,board:"南",exit:"北"}))
 assert.equal(solve("07:05","").kind,"incomplete")
 assert.equal(solve("07:05","07:05").kind,"invalid")
 assert.equal(solve("07:05","07:04").kind,"invalid")
 assert.equal(solve("07:05","08:20").slack,5)
 assert.equal(solve("07:05","08:26").slack,-1)
 assert.equal(solve("07:05","08:15").slack,10)
 assert.equal(clockText(solve("07:05","08:15").start),"06:50")
 goal.time="00:30"
 const r=solve("23:45","00:15")
 assert.equal(clockText(r.start),"前日 23:30")
 assert.equal(r.slack,10)
 trip.fare=[300,30,5000,15000]
 trip.kind="rail"
 const auto=solve("","")
 assert.equal(auto.kind,"estimate")
 assert.equal(auto.start,r.start)
 assert.equal(solve("23:45","").estimated,true)
 assert.equal(solve("23:45","00:17").estimated,false)
})

import {evaluateGrades,blankGrades} from "./grades.ts"

test("通知表の未入力、評定合計135点、実技加点後165点と試算を区別",()=>{
 const g=blankGrades()
 let r=evaluateGrades(g)
 assert.deepEqual([r.total,r.raw,r.average,r.estimated,r.known],[null,null,null,false,0])
 assert.deepEqual([r.least,r.most],[33,165])
 g.assumed=3
 r=evaluateGrades(g)
 assert.deepEqual([r.total,r.raw,r.average,r.estimated],[99,81,3,true])
 assert.ok(!g.marks.some(Boolean))
 g.marks.fill(5)
 r=evaluateGrades(g)
 assert.deepEqual([r.total,r.raw,r.average,r.estimated],[165,135,5,false])
 assert.deepEqual(r.years,[55,55,55])
 g.marks[16]=4
 g.marks[3]=3
 r=evaluateGrades(g)
 assert.equal(r.total,161.5)
 assert.equal(r.raw,132)
 assert.deepEqual(r.years,[53,53.5,55])
 g.assumed=0
 g.marks[1]=0
 r=evaluateGrades(g)
 assert.deepEqual(r.years,[53,null,55])
 assert.equal(r.total,null)
 assert.deepEqual([r.least,r.most],[157.5,161.5])
 assert.throws(()=>evaluateGrades({...g,assumed:3.5}))
 assert.throws(()=>evaluateGrades({...g,marks:[2]}))
 g.marks[4]=6
 assert.throws(()=>evaluateGrades(g))
})

import {siteOf,entries,outline} from "./sites.ts"
test("校地は代表点を囲むOSM形状のみ、入口は確認した輪郭上の7点のみ",()=>{
 const ways=new Set(),nodes=new Set()
 let buildings=0
 for(const s of catalog){
   const a=siteOf(s)
   if(!a)continue
   assert.ok(!ways.has(a.way))
   ways.add(a.way)
   if(a.kind==="建物")buildings++
   const inside=a.ring.reduce((odd,[x,y],i)=>{
      const [u,v]=a.ring.at(i-1)
      return (y>s.lat)!==(v>s.lat)&&s.lon<x+(u-x)*(s.lat-y)/(v-y)? !odd:odd
   },false)
   assert.ok(inside,s.name)
   const points=outline(a)
   points.forEach(({lon,lat},i)=>{
     const before=points.at(i-1)
     assert.ok(Math.hypot((lon-before.lon)*100000,(lat-before.lat)*111320)<12.01,s.name)
   })
   for(const g of entries(a)){
     assert.deepEqual(a.ring[g.at],[g.lon,g.lat])
     assert.ok(!nodes.has(g.node))
     nodes.add(g.node)
   }
   if(["那覇","首里","南部工業"].includes(s.short))assert.equal(a.gates.length,0)
 }
 assert.equal(ways.size,63)
 assert.equal(buildings,9)
 assert.deepEqual([...nodes].sort(),[9112198210,9112562046,9281753848,9281753850,9281753851,9572878765,9572878767])
})

import accessData from "./school-access.json" with {type:"json"}
import {listedStops,accessFromStops} from "./school-access.ts"
test("71校の駅・バス停の全行を停留所から学校の方向で個別に再計算し、分数と道路までの距離を照合",()=>{
 const records=JSON.parse(gunzipSync(readFileSync("public/p11-22.bin")))
 assert.equal(records.length,2874)
 const candidates=listedStops(JSON.parse(gunzipSync(readFileSync("public/places.bin"))),records)
 let total=0,historical=0
 for(let area=0;area<4;area++){
    const net=network(area)
    for(const s of catalog.filter(s=>s.island===area)){
       const rows=accessData[s.short]
       assert.ok(rows.length>0&&rows.length<=6,s.name)
       assert.deepEqual(rows,accessFromStops(net,s,candidates),s.short)
       assert.equal(new Set(rows.map(p=>p.kind+p.name)).size,rows.length)
       let previous=0
       for(const p of rows){
          const to={lon:s.lon,lat:s.lat,campus:true}
          const r=net.route(p,to)
          assert.ok(r&&r.length>=previous&&r.length<=3000,s.name+" "+p.name)
          assert.deepEqual(r.gaps.map(Math.round),p.gaps)
          assert.ok(Math.abs(r.length-p.length)<.01)
          assert.equal(r.flags.some(f=>f&steps),p.stairs)
          for(const pace of [60,70,80,90,100])assert.equal(walkingTime(p.length,pace),walkingTime(r.length,pace))
          if(p.ref){
             assert.ok(records.some(([id,name,x,y])=>p.ref===id&&name===p.name&&p.lon===x&&p.lat===y))
             historical++
          }
          previous=r.length
          total++
       }
    }
 }
 assert.equal(total,326)
 assert.equal(historical,98)
})

import {comparePage} from "./school-view.ts"
import {supportsTransit} from "./compare-travel.ts"
import {areaOf as transportArea} from "./map-state.ts"
test("比較する直通バスの範囲は収録した乗り場に合わせ、乗車時間を推定しない",()=>{
 const lines=JSON.parse(gunzipSync(readFileSync("public/bus.bin")))
 const areas=new Set(lines.flatMap(l=>l.stops.map(([,i,lon,lat])=>transportArea({lon,lat}))))
 for(let n=0;n<4;n++)assert.equal(supportsTransit("bus",n),areas.has(n))
 const s=campus("首里"),index=s.index,from=station(6),g=network(0)
 const b=direct(lines,g,from,s)[0],r=railway(g,from,s)
 const f=blankFilter(),ids=[s.courses[0].id]
 const travel={area:0,pace:80,noSteps:false,origin:"非公開の家",goal:{time:"07:38",early:5},pending:new Set(),
   routes:{bus:new Map([[index,b]]),rail:new Map([[index,r]])},walks:new Map([[index,profile(g.route(from,s)).summary]])}
 const body=mode=>comparePage(ids,f,travel,mode)
 const result=body("travel")
 assert.match(result,/非公開の家/)
 assert.match(result,/沖銀本店前/)
 assert.match(result,/直通バスの前後（乗車・待ち時間別）/)
 assert.match(result,/約7分/)
 assert.match(result,/徒歩 2分 ＋ 5分/)
 assert.match(result,/約27分/)
 assert.match(result,/6,540円/)
 assert.match(result,/07:38/)
 assert.doesNotMatch(body("study"),/非公開の家|県庁前駅|07:38|沖銀本店前/)
 const sheet=body("paper")
 assert.match(sheet,/6,540円/)
 assert.match(sheet,/バス前後の徒歩/)
 assert.match(sheet,/約7分/)
 assert.doesNotMatch(sheet,/非公開の家|県庁前駅|儀保駅|首里城公園入口|首里牧志線|沖銀本店前|07:38|compareRoute/)
 travel.routes.bus.set(index,null)
 assert.match(body("travel"),/候補なし/)
 assert.doesNotMatch(body("paper"),/バス前後の徒歩/)
 travel.routes.bus.clear()
 assert.doesNotMatch(body("travel"),/候補なし/)
})

import {forWalkBands,reverseCoverage,walkBands} from "./reach.ts"
test("徒歩圏は学校に向かう向きで探索し、立体交差・途中の片道・階段を跨いで色を塗らない",()=>{
 // The road 2→3 crosses the school edge on the map, but has no shared node.
 const g={n:6,xy:Int32Array.of(0,0,100,0,50,-50,50,50,0,50,0,80),
          offsets:Uint32Array.of(0,1,1,2,2,3,4),edges:Uint32Array.of(1,3,0,4),attributes:Uint8Array.of(0,0,steps,0)}
 const target={a:0,b:1,t:.5,point:{lon:.00005,lat:0},gap:12,length:100,edge:0}
 const streets=(mask=0)=>reverseCoverage(g,[0,1,2,3,4,5],target,false,1,1,80,mask)
 assert.deepEqual([...streets().segments],[.00005,0,0,0,0,50,0,0,50,0,.00003,80])
 assert.deepEqual([...streets(steps).segments],[.00005,0,0,0,0,50])
 const both={...g,offsets:Uint32Array.of(0,1,2,3,3,4,5),edges:Uint32Array.of(1,0,3,0,4),attributes:Uint8Array.of(0,0,0,steps,0)}
 const r=reverseCoverage(both,[0,1,2,3,4,5],target,false,1,1,40,0)
 assert.equal(r.segments.length,12)
 assert.deepEqual([r.segments[3],r.segments[9]].sort((a,b)=>a-b),[.00001,.00009])
 assert.equal(r.gap,12)
})
test("徒歩圏の5分境界を同じ道路の途中で正確に区切り、歩く速さだけを変えられる",()=>{
 const path={limit:2000,segments:Float64Array.of(0,0,100,17,0,1800)}
 for(const pace of [60,70,80,90,100])for(const m of walkBands){
   const cuts=[]
   forWalkBands(path,pace,m,(band,x,y,x2,y2,c,d)=>cuts.push([band,x,x2,c,d]))
   assert.equal(cuts.length,m/5)
   assert.equal(cuts.at(-1)[4],Math.min(1800,m*pace))
   for(const [i,x,x2,cost,end] of cuts){
     assert.ok(Math.abs((x2-x)*100-(end-cost))<1e-6)
     assert.equal(i?cuts[i-1][4]:100,cost)
     assert.ok(end<=(i+1)*5*pace)
   }
 }
})
test("全71校の徒歩圏で通常・階段回避の710点を、独立した順方向の個別経路と照合",()=>{
 let tested=0
 for(let k=0;k<4;k++){
   const g=network(k)
   for(const school of catalog.filter(s=>s.island===k))for(const flag of [false,true]){
     const s={...school,campus:true},r=g.walkingArea(s,flag)
     assert.ok(r?.segments.length,school.short)
     assert.equal(r.changed,["球陽","美来工科"].includes(school.short))
     assert.ok(r.gap>=0&&r.gap<200)
     const a=r.segments
     assert.equal(a.length%6,0)
     for(let i=0;i<a.length;i+=6)assert.ok(a[i+2]>=0&&a[i+2]<a[i+5]&&a[i+5]<=2000.00001)
     for(let i=0;i<5;i++){
       const j=Math.floor((i+.5)*(a.length/6)/5)*6
       const from={lon:(a[j]+a[j+3])/2,lat:(a[j+1]+a[j+4])/2}
       const leg=g.route(from,s,flag)
       const expected=(a[j+2]+a[j+5])/2
       assert.ok(leg&&Math.abs(leg.length-expected)<.25,school.short+" "+String(flag)+" "+expected)
       if(flag)assert.ok(!leg.flags.some(v=>v&steps))
       tested++
     }
   }
 }
 assert.equal(tested,710)
})

import {readRoadIndex} from "./walk-info.ts"
import {inspectRoad,roadSlice} from "./road-review.ts"
test("全4地域の歩道・照明・通り名を326経路に照合し、未登録区間を欠落させない",async()=>{
 let count=0,named=0,checks=0,withoutLighting=0
 for(let area=0;area<4;area++){
   const g=network(area),meta=loadWalk("walk-info-"+area),lookup=await readRoadIndex(meta,g)
   assert.throws(()=>lookup([-1]))
   assert.throws(()=>lookup([g.edges.length]))
   assert.throws(()=>lookup([NaN]))
   for(const school of catalog.filter(s=>s.island===area)){
     const to=campus(school.short)
     for(const stop of accessData[school.short]){
       const leg=g.route(stop,to)
       assert.equal(leg.refs.length,leg.path.length-1)
       const notes=lookup(leg.refs)
       for(const [j,{flags}] of notes.entries()){
         assert.equal(Boolean(leg.flags[j]&steps),(flags&7)===2,school.name+" "+stop.name)
       }
       const review=inspectRoad(leg,notes)
       assert.ok(Math.abs(review.lit+review.unlit+review.unlitUnknown-leg.length)<.001)
       assert.ok(Math.abs(review.totals.reduce((a,b)=>a+b,0)-leg.length)<.001)
       let offset=0
       for(const row of review.groups.paths){
         assert.equal(row.start,offset)
         offset=row.end
       }
       assert.ok(Math.abs(leg.length-offset)<.001)
       for(const [tab,rows] of Object.entries(review.groups)){
         let last=-1
         rows.forEach((s,at)=>{
           const part=roadSlice({review,tab,at})
           assert.equal(part.path[0],leg.path[s.first])
           assert.equal(part.path.at(-1),leg.path[s.last])
           assert.ok(s.start>=last&&s.start<s.end&&s.end<leg.length+.001)
           last=s.start
         })
       }
       count++
       if(review.groups.names.length)named++
       if(review.groups.checks.length)checks++
       if(review.unlit>0)withoutLighting++
     }
   }
   const stale=meta.slice(0)
   new Uint8Array(stale)[stale.byteLength-1]^=1
   await assert.rejects(readRoadIndex(stale,g),/順序/)
   await assert.rejects(readRoadIndex(stale.slice(0,12),g),/件数/)
 }
 assert.deepEqual({count,named,checks,withoutLighting},{count:326,named:163,checks:29,withoutLighting:3})
})
test("通り名の中断・帰り道・歩道の有無と照明の有無を独立して扱う",async()=>{
 const net=network(0),lookup=await readRoadIndex(loadWalk("walk-info-0"),net)
 const s=campus("首里")
 for(const reverse of [false,true]){
    const leg=reverse?net.route(s,station(6)):net.route(station(6),s)
    const notes=lookup(leg.refs)
    const r=inspectRoad(leg,notes)
    const names=r.groups.names.map(p=>p.label)
    assert.deepEqual(reverse?names.reverse():names,["国際通り","蔡温橋","国際通り","崇元寺通り","大道通り","県道50号線"])
    assert.throws(()=>inspectRoad(leg,notes.slice(1)),/区間数/)
 }
 const leg={length:40,gaps:[0,0],path:[0,1,2,3,4].map(x=>({lon:127+x*.0001,lat:26.2}))}
 const r=inspectRoad(leg,[0,5|16,4|32|8,6].map(flags=>({flags,name:""})))
 assert.equal(r.groups.names.length,0)
 assert.equal(r.groups.paths.length,4)
 assert.equal(r.groups.checks.length,3)
 assert.equal(Math.round(r.unlitUnknown),20)
 assert.equal(Math.round(r.totals[0]),10)
 assert.equal(Math.round(r.totals[4]),10)
 assert.equal(Math.round(r.totals[5]),10)
})

import detailKeys from "./detail-index.json" with {type:"json"}
import {decodeStreets,buildings as buildingTypes,nearbyStreets,streetRecords} from "./street-source.ts"
import {streetBuildings} from "./street-symbols.ts"
import {streetWindow,containsView} from "./street-detail.ts"
import {PerspectiveCamera} from "three"

test("詳細地図全区画の読み出しと建物情報の区別、破損時の検出",()=>{
 const unique=new Set()
 let gsi=0,measured=0,levels=0,lots=0
 assert.equal(detailKeys.length,756)
 const first=loadWalk("streets/"+detailKeys[0])
 assert.throws(()=>decodeStreets("0-0",first))
 assert.throws(()=>decodeStreets(detailKeys[0],first.slice(0,-1)))
 for(const key of detailKeys){
   const rows=decodeStreets(key,loadWalk("streets/"+key))
   assert.ok(rows.length>0)
   for(const row of rows){
     const id=row.points.length===2?-row.id:row.id
     if(unique.has(id))continue
     unique.add(id)
     assert.ok(row.x0<=row.x1&&row.y0<=row.y1)
     if(!buildingTypes.includes(row.kind))continue
     assert.ok(row.points.length>=6)
     if(row.kind==="gsi"){
       assert.ok(row.id>=2**46&&row.measure===0)
       gsi++
       continue
     }
     lots++
     if(row.measure>0)measured++
     if(row.measure<0)levels++
   }
 }
 assert.deepEqual([unique.size,lots,gsi,measured,levels],[432959,242408,20985,718,10830])
})

test("全71校の詳細地図に建物を描け、隣の区画にまたがる同じ建物は一度だけ",()=>{
 for(const s of catalog){
   const x=((s.lon+180)/360*2048-1752)*256
   const z=((1-Math.asinh(Math.tan(s.lat*Math.PI/180))/Math.PI)*1024-868)*256
   const box={left:x-8,right:x+8,top:z-8,bottom:z+8,density:96}
   const keys=nearbyStreets(box)
   assert.ok(keys.length>0&&keys.length<=4,s.name)
   const cells=keys.map(k=>decodeStreets(k,loadWalk("streets/"+k)))
   const data=streetRecords(box,cells)
   const lots=streetBuildings(box,data)
   assert.ok(lots.gsi>0&&lots.rows.length>=lots.gsi,s.name)
   assert.ok(lots.rows.every(a=>a[0]>0&&a.every(Number.isFinite)))
   assert.equal(streetBuildings(box,streetRecords(box,[...cells,...cells])).rows.length,lots.rows.length,s.name)
 }
})

test("斜め・真上の地図を1枚の描画用画像に収め、地平線を含むときは通常地図へ戻す",()=>{
 for(const [width,height] of [[320,451],[786,1404],[1366,900],[3840,2160]]){
   const cam=new PerspectiveCamera(41,width/height,.005,10000)
   for(const tilt of [0,.62,.9]){
      cam.position.set(0,16*Math.cos(tilt),16*Math.sin(tilt))
      cam.lookAt(0,0,0)
      cam.updateMatrixWorld()
      const v=streetWindow(cam,.013,0,{width,height})
      assert.ok(v)
      assert.ok(v.left<0&&v.right>0&&v.top<0&&v.bottom>0)
      assert.ok((v.bottom-v.top)*(v.right-v.left)*v.density**2<2600001)
      assert.ok(containsView(v,v))
      assert.ok(!containsView(v,{...v,left:v.left-90}))
   }
   cam.position.set(0,3,16)
   cam.lookAt(0,3,0)
   cam.updateMatrixWorld()
   assert.equal(streetWindow(cam,.015,0,{width,height}),undefined)
 }
})


import "./drive/verify.mjs"
import {includeCampuses} from "./drive/places.ts"
test("ドライブの検索で全71校・読み仮名を学校台帳の座標に合わせ、近くのバス停も残す",()=>{
 for(const s of catalog){
   const stop={name:s.name+"前",kind:"バス停",lon:s.lon+.001,lat:s.lat}
   const dupe={name:"沖縄県立"+s.name,kind:"施設",lon:s.lon,lat:s.lat+.001}
   for(const query of [s.name,s.contact.kana,s.short]){
     const result=includeCampuses(query,[dupe,stop])
     const campus=result[0]
     assert.equal(campus.school,s.index,query)
     assert.equal(campus.lon,s.lon)
     assert.equal(campus.lat,s.lat)
     assert.ok(result.includes(stop)&&!result.includes(dupe))
   }
 }
})
import {samples as driveSamples} from "./drive/samples.ts"
import {validateRide} from "./drive/state.ts"
import streetPilot from "./drive/kokusai-route.json" with {type:"json"}

test("車用の道路網を歩行網と区別し、4地域の各校と代表地点を往復できる",()=>{
 const cars=[0,1,2,3].map(i=>{
   const data=loadWalk("car-"+i)
   assert.throws(()=>new Network(data))
   assert.throws(()=>new Network(data.slice(0,-1),"car"))
   return new Network(data,"car")
 })
 assert.throws(()=>new Network(loadWalk("walk-1"),"car"))
 assert.equal(cars.reduce((sum,c)=>sum+c.n,0),514788)
 assert.equal(cars.reduce((sum,c)=>sum+c.edges.length,0),1078758)
 const drive=(from,to)=>{
    const area=areaOf(from)
    assert.equal(areaOf(to),area)
    const net=cars[area]
    const r=net.route(from,to)
    assert.ok(r&&r.length>1&&r.path.length>=2,to.name)
    assert.ok(r.gaps.every(g=>g>=0&&g<=200))
    for(const p of r.path)assert.ok(Number.isFinite(p.lon+p.lat))
    for(const ref of r.refs)assert.ok(ref>=0&&ref<net.edges.length)
    return r
 }
 for(const pair of driveSamples){drive(...pair);drive(pair[1],pair[0])}
 const [a,b]=driveSamples[0]
 assert.notEqual(Math.round(drive(a,b).length),Math.round(drive(b,a).length))
 for(const s of catalog){
   const start=driveSamples[[0,7,3,4][areaOf(s)]][0]
   const end={name:s.name,lon:s.lon,lat:s.lat,campus:true}
   drive(start,end)
   drive(end,start)
 }
})

import {busJourney} from "./bus-journey.ts"
test("直通バスの乗降と途中停留所は経路順のデータで表示し、３Ｄには渡さない",()=>{
 const lines=JSON.parse(Buffer.from(loadWalk("bus")).toString())
 const [from,to]=driveSamples[6]
 const trips=direct(lines,network(0),from,to)
 assert.ok(trips.length>1)
 assert.equal(trips[0].stops[0],"糸満市場入口")
 for(const bus of trips){
   assert.deepEqual(bus.stopProgress.map(stop=>stop.name),bus.stops)
   for(const [i,stop] of bus.stopProgress.entries()){
     assert.ok(stop.distance>0&&stop.distance<bus.legs[1].length)
     if(i>0)assert.ok(stop.distance>=bus.stopProgress[i-1].distance)
   }
   const data={mode:"bus",to,area:0,bus,route:bus.legs[0],name:"糸満"}
   assert.equal(validateRide(data),false)
   const card=busJourney(bus,80)
   assert.match(card,/乗車/)
   assert.match(card,/降車/)
   assert.equal((card.match(/<li>/g)||[]).length,bus.stops.length)
   assert.ok(card.includes(bus.board)&&card.includes(bus.exit))
   assert.doesNotMatch(card,/３Ｄ体験|iframe|車窓|data-ride=/)
   const sanitized=busJourney({...bus,board:"A & B",exit:"<b>終</b>",line:"<img src=x>",stops:["<script>"],stopProgress:undefined},80)
   assert.doesNotMatch(sanitized,/<img|<script>|<b>終/)
   assert.match(sanitized,/A &amp; B/)
   assert.match(sanitized,/&lt;b&gt;終/)
   assert.equal(validateRide({...data,mode:"walk",route:bus.legs[1]}),false)
   assert.equal(validateRide({...data,bus:{...bus,kind:"rail"}}),false)
   assert.equal(validateRide({...data,bus:null}),false)
 }
})
test("３Ｄ体験は車・徒歩のみを受け入れ、無効な地点・空経路・不正な離隔を除く",()=>{
 const data={mode:"car",pilot:true,to:streetPilot.at(-1),area:0,name:"国際通り",route:{path:streetPilot,length:500,gaps:[0,0]}}
 assert.ok(validateRide(data))
 assert.ok(validateRide({...data,mode:"walk",pilot:false}))
 const parked={...data,pilot:false,parkingAhead:true,walkPace:60}
 for(const carKph of [20,30,40,50])assert.ok(validateRide({...parked,carKph}))
 for(const carKph of [-1,0,Infinity,"40",51])assert.equal(validateRide({...parked,carKph}),false)
 for(const walkPace of [NaN,"80",0,201])assert.equal(validateRide({...parked,walkPace}),false)
 for(const setting of [{mode:"walk"},{parkingAhead:1},{pilot:true}])assert.equal(validateRide({...parked,...setting}),false)
 assert.equal(validateRide({...data,area:-1}),false)
 assert.equal(validateRide({...data,mode:"bus"}),false)
 for(const gaps of [undefined, [-2,0], [0,Infinity], [0]])assert.equal(validateRide({...data,route:{...data.route,gaps}}),false)
 for(const path of [[],[{lat:26,lon:NaN}], [null]])assert.equal(validateRide({...data,route:{path,length:200}}),false)
})

import "./tests/places.test.mjs"
import "./tests/address-labels.test.mjs"

import "./tests/elevations.test.mjs"

import "./tests/motion.test.mjs"

import "./tests/performance.test.mjs";
import "./tests/ground-source.test.mjs";
import "./tests/vegetation.test.mjs";
import "./tests/admission-calendar.test.mjs";
import "./tests/meeting.test.mjs";
import "./tests/distant-terrain.test.mjs";
import "./tests/settlements.test.mjs";
import "./tests/firm-buildings-data.test.mjs";
import "./tests/roof-finish.test.mjs";
import "./tests/land-contact.test.mjs";
import "./tests/coast.test.mjs";
import "./tests/regional-colour.test.mjs";
import "./tests/island-surface.test.mjs";
import "./tests/courtyard.test.mjs";
import "./tests/entrance-court.test.mjs";
import "./tests/street-guide.test.mjs";
import "./tests/street-gsi.test.mjs";
import "./tests/street-resource-audit.test.mjs";
import "./tests/route-playback.test.mjs";
import "./tests/start-clock.test.mjs";
import "./tests/route-steps.test.mjs";
import "./tests/footing.test.mjs";
import "./tests/enclosure.test.mjs";
import "./tests/overcast.test.mjs";
import "./tests/walk-flow.test.mjs";
import "./tests/traffic-window.test.mjs";
import "./tests/stop-placements.test.mjs";
import "./tests/coordinates.test.mjs";

import "./tests/fronds.test.mjs";
import "./tests/grove.test.mjs";
import "./tests/nearby.test.mjs";
import "./tests/walking-space.test.mjs";
import "./tests/tree-ground.test.mjs";
import "./tests/emitters.test.mjs";
import "./tests/cabin.test.mjs";
import "./tests/utility-network.test.mjs";
import "./tests/wall-span.test.mjs";
import "./tests/place-book.test.mjs";
import "./tests/sky-exposure.test.mjs";
import "./tests/block-survey.test.mjs";
import "./tests/canopy.test.mjs";
import "./tests/park-peaks.test.mjs";
import "./tests/outdoor-sound.test.mjs";
import "./tests/scene-sound.test.mjs";
import "./tests/tree-lines.test.mjs";
import "./tests/shrub-sites.test.mjs";
import "./tests/street-shadow.test.mjs";
import "./tests/amenities.test.mjs";
import "./tests/around-search.test.mjs";
import "./tests/furniture.test.mjs";
import "./tests/route-access.test.mjs";
import "./tests/gallery.test.mjs";
import "./tests/entry-light.test.mjs";
import "./tests/parking-layout.test.mjs";
import "./tests/structure-use.test.mjs";
import "./tests/sightline.test.mjs";
import "./tests/park-fleet.test.mjs";
import "./tests/parking-visit.test.mjs";
import "./tests/reflection-grid.test.mjs";
import "./tests/acoustics.test.mjs";
import "./tests/window-motion.test.mjs";
import "./tests/wardrobe.test.mjs";
import "./tests/porch-light.test.mjs";

import "./tests/store-survey.test.mjs";
import "./tests/walk-pose.test.mjs";
import "./tests/passenger-access.test.mjs";
import "./tests/passenger-switch.test.mjs";
import "./tests/destination-names.test.mjs";
import "./tests/numbered-addresses.test.mjs";
import "./tests/atlas-bindings.test.mjs";
import "./tests/solar-time.test.mjs";
import "./tests/wheels.test.mjs";
import "./tests/private-admission.test.mjs";
import "./tests/travel-sound.test.mjs";
import "./tests/bus-days.test.mjs";
import "./tests/school-buses.test.mjs";
import "./tests/facility-arrival.test.mjs";
import "./tests/cabin-shell.test.mjs";
import "./tests/journey-camera.test.mjs";
import "./tests/camera-look.test.mjs";
import "./tests/camera-playback.test.mjs";
import "./tests/vehicle-pose.test.mjs";
import "./tests/fixture-materials.test.mjs";
import "./tests/district-start.test.mjs";
import "./tests/actor-surface.test.mjs";
import "./tests/sky-horizon.test.mjs";
import "./tests/sky-meter.test.mjs";

import "./tests/ambience-lifecycle.test.mjs";
import "./tests/actor-posture.test.mjs";
import "./tests/spoken-addresses.test.mjs";
import "./tests/venue-inputs.test.mjs";
import "./tests/airport-car.test.mjs";
import "./tests/open-roofs.test.mjs";
import "./tests/retail-branches.test.mjs";
import "./tests/named-parking.test.mjs";
import "./tests/terrain-rehearsal.test.mjs";
import "./tests/plinth.test.mjs";
import "./tests/root-contact.test.mjs";
import "./tests/lamp-bearing.test.mjs";
import "./tests/garden-source.test.mjs";
import "./tests/garden-placement.test.mjs";
import "./tests/podium.test.mjs";
import "./tests/office-caption.test.mjs";
import "./tests/place-hints.test.mjs";
import "./tests/selected-place.test.mjs";
import "./tests/walk-course.test.mjs";
import "./tests/venue-search.test.mjs";
import "./tests/parking-proximity.test.mjs";
import "./tests/stair-return.test.mjs";
import "./tests/opaque-shop.test.mjs";
import "./tests/stair-screen.test.mjs";
import "./tests/lodging-centre.test.mjs";
import "./tests/facade-rain.test.mjs";
import "./tests/facade-soffit.test.mjs";
import "./tests/camera-track.test.mjs";
import "./tests/drive-comparison.test.mjs";
import "./tests/head-finish.test.mjs";
import "./tests/campus-address.test.mjs";
import "./tests/walk-focus.test.mjs";
import "./tests/hotel-address.test.mjs";
import "./tests/venue-area.test.mjs";
import "./tests/building-address.test.mjs";
import "./tests/paired-nearby.test.mjs";
import "./tests/roam-eye.test.mjs";
import "./tests/office-return.test.mjs";
import "./tests/exterior-paint.test.mjs";
import "./tests/trip-pins.test.mjs";
import "./tests/parking-return.test.mjs";
import "./tests/stopover.test.mjs";
import "./tests/adjacent-comparison.test.mjs";
import "./tests/stopover-map.test.mjs";
import "./tests/parking-station.test.mjs";
import "./tests/sunset-air.test.mjs";
import "./tests/day-direction.test.mjs";
import "./tests/driver-heading.test.mjs";
import "./tests/driver-track.test.mjs";
import "./tests/cockpit-exposure.test.mjs";
