import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { districtName } from "../district-name.ts";
import { guide, streets, towns } from "../drive/street-guide.ts";

const read = (name) =>
  JSON.parse(gunzipSync(readFileSync("public/guide-" + name + ".bin")));
const data = read("structures");
const labels = (rows) => new Set(rows.map(([name]) => name));
test("橋・トンネル名と別称を分離し、離島と本島の実データの座標を確認", () => {
  assert.equal(labels(data.bridge).size, 289);
  assert.equal(labels(data.tunnel).size, 39);
  assert.equal(labels(data.alias).size, 12);
  for (const rows of Object.values(data)) {
    const query = streets(rows);
    for (const [label, path] of rows) {
      assert.ok(label && path.length >= 4 && path.length % 2 === 0);
      for (let i = 0; i < path.length; i += 2) {
        assert.ok(
          path[i] > 122e6 &&
            path[i] < 132e6 &&
            path[i + 1] > 24e6 &&
            path[i + 1] < 28e6,
        );
      }
      const dx = (path[2] - path[0]) * 0.1,
        dy = (path[3] - path[1]) * 0.111,
        d = Math.hypot(dx, dy);
      if (!d) continue;
      const p = {
        lon: (path[2] + path[0]) / 2e6,
        lat: (path[1] + path[3]) / 2e6,
      };
      const answer = query(p, dx / d, dy / d, false);
      assert.ok(answer, "must match its own direction: " + label);
      assert.equal(query(p, -dx / d, -dy / d, false), answer);
    }
  }
  assert.ok(labels(data.bridge).has("古宇利大橋"));
  assert.ok(labels(data.bridge).has("伊良部大橋"));
  assert.ok(labels(data.tunnel).has("屋嘉トンネル"));
  assert.ok(!labels(data.bridge).has("糸満道路"));
  assert.ok(labels(data.alias).has("糸満道路"));
});
test("糸満市の橋上で運転席と道路中心がずれても経路の道路名とこの先の陸地を表示する", () => {
  const here = { lon: 127.66447186, lat: 26.13229776 };
  const gaze = { lon: here.lon - 0.000028, lat: here.lat };
  const delta = { lon: -0.001012 / 397, lat: 0.003459 / 397 };
  const heading = Math.atan2(delta.lon * 100000, delta.lat * 111000);
  const system = guide();
  const roads = read("roads");
  assert.equal(
    streets(roads)(gaze, Math.sin(heading), Math.cos(heading), false),
    "",
  );
  system.roads(roads);
  system.areas(read("towns"));
  const go = (distance) =>
    system.sample(
      gaze,
      () => heading,
      "car",
      "",
      (m) => {
        assert.ok(m >= 0 && m <= distance);
        return { lon: here.lon + delta.lon * m, lat: here.lat + delta.lat * m };
      },
      distance,
      "bridge",
    );
  assert.equal(go(25).address, "国道331号");
  system.structures(data);
  const result = go(800);
  assert.equal(result.address, "国道331号（糸満道路）");
  assert.match(result.note, /^約\d+ m先は糸満市 /);
  system.reset();
  assert.equal(go(4).note, "");
});
test("交差する橋とトンネルを区別し、隣の車道・歩行中・自由散策に橋の名前を誤って付けない", () => {
  const test = guide();
  test.roads([
    ["県道", [-500, 0, 500, 0]],
    ["側道", [-500, 25, 500, 25]],
  ]);
  test.structures({
    bridge: [["橋A", [-500, 0, 500, 0]]],
    tunnel: [["トンネルB", [-500, 0, 500, 0]]],
    alias: [],
  });
  let p = { lon: 0, lat: 0 };
  const run = (level, mode = "car", angle = Math.PI / 2) =>
    test.sample(
      p,
      () => angle,
      mode,
      "",
      () => p,
      25,
      level,
    );
  assert.equal(run("bridge").address, "橋A");
  assert.equal(run("tunnel").address, "トンネルB");
  assert.equal(run(undefined).address, "県道");
  p = { lon: 0, lat: 0.000025 };
  assert.equal(run("bridge").address, "側道");
  assert.equal(run("bridge", "walk").address, "側道");
  assert.equal(run(undefined, "roam").address, "");
  assert.equal(run("bridge", "car", 0).address, "橋の上");
  test.reset();
  assert.equal(run("tunnel", "car", 0).address, "トンネル内");
});

test("大宜味村津波の境界では住所と方位の町名を同期し、移動先の下見で書き換えない", () => {
  const here = { lon: 128.08484274, lat: 26.63602368 };
  const town = guide();
  const at = (mode, fallback = "名護市") =>
    town.sample(
      here,
      () => 0,
      mode,
      fallback,
      () => here,
      86,
    );
  assert.equal(at("walk", "").address, "");
  assert.equal(at("walk").address, "名護市");
  assert.equal(town.municipality, "名護市");
  town.areas(read("towns"));
  assert.equal(at("walk").address, "大宜味村 字津波");
  assert.equal(town.municipality, "大宜味村");
  const there = { lat: 26.213, lon: 127.68 };
  assert.ok(
    town.preview(there, 0, "walk", "那覇市", there).startsWith("那覇市"),
  );
  assert.equal(town.municipality, "大宜味村");
  for (const mode of ["roam", "car", "done"]) {
    assert.ok(at(mode).address.startsWith("大宜味村"));
    assert.equal(town.municipality, "大宜味村");
  }
  town.reset();
  assert.equal(town.municipality, undefined);
});

