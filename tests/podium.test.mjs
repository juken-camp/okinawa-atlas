// node --test tests/podium.test.mjs (Node 24). No browser or survey download.
import { test } from "node:test";
import assert from "node:assert/strict";
import { elevation } from "../drive/elevations.ts";
import { unitSite } from "../drive/gallery-plan.ts";
import { podiumMesh, podiumPlan } from "../drive/podium.ts";

function face({
  width = 18, sign = 1, seed = 107, front = false, family = 0,
  entrance = 4, flags = {}, grade = () => 0, height = 13.4,
  polygon = [[0,0],[width,0],[width,11],[0,11]],
} = {}) {
  const style = { edge: front ? 0 : 1, family, entrance, ...flags };
  const wall = elevation(style, seed, 0, width, height);
  const c = Math.cos(.631), s = Math.sin(.631);
  const ring = polygon.map(([u,d]) => ({
    x: 191 + (u*c - sign*d*s)/69,
    y:  89 + (u*s + sign*d*c)/69,
  }));
  const level = (x,z) => grade(
    ((x-191)*c + (z-89)*s)*69,
    ((z-89)*c - (x-191)*s)*69*sign,
  );
  const plan = (orientation = sign) => podiumPlan(
    style, wall, seed, 0, 0, width, height/wall.stories, ring, orientation, level,
  );
  return { plan, wall, style, width, seed, height, sign };
}

test("One storey only, existing doors and classified exceptions remain intact", () => {
  for (const config of [
    { entrance:0 }, { entrance:2 }, { family:2 }, { family:3 },
    { flags:{ schoolArea:true } }, { flags:{ industrial:true } },
    { flags:{ parapet:true } }, { height:6.7 }, { width:7 },
    { seed:8 << 16 }, { seed:4 << 16 }, { seed:9 << 16 }, { width:53 }, { width:8, front:true },
  ]) assert.equal(face(config).plan(), undefined, JSON.stringify(config));
  for (const entrance of [1,3,4]) {
    const { wall, plan } = face({ width:27, front:true, entrance });
    const p = plan();
    assert(p);
    const door = (wall.id >> 12) & 63;
    assert(p.to <= door*p.pitch || p.from >= (door+1)*p.pitch);
  }
});

test("Reject near misses, thin wings, diagonal notches and unsafe grades in both windings", () => {
  for (const sign of [1,-1]) {
    const normal = face({ sign });
    assert(normal.plan());
    assert.equal(normal.plan(-sign), undefined);
    for (const polygon of [
      [[0,0],[18,0],[18,1],[0,1]],
      [[0,0],[18,0],[18,11],[5,11],[4.81,.19],[4.76,11],[0,11]],
      [[0,0],[18,0],[18,11],[13,11],[.2,.05],[0,11]],
      [[0,0],[18,0],[NaN,11],[0,11]],
    ]) assert.equal(face({ sign, polygon }).plan(), undefined);
    for (const grade of [()=>NaN, u=>u*.05, ()=>-.99, (_u,d)=>d]) {
      assert.equal(face({ sign, grade }).plan(), undefined);
    }
    const slight = face({ sign, grade:u=>-.12-u*.021 }).plan();
    assert(slight && slight.sill > .15 && slight.sill < .3);
  }
});

test("Recess is a continuous closed surface with stable wall lighting addresses", () => {
  const bottom = -4;
  let cases = 0, brackets = 0, bays = 0;
  for (const sign of [-1,1]) for (const kind of [0,1,7])
  for (const width of [8.4,15.8,18.2,27,46]) for (const front of [true,false])
  for (const family of [0,1]) {
    const seed = (kind << 16) + 751;
    const row = face({ seed,width,front,sign,family });
    const { wall, style, height } = row;
    const p = row.plan();
    if (!p) continue;
    assert.deepEqual(p, row.plan());
    cases++;
    const ac = unitSite(style, wall, seed, width, height, .4, 1, 0);
    if (ac) {
      const u = width*.5 - sign*ac.u;
      assert(u+.42 < p.left || u-.42 > p.right);
      brackets++;
    }
    const vertices = [];
    podiumMesh(p, wall.id, bottom, (...v)=>vertices.push(v));
    assert([48,54,60].includes(vertices.length));
    let area = 0;
    for (let i=0; i<vertices.length; i+=3) {
      const [a,b,c] = vertices.slice(i,i+3);
      assert.equal(a[5],b[5]);
      assert.equal(b[5],c[5]);
      // All front-facing triangles tile the surveyed wall projection.
      const twice = (b[2]-a[2])*(c[0]-a[0]) - (c[2]-a[2])*(b[0]-a[0]);
      assert(twice > 0);
      area += twice*.5;
      for (const [u,d,h,s,t,id,tone] of [a,b,c]) {
        assert([u,d,h,s,t,id,tone].every(Number.isFinite));
        assert(d>=0 && d<=p.depth && h>=bottom && h<=p.eave && u>=p.from && u<=p.to);
        if (id < 0) {
          assert([-51,-52,-53].includes(id));
          continue;
        }
        assert.equal(id, wall.id);
        assert.equal(d, p.depth);
        assert(t>0 && t<.48);
        assert(s>p.from/p.pitch && s<p.to/p.pitch);
        if (wall.role) assert.notEqual(Math.floor(s),(wall.id >> 12) & 63);
        if (Number.isInteger(s)) assert(Math.abs(s*p.pitch-u)<1e-9);
        bays++;
      }
    }
    assert(Math.abs(area-(p.to-p.from)*(p.eave-bottom))<1e-8);
  }
  assert(cases>=30 && brackets>0 && bays>0);
});

test("Restrict the curtain wall to the primary return and stay outside the indirect-light tap", () => {
  const seed = (7 << 16) + 919;
  const p = face({ width:8.44, seed, polygon:[[0,0],[8.44,0],[8.44,5],[6,5],[0,4.25]] }).plan();
  assert(p && p.depth>.38 && p.depth<.54);
  assert.equal(face({ width:8.44, seed, polygon:[[0,0],[8.44,0],[8.44,5],[-3,4.25]] }).plan(),undefined);
  assert.equal(face({ seed, front:true }).plan(),undefined);
  assert.equal(face({ flags:{edge:-1} }).plan(),undefined);
});
