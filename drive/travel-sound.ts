// A walking contact is estimated at the low point of the camera's
// vertical sine. The phase comes from the same distance as the view.
export function footfalls() {
  let previous = -1, played = -1;
  return {
    index: 0,
    left: false,
    reset() {
      previous = played = -1;
    },
    update(phase: number, kph: number, playback: number, now: number) {
      const cycles = phase / (2 * Math.PI);
      const start = previous;
      previous = cycles;
      // A real heel can arrive in adjacent frames on a slow display
      // (125 ms at 8 Hz). Suppress only tightly bunched updates.
      if (start < 0 || cycles <= start || now - played < 0.1) return false;
      // Even at 12 km/h every real-time step fits. For fast previews
      // thin the contacts by an odd number to keep alternating sides.
      const half = Math.floor((kph * playback) / 12.5);
      const every = 2 * half + 1;
      const index = Math.floor((cycles + half + 0.25) / every);
      const prior = Math.floor((start + half + 0.25) / every);
      if (index - prior !== 1 || cycles - start > 1.5 * every) return false;
      this.index = index;
      this.left = (index * every - half) % 2 === 1;
      played = now;
      return true;
    },
  };
}

// A small petrol engine with a continuously varying ratio. The audio
// clock controls transients; preview speed never changes the firing rate.
export function powertrain() {
  let previous = -1, coasting = 0, grade = 0;
  return {
    level: 0,
    frequency: 420,
    rate: 1,
    initial: 0,
    reset() {
      this.level = this.initial = 0;
      previous = -1;
    },
    update(kph: number, metres: number, now: number, slope = 0) {
      if (!Number.isFinite(slope)) slope = 0;
      const first = previous < 0;
      const launch = first && metres < 0.1;
      const dt = now - previous;
      if (first || dt > 0.6) {
        coasting = launch ? 0 : kph;
        grade = slope;
      } else {
        coasting += (kph - coasting) * (1 - Math.exp(-dt / 0.24));
        grade += (slope - grade) * (1 - Math.exp(-dt / 0.42));
      }
      previous = now;
      const change = kph - coasting;
      const hill = Math.max(-0.56, Math.min(0.56, grade * 5)) * kph / (kph + 5);
      const load = Math.max(-1, Math.min(1, change / (10 + Math.abs(change)) + hill));
      const cruise = 840 + 520 * (1 - Math.exp(-kph / 12)) + 13.2 * kph;
      // Start at idle when setting off, at the selected speed when
      // listening mid-trip or resuming a paused scene.
      this.rate = (cruise + load * (load > 0 ? 260 : 50)) / 1800;
      this.initial = first ? (launch ? 840 / 1800 : this.rate) : 0;
      this.frequency = 292 + this.rate * 157 + load * 124;
      this.level = 0.18 + 0.026 * this.rate + load * 0.072;
    },
  };
}
