import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { woodland } from "../drive/canopy-shape.ts";
import { instanceView } from "../drive/instance-view.ts";
import { night } from "../drive/day-cycle.ts";
import { windClock } from "../drive/breeze.ts";

const atlas = new T.Texture();
const site = (seed, x = 4, height = 6) => ({ x, y: -3.7, z: 2.1, height, seed });
function dispose(mesh) {
  mesh.geometry.dispose();
  mesh.material.dispose();
}

test("樹木の中心は元の位置に固定し、根を埋め、風を含めて高さに応じた半径に収める", () => {
  for (const x of [-6, 53, 92]) {
    for (let i = 0; i < 64; i++) {
      const h = [2, 3.25, 4, 5, 6.75, 11, 15, 23][i % 8];
      const tree = site(Math.imul(i, 2654435761) >>> 0, x, h);
      const m = woodland([tree], false, atlas);
      const { position, uv, flexibility, normal, color } = m.geometry.attributes;
      const p = new T.Vector3();
      let top = -Infinity, bottom = Infinity, roots = 0, u = 0, v = 0;
      for (let j = 0; j < position.count; j++) {
        assert.ok(Math.abs(p.fromBufferAttribute(normal, j).length() - 1) < .01);
        const dx = position.getX(j) - x, dz = position.getZ(j) - tree.z;
        const dy = position.getY(j) - tree.y;
        const flex = flexibility.getX(j);
        // Same upper bound as the two suspended terms in fieldWind.
        const radius = Math.hypot(dx, dz) + 1.30 * flex;
        assert.ok(radius < .76 * h);
        assert.ok(Math.hypot(radius, dy - h * .5) <= h + .18);
        assert.ok(uv.getX(j) > 0 && uv.getX(j) < 1);
        assert.ok(uv.getY(j) > 0 && uv.getY(j) < 1);
        if (x < 90 && !flex) {
          assert.ok(uv.getX(j) >= .69 && uv.getY(j) < .48);
          // No channel may wrap to black as bright bark is packed.
          assert.ok(Math.min(color.getX(j),color.getY(j),color.getZ(j)) > .27);
        } else if (x < 90) {
          assert.ok(uv.getX(j) < 2/3 && uv.getY(j) < .5);
          assert.ok(flex > 0);
          assert.ok(dy > Math.min(.52 * h, 2.1));
        }
        if (dy < 0) {
          assert.equal(flex, 0);
          if (x < 90) assert.ok(radius < .55);
          u += dx;
          v += dz;
          roots++;
        }
        bottom = Math.min(bottom, dy);
        top = Math.max(top, dy);
      }
      assert.ok(roots > 2 && Math.hypot(u, v) / roots < 1e-5);
      assert.ok(bottom < -.13 && top > .97 * h);
      if (x < 90) assert.ok(top <= h + 1e-5);
      dispose(m);
    }
  }
});

test("樹形、葉の照明、風の位相は描画順と影の有無で変わらない", () => {
  const trees = [site(491), site(231, -6), site(130, 23)];
  const m = woodland(trees, false, atlas);
  const reversed = woodland(trees.toReversed(), false, atlas);
  const other = woodland([site(493), ...trees.slice(1)], false, atlas);
  for (const [name, attr] of Object.entries(m.geometry.attributes))
    assert.deepEqual(attr.array, reversed.geometry.getAttribute(name).array);
  const positions = mesh => mesh.geometry.getAttribute("position").array;
  assert.notDeepEqual(positions(m), positions(other));
  assert.deepEqual(m.geometry.index.array, reversed.geometry.index.array);
  assert.equal(m.castShadow && m.receiveShadow, true);
  assert.equal(m.material.map, atlas);
  const shader = material => {
    const { vertexShader, fragmentShader } = T.ShaderLib.lambert;
    const s = { vertexShader, fragmentShader, uniforms: {} };
    material.onBeforeCompile(s, {});
    return s;
  };
  const colour = shader(m.material);
  const depth = shader(m.customDepthMaterial);
  assert.equal(colour.vertexShader, depth.vertexShader);
  assert.equal(colour.uniforms.fieldClock, windClock);
  assert.equal(depth.uniforms.fieldClock, windClock);
  assert.equal(colour.uniforms.leafNight, night);
  assert.equal(depth.uniforms.leafNight, undefined);
  let released = false;
  m.customDepthMaterial.addEventListener("dispose", () => { released = true; });
  for (const mesh of [m, reversed, other]) dispose(mesh);
  assert.ok(released);
});

