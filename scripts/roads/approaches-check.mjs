// QA-only. Sweep the real ribbon triangles through the shader's setback.
// Report lengths at 50% opacity in the near field, in scene metres.
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { selected, plan, station } from "./courses.mjs";

const round = (x) => +x.toFixed(3);
const mod = (x, n) => x - n * Math.floor(x / n);
const directionOf = (A, i) => mod(A.getW(i) + 16, 32) - 16;
const rows = (A, i) => [A.getX(i), A.getY(i), A.getZ(i), A.getW(i)];
function lines(g, entries) {
  const {
    streetInfo: s,
    markM: m,
    uv,
    paving: v,
    junction: q,
    position,
    roadWidth: w,
    crossPaint: p,
    crossAxis: a,
  } = g.attributes;
  const smooth = (lo, hi, x) => {
    const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
    return (3 - 2 * t) * t * t;
  };
  const ret = [];
  const count = uv.count / 2 - 1,
    total = uv.getY(uv.count - 1),
    ratio = g.userData.paintScale || 1;
  for (let l = 1; l < entries.length; l++) {
    const u = entries[l - 1],
      r = entries[l];
    if (u.tag < 16 || u.tag >= 32 || r.tag < 32) continue;
    const ox = u.axis[0],
      oz = u.axis[1];
    const surface = surfaceAt(g, ox, oz, 0, 0, 72);
    const period = 0.025;
    const out = {
      start: u.m,
      end: r.m,
      edge: 0,
      stripe: 0,
      retained: 0,
      edgeRuns: 0,
      dashRuns: 0,
    };
    const prev = new Set();
    for (let y = u.m + period / 2; y < r.m; y += period) {
      const f = (y / total) * count,
        lo = Math.floor(f) * 2,
        hi = lo + 2,
        t = f - Math.floor(f);
      const mix = (A, get = "getX") => A[get](lo) * (1 - t) + A[get](hi) * t;
      const mean = (get) =>
        ((position[get](lo) + position[get](lo + 1)) * (1 - t) +
          (position[get](hi) + position[get](hi + 1)) * t) /
        2;
      const X = (mean("getX") - ox) * 69,
        Z = (mean("getZ") - oz) * 69;
      const nx = mix(a),
        nz = mix(a, "getY"),
        edge = mix(w) * 0.5;
      const n = s.getX(hi),
        inset = 0.34 * (1 - Math.floor((v.getZ(hi) % 64) / 4) / 9);
      const targets = [edge - inset, -edge + inset];
      for (let j = 1; j < n; j++) targets.push(-edge + (2 * edge * j) / n);
      for (let j = 0; j < targets.length; j++) {
        const px = X + nx * targets[j],
          pz = Z + nz * targets[j];
        let inside = false,
          kept = false;
        const test = ribbonFilter(g, (k, x, along, width) => {
          const spec = v.getZ(k) % 4,
            lanes = s.getX(k),
            flow = directionOf(m, k);
          if (
            width < 2.6 ||
            s.getW(k) > 0.5 ||
            spec === 1 ||
            (spec === 0 && lanes === 0) ||
            Math.abs(y - along) > 0.1
          )
            return;
          if (j < 2) {
            if (width <= 4.8 && Math.abs(flow) <= 7) return;
          } else {
            if (
              lanes !== n ||
              (width < 5.44 && spec < 2) ||
              (lanes % 2 === 1 && flow === 0)
            )
              return;
            const stripeM =
              along * ratio + Math.floor((m.getW(k) + 16) / 32) / 1024;
            if (Math.abs(mod(stripeM + 4, 8) - 4) > 2) return;
          }
          const U = p.getZ(k),
            V = p.getW(k),
            face = -a.getY(k) * U + a.getX(k) * V >= 0 ? 1 : -1;
          const zebra =
            (((px + (ox - p.getX(k)) * 69) * U +
              (pz + (oz - p.getY(k)) * 69) * V) /
              Math.max(0.001, Math.hypot(U, V))) *
            face;
          const open = Math.max(mix(q), mix(q, "getY"));
          const strength = (gap) =>
            (1 - smooth(0.04, 0.53, open)) * smooth(1.7, 2.46, gap);
          const tag = m.getZ(k);
          const sign = tag < 16 ? 0 : tag < 32 ? 1 : -1;
          if (strength(Math.abs(zebra)) > 0.5) inside = true;
          if (strength(sign ? -sign * zebra : Math.abs(zebra)) > 0.5)
            kept = true;
        });
        surface(px, pz, test);
        if (inside) {
          out[j < 2 ? "edge" : "stripe"] += period;
          if (!prev.has(j)) out[j < 2 ? "edgeRuns" : "dashRuns"]++;
          prev.add(j);
        } else prev.delete(j);
        if (kept) out.retained += period;
      }
    }
    for (const key of ["edge", "stripe", "retained"])
      out[key] = round(out[key]);
    ret.push(out);
  }
  return ret;
}
function inspect(g, at, length, t, c) {
  const {
    uv,
    markM: m,
    streetInfo: s,
    roadWidth: w,
    crossAxis: a,
    crossingM: d,
    crossPaint: p,
  } = g.attributes;
  const seen = new Set(),
    crossings = [];
  for (let i = 0; i < uv.count; i += 2) {
    const code = m.getZ(i) % 4;
    if (code !== 3 || Math.abs(d.getX(i)) > 0.76) continue;
    const pos = uv.getY(i) - d.getX(i);
    if (Math.abs(pos - t * length) > 440 || seen.has(pos.toFixed(2))) continue;
    seen.add(pos.toFixed(2));
    const [X, Z, U, V] = rows(p, i);
    const radius = Math.hypot(U, V),
      face = -a.getY(i) * U + a.getX(i) * V >= 0 ? 1 : -1;
    const dx = (face * U) / radius,
      dz = (face * V) / radius;
    const point = surfaceAt(g, X, Z, 0, 0, 32);
    const spans = [];
    for (const approach of [+1, -1, 0]) {
      let n = 0,
        active = 0,
        low = Infinity,
        high = -Infinity,
        count = 0,
        was = false;
      const step = 0.01;
      let y = 0;
      const test = ribbonFilter(g, (k, x, along, width) => {
        if (
          Math.abs(uv.getY(k) - d.getX(k) - pos) > 0.1 ||
          width < 2.6 ||
          s.getW(k) > 0.5 ||
          m.getZ(k) % 4 !== 3 ||
          p.getX(k) !== X ||
          p.getY(k) !== Z
        )
          return;
        const edge = width / 2;
        const flow = directionOf(m, k),
          lanes = s.getX(k),
          one = Math.abs(flow) > 7;
        const split =
          lanes > 1 && flow > 0 && !one ? edge * (1 - (2 * flow) / lanes) : 0;
        const sign = one ? Math.sign(flow) : Math.sign(x - split);
        if (approach === 0) {
          if (
            Math.abs(y) >= radius - 0.28 ||
            Math.abs(y - Math.round(y)) >= 0.235
          )
            return;
        } else {
          if (
            sign !== approach ||
            Math.abs(x) > edge - 0.28 ||
            (!one && Math.abs(x - split) < 0.04)
          )
            return;
          const stop = sign > 0 ? m.getY(k) : m.getX(k);
          const marker = uv.getY(k) - d.getX(k);
          const accept = m.getZ(k) < 16 ? 0 : m.getZ(k) < 32 ? 1 : -1;
          if (Math.abs(marker - stop) <= 7) return;
          n |= 1;
          if (sign * accept < 0) return;
        }
        n |= 2;
      });
      let possible = 0,
        rawLow = Infinity,
        rawHigh = -Infinity;
      for (let j = -1900; j < 1900; j++) {
        y = (j + 0.5) * step;
        const along = -approach * 3.18;
        n = 0;
        point(dx * along + dz * y, dz * along - dx * y, test);
        if (n & 1) {
          possible++;
          rawLow = Math.min(rawLow, y - step * 0.5);
          rawHigh = Math.max(rawHigh, y + step * 0.5);
        }
        if (n & 2) {
          if (!was) count++;
          low = Math.min(low, y - step * 0.5);
          high = Math.max(high, y + step * 0.5);
          active++;
        }
        was = !!(n & 2);
      }
      spans.push({
        drawn: round(active * step),
        raw: round(possible * step),
        runs: count,
        rawRange: possible ? [round(rawLow), round(rawHigh)] : null,
        range: active ? [round(low), round(high)] : null,
      });
    }
    crossings.push({
      m: round(pos),
      w: round(w.getX(i)),
      angle: round((Math.atan2(dx, -dz) * 180) / Math.PI),
      flow: directionOf(m, i),
      lanes: s.getX(i),
      tag: m.getZ(i),
      axis: [X, Z, U, V],
      forward: spans[0],
      reverse: spans[1],
      zebra: spans[2],
    });
  }
  console.log(
    JSON.stringify({
      id: c.id,
      mode: c.mode,
      m: round(t * length),
      length: round(length),
      camera: station(c, plan(c).route),
      lines: lines(g, crossings),
      crossings,
    }),
  );
}
const basic = { route58: [534], shuri: [758] };
const confirmation = {
  chatan: [1110],
  itoman: [1440],
  nago: [911],
  naha: [921],
  shuri: [1260, 2050, 2775],
  route58: [1584],
  kume: [457],
};
const cases = process.env.EXTRA ? confirmation : basic;
for (const w of selected()) {
  const job = process.env.REVERSE
    ? { ...w, from: w.to, to: w.from, metres: 0 }
    : w;
  const picks = process.env.REVERSE
    ? Array.from({ length: Math.ceil(plan(job).route.length / 840) }, (_, i) =>
        Math.min(plan(job).route.length - 1, 420 + 840 * i),
      )
    : cases[w.id] || [];
  for (const metres of picks) {
    const c = { ...job, metres };
    await inspectCourse(c, ({ g, at, length, t }) =>
      inspect(g, at, length, t, c),
    );
  }
}
