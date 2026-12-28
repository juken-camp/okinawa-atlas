// Decorative foot traffic. Absolute journey time, rather than frame time,
// also gives the same positions and gait after seeking or pausing.
const circuit = 777;
const groups = 35;
export const castSize = groups * 4;
const pitch = circuit / groups;

function variation(id: number, salt: number) {
  let v = Math.imul(id ^ salt, 0x6a5d39e9);
  v = Math.imul(v ^ (v >>> 16), 0x85ebca6b);
  return ((v ^ (v >>> 13)) >>> 0) / 0x100000000;
}
export type Walker = {
  start: number;
  dir: 1 | -1;
  side: 1 | -1;
  pace: number;
  phase: number;
  rate: number;
  reach: number;
};

// There are four staggered, independent streams on the two footways.
// Unrelated constant speeds allowed walkers to overtake through one another.
// Here a slow change of pace integrates to a bounded displacement. Even on
// very long routes the distance in a stream stays above 22.2 - 16.8 - 1.8 m.
export function walkFlow(style: number): Walker[] {
  return Array.from({ length: castSize }, (_, i) => {
    const lane = i % 4;
    const key = style * 256 + i;
    const flow = style * 4 + lane;
    const phase = variation(key, 3137) * Math.PI * 2;
    return {
      start:
        (Math.floor(i / 4) + variation(flow, 51297)) * pitch -
        49 +
        16.8 * (variation(key, 151) - 0.5),
      side: lane % 2 ? 1 : -1,
      dir: lane < 2 ? 1 : -1,
      pace: 1.09 + 0.24 * variation(flow, 36527),
      phase,
      rate: 0.13 + 0.089 * variation(key, 62971),
      reach: 0.42 + 0.48 * variation(key, 79087),
    };
  });
}
export function walkingDistance(a: Walker, seconds: number) {
  return a.pace * seconds + a.reach * Math.sin(a.phase + seconds * a.rate);
}
export function walkingStation(a: Walker, distance: number, station: number) {
  const s = a.start + a.dir * distance;
  return s + circuit * Math.round((station - s) / circuit);
}

// Leave shoulder room between opposing pedestrians. Sway the walking
// line very slowly. The larger arm swing is part of the recorded poses.
export function walkingLine(width: number, dir: number, m: number, id: number) {
  const drift = 0.052 * Math.sin(m * 0.36 + id * 1.27);
  if (width < 2.6) {
    const edge = Math.max(0.48, width / 2 - 0.23);
    return Math.min(edge, (dir > 0 ? 0.43 : 0.86) + drift);
  }
  return width / 2 + (dir > 0 ? 0.49 : 1.36) + drift;
}