test("端末ごとの距離境界で枝の本数と幹の太さを保ち、遠方だけ全木の側面に替える", () => {
  for (const compact of [true, false]) {
    const near = compact ? 32 : 39;
    const far = compact ? 61 : 74;
    for (const seed of [42, 43]) {
      const branches = 4 + (seed & 1);
      const { y: base } = site(seed);
      const at = (x) => woodland([{ ...site(seed, x), z: 0 }], compact, atlas);
      const detailed = at(near - 0.01);
      const simple = at(near);
      const distant = at(far);
      // Each branch ends in a separate foliage spray. Both detail levels
      // retain the same flare at the base and taper to the same endpoints.
      function shape(mesh, x, segments, forks) {
        const { position, flexibility } = mesh.geometry.attributes;
        const roots = [], ends = [];
        for (let j = 0; j < position.count; j++) {
          if (position.getY(j) < base)
            roots.push(Math.hypot(position.getX(j) - x, position.getZ(j)));
          if (!flexibility.getX(j) || flexibility.getX(j - 1)) continue;
          const sides = ends.length ? forks : segments;
          const p = new T.Vector3();
          for (let k = j - sides; k < j; k++)
            p.add(new T.Vector3().fromBufferAttribute(position, k));
          p.divideScalar(sides);
          p.x -= x;
          ends.push(p);
        }
        assert.equal(roots.length, segments);
        assert.equal(ends.length, branches + 1);
        return { radius: roots[0], ends };
      }
      const a = shape(detailed, near - 0.01, 6, 4);
      const b = shape(simple, near, 3, 3);
      assert.ok(Math.abs(a.radius - b.radius) < 1e-5);
      for (const [j, tip] of a.ends.entries())
        assert.ok(tip.distanceTo(b.ends[j]) < 1e-5);
      assert.equal(distant.geometry.index.count / 3, 8);
      for (const m of [detailed, simple, distant]) dispose(m);
    }
  }
});

test("密植時も樹冠を１つにまとめ、遠方は８面、頂点と索引の合計に上限を設ける", () => {
  for (const compact of [true, false]) {
    const max = compact ? 350 + 96 : 590 + 156;
    const all = Array.from({ length: max }, (_, i) => site(2 * i + 1, i * .01));
    const m = woodland(all, compact, atlas);
    const g = m.geometry;
    const count = g.getAttribute("position").count;
    assert.ok(count <= 24 * max);
    assert.equal(g.groups.length, 0);
    assert.ok(g.index.count / 3 <= (compact ? 8060 : 13536));
    assert.equal(new Set(g.index.array).size, count);
    assert.ok(g.index.array.every(i => i < count));
    const full = g.index.count;
    const frustum = new T.Frustum();
    m.userData.canopyView(frustum, frustum);
    assert.equal(g.drawRange.count, full);
    let bytes = g.index.array.byteLength;
    for (const attribute of Object.values(g.attributes)) {
      assert.equal(attribute.count, count);
      bytes += attribute.array.byteLength;
    }
    // Including the two pass-specific index ranges, stay below 80% of
    // the old 24 unindexed xyz / normal / colour / UV vertices per tree.
    assert.ok(bytes < .8 * 24 * 44 * max);
    const far = woodland([site(97, 119)], compact, atlas);
    assert.equal(far.geometry.index.count / 3, 8);
    dispose(far);
    dispose(m);
  }
});

