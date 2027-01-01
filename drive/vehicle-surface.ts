import * as T from "three";
import type { Part } from "./model-parts.ts";
import type { wheelPanel } from "./wheel-well.ts";

// The outer faces were flat, even where the spoke recedes into the hub.
// Roll the light across the existing casting. In axle space the short
// edges of each long face run in opposite directions at the hub and lip.
// Use their winding and width to crown narrow split spokes too, without
// guessing the angle of the wheel or rounding its hard-cut side edges.
export function crown(
  { points, normals, visit }: ReturnType<typeof wheelPanel>,
  z: number,
) {
  const radius = points.map((p) => Math.hypot(p.y - 1, p.z - z));
  const slope = new Float32Array(points.length);
  function edge(a: number, b: number) {
    const outer = radius[a] > 0.4;
    const otherOuter = radius[b] > 0.4;
    if (outer !== otherOuter) return;
    const p = points[a],
      q = points[b];
    const width = Math.hypot(p.y - q.y, p.z - q.z);
    const k = Math.min(0.29, 0.09 + 2.15 * width);
    slope[b] = (outer ? k : -k) * Math.sign(p.x);
    slope[a] = -slope[b];
  }
  visit((a, b, c) => {
    const side = Math.sign(points[a].x);
    if (
      side * normals[a].x < 0.9 ||
      side * normals[b].x < 0.9 ||
      side * normals[c].x < 0.9 ||
      Math.max(radius[a], radius[b], radius[c]) -
        Math.min(radius[a], radius[b], radius[c]) <
        0.25
    )
      return;
    edge(a, b);
    edge(b, c);
    edge(c, a);
  });
  for (const [i, p] of points.entries()) {
    const n = normals[i],
      side = Math.sign(p.x);
    const r = radius[i],
      lateral = slope[i];
    if (r < 0.001 || n.x * side < 0.98) continue;
    let radial = 0;
    if (lateral) radial = r < 0.4 ? -0.22 : 0.074;
    else if (r < 0.21) radial = r * 0.84;
    else if (r > 0.61) radial = -0.31;
    else continue;
    const y = (p.y - 1) / r,
      d = (p.z - z) / r;
    n.set(side, radial * y - lateral * d, radial * d + lateral * y).normalize();
  }
}

// Side pulls on the two taller bodies are separate pieces of brightwork.
// Locate them in the source mesh at load time. The hatch has its own
// recessed plates in another batch, so leave its door faces alone.
function pulls(parts: Part[], r: number, track: number, axles: T.Vector3) {
  const trim = parts.find((p) => !p.hub && p.mesh.material.name === "Trim");
  const none = new T.Vector3(0, 0, -1);
  if (!trim || !Number.isFinite(track)) return none;
  const { position } = trim.mesh.geometry.attributes;
  const boxes = [new T.Box3(), new T.Box3()];
  const p = new T.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(trim.base).divideScalar(r);
    if (
      Math.abs(p.x) < track - 0.14 ||
      p.y < axles.z - 0.42 ||
      p.y > axles.z - 0.125 ||
      p.z < axles.x * 0.72 ||
      p.z > axles.y * 0.88
    )
      continue;
    boxes[p.z > 0 ? 1 : 0].expandByPoint(p);
  }
  for (const box of boxes) {
    const { y, z } = box.getSize(p);
    if (z < 0.4 || z > 0.65 || y < 0.06 || y > 0.16) return none;
  }
  const front = boxes[0].getCenter(new T.Vector3());
  const back = boxes[1].getCenter(p);
  if (Math.abs(front.y - back.y) > 0.03) return none;
  return new T.Vector3(front.z, back.z, (front.y + back.y) * 0.5);
}

// Coordinates used for stamping and road film, normalised by the rolling
// radius. The surface stays on each panel through origin and camera changes.
export function paintFrame(part: Part, parts: Part[]) {
  const front = parts.find((p) => p.steering)?.hub;
  const rear = parts.find((p) => p.hub && !p.steering)?.hub;
  const glass = parts.find((p) => p.mesh.material.name === "Smoked glass");
  const pane = glass?.mesh.geometry.boundingBox?.clone();
  const r = front?.y ?? 0.19;
  const model = new T.Matrix4()
    .makeScale(1 / r, 1 / r, 1 / r)
    .multiply(part.base);
  const axles = new T.Vector3(
    front?.z ?? -0.7,
    rear?.z ?? 0.7,
    pane && glass ? pane.applyMatrix4(glass.base).min.y : 0.54,
  ).divideScalar(r);
  const grip = pulls(parts, r, front ? front.x / r : Infinity, axles);
  return { model, axles, grip };
}
