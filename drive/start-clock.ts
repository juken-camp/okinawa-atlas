// Track time the user could actually see the loading cover. The frame is
// suspended by WebKit on backgrounding. A wall-clock timer would discard
// a working journey as soon as the user returns from another app.
export function paintDeadline(idle = 100_000) {
  let phase = 0,
    left = idle,
    last: number | undefined;
  return {
    // Phase advances only for the three messages from this ride's frame.
    // A duplicate or late message must not keep a broken document alive.
    update(now: number, visible: boolean, step = 0) {
      if (step > phase && step <= 3) {
        phase = step;
        left = idle;
      } else if (last !== undefined) {
        left = Math.max(0, left - Math.max(0, now - last));
      }
      last = visible ? now : undefined;
      return visible ? left : undefined;
    },
  };
}

// A GPU upload or shader compile can block this tab's JS thread until
// after the timeout. Allow the matching paint message to run once the
// thread unblocks. An unresponsive player still has a finite deadline.
export function watchPaint(signal: AbortSignal, fail: () => void) {
  const limit = paintDeadline();
  let timer: number | undefined;
  let complete = false;
  function stop() {
    complete = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", change);
  }
  function change() {
    update(0);
  }
  function update(step: number) {
    if (complete || signal.aborted) return;
    if (step === 4) {
      stop();
      return;
    }
    clearTimeout(timer);
    const delay = limit.update(performance.now(), !document.hidden, step);
    if (delay === undefined) return;
    if (delay > 0) {
      timer = window.setTimeout(change, Math.ceil(delay));
      return;
    }
    timer = window.setTimeout(() => {
      if (!document.hidden && !complete && !signal.aborted) {
        stop();
        fail();
      }
    }, 2000);
  }
  if (signal.aborted) return update;
  document.addEventListener("visibilitychange", change);
  signal.addEventListener("abort", stop, { once: true });
  change();
  return update;
}
