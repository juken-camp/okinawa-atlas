// Adapt the moving framebuffer to observed cadence, with a separate
// stationary budget so inspecting a paused street always restores detail.
// Use integer rungs: a fractional change every frame reallocates the GL
// buffers and defeats the purpose, particularly on mobile Safari.
const factors = [1, 0.87, 0.75, 0.64] as const;

export function frameBudget(software: boolean, compact: boolean) {
  const movingBudget = software ? 212000 : compact ? 810000 : 1250000;
  const stillBudget = software ? 550000 : compact ? 1320000 : 2450000;
  let level = 0,
    last = 0,
    slow = 0,
    fast = 0,
    deadline = 0;
  let w = 0,
    h = 0,
    fastMs = 0;
  const reset = () => {
    fast = slow = last = fastMs = 0;
  };
  return {
    get level() {
      return level;
    },
    reset,
    ratio(
      now: number,
      width: number,
      height: number,
      dpr: number,
      moving: boolean,
    ) {
      // A rotation, a pause or returning from the background is not a frame.
      if (w !== width || h !== height || !moving) {
        reset();
        w = width;
        h = height;
      }
      if (moving) {
        const dt = now - last;
        if (last > 0 && dt > 0 && now >= deadline) {
          if (dt > 42) {
            slow += dt > 78 ? 2 : 1;
            fast = fastMs = 0;
          } else if (dt < 26) {
            fast++;
            fastMs += dt;
            slow = Math.max(0, slow - 1);
          } else {
            slow = Math.max(0, slow - 1);
            fast = fastMs = 0;
          }
          // Downshift quickly. Only return to the next resolution when
          // there has been sustained headroom for at least 1.25 seconds.
          if (level < factors.length - 1 && slow >= 6) {
            level++;
            deadline = now + 350;
            reset();
          } else if (level > 0 && fast >= 40 && fastMs >= 1250) {
            level--;
            deadline = now + 800;
            reset();
          }
        }
        last = now;
      }
      const limit = moving ? movingBudget : stillBudget;
      const ratio = Math.min(dpr, 2, Math.sqrt(limit / (width * height)));
      return ratio * (moving ? factors[level] : 1);
    },
  };
}
