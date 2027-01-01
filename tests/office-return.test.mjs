import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { combine, appearance } from "../drive/frontage.ts";
import { attachFinishes, fingerprint } from "../drive/roof-finish.ts";
import { officeReturn, returnBay, returnOpening, returnMask } from "../drive/office-return.ts";
import { elevation } from "../drive/elevations.ts";
import { galleryType, unitSite } from "../drive/gallery-plan.ts";
import { frontageGrid, wallGrid } from "../drive/reflection-grid.ts";
import { windowBays } from "../drive/facade-shader.ts";
import { lowWindows } from "../drive/window-wash.ts";

const metre = 69 / 128;
function building(depth = 24, use = 0, front = 0, school = false) {
  const b = [13.4, 0,0, 32,0, 32,depth, 0,depth];
  const code = (front + 1) * 8 + use;
  if (school) combine([], [0, [b], [code], [], 1]);
  else combine([b], [1, [], [code], []]);
  return b;
}
const code = (w) => (w.id >> 12) & 63;
const seed = 6 << 16;

test("正面と平行な奥の外壁を一つだけ。浅い切り欠き、届出の色、学校・店舗・用途既知は維持", () => {
  assert.equal(appearance(building(), seed).rear, 2);
  assert.equal(appearance(building(-24), seed).rear, 2);
  assert.equal(officeReturn([12, 0,0, 22,0, 0,12], 0), -1);
  for (const b of [building(6), building(24,0,-1), building(24,0,0,true),
    ...[1,2,3,4].map(u => building(24,u))]) assert.equal(appearance(b, seed).rear, -1);
  for (const [paint, form] of [[0xFFEEDD,0], [-1,2], [-1,5]]) {
    const b = building();
    attachFinishes([1,"", [1, fingerprint([b]), [0,-1,form,paint]]], 0, [b]);
    assert.equal(appearance(b, seed).rear, -1);
  }
  for (const family of [0,1,2,8,9]) assert.equal(appearance(building(), family << 16).rear, -1);
});

test("背面の開口は光と反射で共通。正面・階段・ガラスの間隔・躯体・室外機に変更なし", () => {
  const b = building(), h = b[0], width = metre*32;
  const ring = Array.from({length:4}, (_,i) => ({x:b[1+2*i]*metre, y:b[2+2*i]*metre}));
  const grid = wallGrid();
  const compare = Function("style","indexRC","ribbon","seed",
    "let gap=0,low=0,high=0;" + returnMask.replace("bool ","let ") +
    "return {gap,low,high}");
  assert.ok(windowBays.includes(returnMask));
  assert.match(readFileSync(new URL("../drive/skyline.ts", import.meta.url), "utf8"), /\$\{returnMask\}/);
  for (const kind of [3,6]) for (let tag=0; tag<127; tag++) {
    const variant = kind<<16 | tag<<6, style = appearance(b,variant);
    const wall = (s,j) => elevation(s,variant,j,(j%2?24:32)*metre,h);
    const baseline = {...style,rear:-1};
    for (const j of [0,1,3]) assert.deepEqual(wall(style,j),wall(baseline,j));
    const old = wall(baseline,2), w = wall(style,2);
    assert.deepEqual({...w,id:w.id-4096*returnBay},old);
    assert.equal(Math.fround(w.id+4194304),w.id+4194304);
    assert.equal(code(w),returnBay);
    const unit = face => unitSite(style,face,variant,width,h,0,1,0);
    assert.deepEqual(unit(w),unit(old));
    if (unit(w)) assert.ok(unit(w).y+.61 < h / w.stories);
    assert.equal(galleryType(style,w,variant,2,2,width,h),0);
    grid.reset();
    grid.add({ring,style,seed:variant,height:h,floor:0,rise:0,sign:1},0);
    assert.equal(grid.data[frontageGrid**2*4+16+7],w.id);
    const stamp = Math.floor(w.id%512/4)*.618034%1, marker = (w.id>>9)&511, ribbon = w.layout===2;
    const limits = returnOpening(ribbon,stamp);
    assert.deepEqual(compare(marker,{y:1},ribbon,stamp),limits);
    for (const [id,k] of [[marker,0],[0,1],[marker+1,1]])
      assert.deepEqual(compare(id,{y:k},ribbon,stamp),{gap:0,low:0,high:0});
    const opening = (1-2*limits.gap)*(limits.high-limits.low);
    assert.ok(opening>.19 && opening<.30);
  }
});

test("背面の二階は開口面積に応じた照り返し。一階は元の照明位置と明るさを維持", () => {
  const b = building(), height=b[0], z=24*metre;
  const ring = Array.from({length:4}, (_,i) => ({x:b[1+2*i]*metre, y:b[2+2*i]*metre}));
  let affected=0, lower=0;
  for (const kind of [3,6]) for (let tag=0;tag<127;tag++) {
    const variant=kind<<16 | tag<<6, style=appearance(b,variant);
    const light = face => lowWindows({x:0,z:0,buildings:[
      {ring,seed:variant,style:face,height,floor:0,rise:0,sign:1}]});
    const active = light(style), prior=light({...style,rear:-1});
    const same = l => l.z!==z || l.y<height/4;
    assert.deepEqual(active.filter(same),prior.filter(same));
    lower+=active.filter(l=>l.z===z && l.y<height/4).length;
    for (const l of active.filter(l=>!same(l))) {
      const old=prior.find(p=>!same(p)&&p.x===l.x);
      assert.ok(old && old.width>l.width && old.power>l.power);
      const aperture=returnOpening(kind===3,((variant>>>6)%127)*.618034%1);
      assert.ok(Math.abs(l.y-height/4*(1+.5*(aperture.low+aperture.high)))<1e-8);
      affected++;
    }
  }
  assert.ok(affected>10 && lower>10);
});
