import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  aroundQuery,
  findAround,
  findParkingAround,
  parkingAroundQuery,
} from "../around-search.ts";
import { findPlaces, lodgingCentre, prepareSearch, uniquePlace } from "../explore.ts";
import { loadDistricts } from "../locality.ts";
import { loadParks } from "../parking-search.ts";

test("宿泊1件と至近の同名交通施設だけが重なる場合は宿泊施設を周辺の基準にする", async t => {
  const old = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  t.mock.method(globalThis, "fetch", async file => {
    assert.match(file, /^\.\/[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + file));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const parks = await loadParks();
  const from = uniquePlace("那覇空港");
  for (const [name, kind] of [
    ["アートホテル石垣島", "バス停"],
    ["沖縄ホテル", "レンタサイクル"],
    ["ラグナガーデンホテル", "バス停"],
    ["イーフビーチホテル", "駐車場"],
    ["宮古島東急ホテル＆リゾーツ", "バス停"],
  ]) {
    const matches = findPlaces(name, from).filter(p => p.name === name);
    const hotel = matches.find(p => p.kind === "宿泊");
    assert.ok(hotel && matches.some(p => p.kind === kind), name);
    const stop = matches.find(p => p.kind === kind);
    const nearStop = findPlaces(name, stop);
    assert.equal(nearStop[0], hotel, name);
    assert.ok(nearStop.includes(stop));
    assert.equal(findPlaces(name + " " + kind, stop)[0].kind, kind);
    assert.equal(findPlaces(name, stop, 1)[0], hotel);
    assert.equal(lodgingCentre(matches), hotel, name);
    assert.equal(uniquePlace(name), hotel, name);
    const q = aroundQuery(name + "近くのコンビニ");
    const shop = findAround(q, from, { points: [] }, undefined, false);
    assert.equal(shop.at, hotel, name);
    const query = parkingAroundQuery(name + "の周辺 駐車場");
    const result = findParkingAround(query, from, { points: [] }, parks, false);
    assert.equal(result.at, hotel, name);
    assert.match(result.note, /半径2 km/);
    assert.equal(findParkingAround(query, from, { points: [] }, parks, true).at, undefined);
    assert.ok(findPlaces(name + " " + kind, from).some(p => p.kind === kind && p.name === name), name);
  }
  assert.equal(uniquePlace("石垣市アパホテル").kind, "宿泊");
  for (const name of ["アパホテル", "那覇市アパホテル", "白浜", "はいむるぶし", "東横イン"])
    assert.equal(uniquePlace(name), undefined, name);

  const p = uniquePlace("沖縄ホテル");
  const stop = { ...p, kind: "バス停" };
  assert.equal(lodgingCentre([stop, p]), p);
  for (const other of [
    { ...p },
    { ...stop, name: "沖縄ホテル前" },
    { ...stop, kind: "商店" },
    { ...stop, lat: p.lat + 0.003 },
  ]) assert.equal(lodgingCentre([stop, p, other]), undefined);
});