test("画面外から落ちる木の影を保ち、逆向き・停止・日没後でも索引を復元する", () => {
  const trees = Array.from({ length: 12 }, (_, i) => site(1 + i, i * 10 - 45, 3));
  const mesh = woodland(trees, true, atlas);
  // Like the neighbourhood metre-space group. Bounds for each test are
  // disjoint, so no tree can stand in for a neighbour in these checks.
  mesh.position.set(11, 0, -3);
  mesh.scale.setScalar(1 / 69);
  const scene = new T.Scene(), clip = instanceView();
  const sun = new T.DirectionalLight();
  sun.castShadow = true;
  const camera = new T.OrthographicCamera(-.04, .04, .2, -.2, .1, 6);
  const shadow = sun.shadow.camera;
  Object.assign(shadow, { left: -.04, right: .04, top: .2, bottom: -.2, near: .1, far: 6 });
  shadow.updateProjectionMatrix();
  scene.add(mesh, sun, sun.target);
  const g = mesh.geometry, all = g.index.array.slice();
  function selection(expected, start, count) {
    const chosen = g.index.array.slice(start, start + count);
    if (expected == null) return assert.equal(chosen.length, 0);
    assert.ok(chosen.length > 0);
    const p = g.getAttribute("position");
    const source = all.filter(j => Math.abs(p.getX(j) - expected) < 3);
    assert.deepEqual(chosen, source);
  }
  function view(target, light) {
    camera.position.set(11 + target / 69, 0, -1);
    camera.updateMatrixWorld();
    sun.castShadow = light != null;
    sun.position.set(11 + (light ?? 0) / 69, 0, -1);
    sun.target.position.set(sun.position.x, 0, -3);
    scene.updateMatrixWorld(true);
    clip.start(scene, camera, sun, 540);
    const before = { ...g.drawRange };
    selection(target, before.start, before.count);
    mesh.onBeforeShadow();
    selection(light, g.drawRange.start, g.drawRange.count);
    mesh.onAfterShadow();
    assert.deepEqual(g.drawRange, before);
    clip.restore();
    return g.index.version;
  }
  const first = view(-5, 15);
  assert.equal(view(-5, 15), first);
  view(15, -5);
  view(5, 5);
  view(5, undefined);
  view(-5, 15);
  dispose(mesh);
});

test("遠景では枝葉の横顔が空に接し、見下ろす樹冠の角を上に突き出さない", () => {
  const profiles=new Set();
  for(let i=1;i<=64;i++){
    const h=5+i%7, tree=site(Math.imul(i, 2654435761) >>> 0, 103, h);
    const m=woodland([tree],true,atlas);
    const {position:p,uv,flexibility:wind}=m.geometry.attributes;
    let views=0,top=0;
    for(let j=0;j<p.count;j++){
      const height=(p.getY(j)-tree.y)/h;
      const cell=Math.floor(uv.getX(j)*3);
      if(uv.getY(j)>.5){
        profiles.add(cell);
        if(height>=1){
          assert.ok(wind.getX(j)>0);
          views++;
        }
      } else {
        assert.ok(cell<2 && height>=.48 && height<.86);
        top++;
      }
    }
    assert.equal(views,4);
    assert.equal(top,5);
    dispose(m);
  }
  assert.deepEqual(profiles,new Set([0,1,2]));
});

test("中景で樹皮が幹の根元から枝先まで続き、隣の透過部分に入らない", () => {
  for (const x of [6,46]) {
    const m=woodland([site(293428,x)],false,atlas);
    const {position:p,uv,flexibility:wind}=m.geometry.attributes;
    const v=[];
    for (let j=0;j<p.count;j++) {
      if(wind.getX(j)>0){
        assert.ok(uv.getX(j)<2/3);
      } else {
        assert.ok(uv.getX(j)>=.69&&uv.getX(j)<.98);
        assert.ok(uv.getY(j)>.04&&uv.getY(j)<.46);
        v.push(uv.getY(j));
      }
    }
    assert.ok(Math.max(...v)-Math.min(...v)>.26);
    dispose(m);
  }
});

test("近い幹は三方向に根を張り、中距離でも接地の中心と三つの先端が動かない", () => {
  const widths = new Set();
  for (const seed of [19, 901, 4578, 11399, 28917, 67513]) {
    function rim(x) {
      const tree = site(seed, x);
      const m = woodland([tree], true, atlas);
      const p = m.geometry.getAttribute("position");
      const fan = [];
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) < tree.y - .13)
          fan.push([p.getX(i) - x, p.getZ(i) - tree.z]);
      }
      dispose(m);
      return fan;
    }
    const near = rim(2), middle = rim(40);
    assert.equal(near.length, 6);
    assert.equal(middle.length, 3);
    for (let j = 0; j < 3; j++) {
      const [x, z] = near[2 * j];
      const [mx, mz] = middle[j];
      assert.ok(Math.hypot(x - mx, z - mz) < .00001);
      const f = Math.hypot(...near[2 * j + 1]) / Math.hypot(x, z);
      assert.ok(f >= .58 && f < .70);
      widths.add(f.toFixed(2));
    }
  }
  assert.ok(widths.size >= 3);
});
