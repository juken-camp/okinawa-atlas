import type { BufferGeometry } from "three";
import { BRIDGE, UNPAVED } from "../street-profile.ts";
import { distanceSquared, otherEnd, type Graph, type Link } from "./network.ts";
import type { Station } from "./openings.ts";
import type { Levels } from "./overpasses.ts";
import type { continuation } from "./continuation.ts";

type Height = (x: number, z: number) => number;

// When a trip ends on a bridge, the grade extends onto its dry approach.
// The ordinary foundation deliberately leaves large gaps alone, since
// they can be another deck. Only accept a complete, isolated approach
// from the exact bridge node to the normal ground-support envelope.
export function landward(
  graph: Graph,
  paths: Graph | undefined,
  samples: Station[],
  geo: BufferGeometry,
  height: Height,
  sea: Height | undefined,
  beyond: NonNullable<ReturnType<typeof continuation>>,
  carry: Set<Link>,
  levels?: Levels,
) {
  const pos = geo.attributes.position;
  function end(s: Station, sign: number) {
    const bridge = s.link;
    if (
      !bridge ||
      !(s.bits & BRIDGE) ||
      !(bridge.bits & BRIDGE) ||
      bridge.detail?.layer !== 1 ||
      bridge.structure ||
      bridge.fill ||
      s.span ||
      s.opposite ||
      s.bankPath ||
      geo.userData.under?.[s.index] ||
      bridge.kind > 9 ||
      bridge.width < 4 ||
      bridge.width > 9
    )
      return;
    let p = s.forward === (sign === 1) ? bridge.b : bridge.a;
    if (Math.hypot(p.x - s.x, p.z - s.z) * 69 > 0.68) return;
    let last = pos.getY(s.index * 2);
    let drop = (last - height(p.x, p.z)) * 69;
    if (!(drop > 4.5 && drop < 16)) return;
    const chain = new Set<Link>([bridge]);
    const near = new Set<Link>();
    const radius = bridge.width / 2 + 1;
    let length = 0;
    for (let j = 0; j < 20; j++) {
      if (p.links.length !== 2) return;
      const e = p.links.find((q) => !chain.has(q));
      if (
        !e ||
        e.kind !== bridge.kind ||
        e.width !== bridge.width ||
        e.structure ||
        e.fill ||
        e.detail?.layer ||
        e.detail?.foot ||
        e.bits & (BRIDGE | UNPAVED) ||
        length + e.metres > 153
      )
        return;
      length += e.metres;
      const forward = e.a === p ? 1 : -1;
      const dx = e.dx * forward,
        dz = e.dz * forward;
      if ((s.dx * dx + s.dz * dz) * sign < 0.65) return;
      chain.add(e);
      const n = Math.ceil(e.metres / 3);
      for (let k = 0; k <= n; k++) {
        const t = (e.metres * k) / n / 69;
        const x = p.x + t * dx,
          z = p.z + t * dz;
        const raw = height(x, z);
        if (
          !(
            Math.min(
              raw,
              height(x - (radius * dz) / 69, z + (radius * dx) / 69),
              height(x + (radius * dz) / 69, z - (radius * dx) / 69),
            ) *
              69 >
            10
          ) ||
          (sea?.(x, z) ?? -Infinity) >= -radius - 3.5 ||
          levels?.grade(x, z, e, raw) !== undefined
        )
          return;
        near.clear();
        graph.nearby({ x, z }, near);
        paths?.nearby({ x, z }, near);
        for (const other of near) {
          if (
            other === e ||
            e.a.links.includes(other) ||
            e.b.links.includes(other)
          )
            continue;
          if (distanceSquared(x, z, other) < (radius + other.width / 2) ** 2)
            return;
        }
        if (!k) continue;
        const y = beyond(x, z, e, raw + 0.00095);
        // A single-step jump does not describe the same approach.
        if (
          y === undefined ||
          Math.abs(y - last) * 69 > (e.metres / n) * 0.145 + 0.08
        )
          return;
        last = y;
        const d = (y - raw) * 69;
        if (!(d > 0 && d <= Math.min(16, drop + 0.2))) return;
        drop = d;
      }
      p = otherEnd(e, p);
      if (p.links.length !== 2) return;
      if (drop <= 3) {
        const next = p.links.find((q) => !chain.has(q));
        if (
          !next ||
          next.structure ||
          next.fill ||
          next.detail?.layer ||
          next.bits & BRIDGE
        )
          return;
        for (const road of chain) if (road !== bridge) carry.add(road);
        return;
      }
    }
  }
  if (!samples.length) return;
  const last = samples[samples.length - 1];
  if (samples[0].index === 0) end(samples[0], -1);
  if (last.index === pos.count / 2 - 1) end(last, 1);
}
