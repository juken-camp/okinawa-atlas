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

// On a paused jump, a route may have selected a different neighbourhood.
// Keep the last complete colour buffer briefly, rather than submitting the
// same expensive still for each partially built tile. One deadline for the
// entire burst, even when input or unrelated textures keep invalidating it.
export function seekPreview() {
  let queued = false,
    deadline = 0;
  return {
    queue() {
      queued = true;
    },
    reset() {
      queued = false;
      deadline = 0;
    },
    wait(now: number, pending: boolean, maxMs: number) {
      if (!queued || !pending) return 0;
      deadline ||= now + maxMs;
      return Math.max(0, deadline - now);
    },
  };
}

// A completed draw may still sit in the compositor for several seconds on
// a CPU renderer. Poll the fence without a readback. On accelerated devices
// keep the fast path free of syncs until motion has exceeded its budget.
export function frameQueue(
  gl: WebGL2RenderingContext | undefined,
  software: boolean,
) {
  let since = 0;
  let fence: WebGLSync | null = null;
  const release = () => {
    if (fence) gl?.deleteSync(fence);
    fence = null;
  };
  return {
    available(now: number) {
      if (!gl || !fence) return true;
      if (
        gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED &&
        now - since < (software ? 22500 : 900)
      ) return false;
      // WAIT_FAILED or a lost fence must not block the player indefinitely.
      release();
      return true;
    },
    submitted(now: number, constrainedMotion: boolean) {
      if (!gl || (!software && !constrainedMotion)) return;
      since = now;
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    },
    release,
  };
}

// The fixed fallback may expire mid-decode on a busy device. Extend only
// when actual resources or new map tiles finish. Idle requests still get
// the old twelve seconds, and neither redraws nor retries can trap a user.
export function departureWait() {
  let first = -1, until = 0, revision = -1, count = 0, ground = false;
  let hidden = -1, released = false;
  return {
    reset() {
      hidden = first = -1;
      released = false;
    },
    hide(now: number) {
      if (first >= 0 && hidden < 0) hidden = now;
    },
    wait(now: number, settled: boolean, completed: number, tiles: number, ready: boolean) {
      if (settled || released) {
        released = true;
        return 0;
      }
      if (hidden >= 0) {
        const away = Math.max(0, now - hidden);
        first += away;
        until += away;
        hidden = -1;
      }
      if (first < 0) {
        first = now;
        until = first + 12_000;
        revision = completed;
        count = tiles;
        ground = ready;
      } else if (completed > revision || tiles > count || (ready && !ground)) {
        // Allow slow assembly but leave margin under the visible-time
        // watchdog for the next animation frame and shader compilation.
        until = Math.max(until, Math.min(first + 74_000, now + 6400));
        revision = Math.max(revision, completed);
        count = Math.max(count, tiles);
        ground ||= ready;
      }
      if (now >= until) released = true;
      return Math.max(0, until - now);
    },
  };
}