test("行政界の外は近い港の目印だけを案内し、実際に向かう町名・方位の市町村を変えない", () => {
  const records = read("shores");
  const ids = JSON.parse(readFileSync("scripts/guide-shores-osm.json"));
  assert.equal(ids.length, records.length);
  assert.equal(new Set(ids).size, records.length);
  assert.equal(records.length, 268);
  assert.ok(readFileSync("public/guide-shores.bin").length < 9000);
  for (const [i, [name, lon, lat, kind, aliases]] of records.entries()) {
    assert.match(ids[i], /^[nw]\d+$/);
    assert.ok(lon > 122 && lon < 132 && lat > 23 && lat < 28);
    assert.ok(name && name.length <= 24 && typeof aliases === "string");
    assert.ok(["港", "桟橋", "岬", "ビーチ", "灯台"].includes(kind));
  }
  const port = records[ids.indexOf("n4558275547")];
  assert.equal(port[0], "慶留間港");
  assert.ok(port[4].includes("Geruma Port"));
  assert.equal(port[5], "座間味村");
  const pier = { lon: 127.29096434, lat: 26.17614715 };
  const island = { lon: 127.29127794, lat: 26.17642557 };
  const system = guide();
  system.areas(read("towns"));
  const at = (point, mode, remaining = 123, crossing) =>
    system.sample(
      point,
      () => 0,
      mode,
      "",
      (m) => (m >= 100 ? island : point),
      remaining,
      crossing,
    );
  assert.equal(at(pier, "walk").address, "");
  system.shores(records);
  const arrival = at(pier, "walk");
  assert.equal(arrival.address, "慶留間港付近");
  assert.equal(arrival.note, "約100 m先は座間味村 字慶留間");
  assert.equal(system.municipality, "");
  assert.equal(at(pier, "car", 10).note, "");
  assert.equal(at(pier, "walk", 3, "bridge").address, "橋の上");
  assert.equal(at(pier, "car", 3, "tunnel").address, "トンネル内");
  assert.equal(at(island, "walk").address, "座間味村 字慶留間");
  assert.equal(system.preview(pier, 0, "walk", "", pier), "慶留間港付近");
  assert.equal(system.municipality, "座間味村");
  assert.equal(at(pier, "roam").address, "慶留間港付近");
  assert.equal(at(pier, "done").note, "目的地の周辺です");
});
test("近い目印を距離で絞り、道路名や海を隔てた町名とは区別する", () => {
  const g = guide();
  const p = { lon: 127.8, lat: 26.1 };
  const show = (lon = 127.8) =>
    g.preview({ ...p, lon }, Math.PI / 2, "walk", "", { ...p, lon });
  g.shores([
    ["山川", p.lon, p.lat, "港", ""],
    ["岸の灯台", 127.8012, p.lat, "灯台", ""],
  ]);
  assert.equal(show(), "山川（港）付近");
  assert.equal(show(127.80115), "岸の灯台付近");
  assert.equal(show(127.8023), "");
  assert.equal(show(127.7984), "");
  g.roads([["海岸通り", [127799000, 26100000, 127801000, 26100000]]]);
  assert.equal(show(), "海岸通り");
});

test("町名を原データのまま照合し、小地域の継ぎ目は画面だけで区切る", () => {
  const census = read("towns");
  const address = JSON.parse(
    gunzipSync(readFileSync("public/addresses/index.bin")),
  ).towns;
  const registered = new Set(address.map(([city, name]) => city + " " + name));
  const changed = new Set();
  for (const [city, name] of census) {
    const caption = districtName({ city, name });
    if (caption === name) continue;
    const main = caption.split("（")[0];
    assert.ok(registered.has(city + " " + main), city + " " + main);
    const sub = caption.includes("（")
      ? caption.slice(main.length + 1, -1)
      : main.split("字").at(-1);
    assert.equal(name, main + sub);
    changed.add(city + " " + name);
  }
  assert.equal(changed.size, 63);
  const p = { lat: 26.1930259, lon: 127.7513905 };
  assert.deepEqual(towns(census)(p), {
    city: "南城市",
    name: "大里字嶺井嶺井",
  });
  const g = guide();
  g.areas(census);
  assert.equal(g.preview(p, 0, "walk", "", p), "南城市 大里字嶺井");
  assert.equal(
    g.sample(
      p,
      () => 0,
      "walk",
      "",
      () => p,
      0,
    ).address,
    "南城市 大里字嶺井",
  );
  for (const [city, name, expected] of [
    ["南城市", "大里字嶺井嶺井団地", "大里字嶺井（嶺井団地）"],
    ["南城市", "大里字大里", "大里字大里"],
    ["宮古島市", "伊良部字伊良部", "伊良部字伊良部"],
    ["糸満市", "字糸満新島区", "字糸満（新島区）"],
    ["金武町", "字金武金武区", "字金武（金武区）"],
    ["他市", "字金武金武区", "字金武金武区"],
  ])
    assert.equal(districtName({ city, name }), expected);
});
