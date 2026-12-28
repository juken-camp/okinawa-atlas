// Loading another group of place names, or completing a distance calculation,
// can change a row's position while a finger is down. A click is dispatched
// after pointerup. Keep that button and the result array it addresses stable
// for the whole gesture, including WebKit's synthesized click.
type Gate = { held: boolean; waiting: Set<() => void> };
const gates = new WeakMap<Element, Gate>();
export function afterPress(input: HTMLInputElement) {
  const host = input.closest(".dialog-body") ?? input;
  let gate = gates.get(host);
  if (!gate) {
    gate = { held: false, waiting: new Set() };
    const state = gate;
    gates.set(host, state);
    host.addEventListener(
      "pointerdown",
      (event) => {
        if (state.held || !(event.target as Element).closest("button")) return;
        state.held = true;
        const { pointerId, pointerType } = event as PointerEvent;
        const ctl = new AbortController();
        const options = { capture: true, signal: ctl.signal };
        let timer = 0;
        function flush() {
          if (ctl.signal.aborted) return;
          window.clearTimeout(timer);
          ctl.abort();
          state.held = false;
          const callbacks = [...state.waiting];
          state.waiting.clear();
          if (host.isConnected) callbacks.forEach((f) => f());
        }
        function release(e: PointerEvent) {
          if (e.pointerId !== pointerId) return;
          timer = window.setTimeout(flush, pointerType === "touch" ? 350 : 0);
        }
        window.addEventListener("pointerup", release, options);
        window.addEventListener(
          "pointercancel",
          (e) => {
            if (e.pointerId === pointerId) flush();
          },
          options,
        );
        window.addEventListener(
          "click",
          () => window.setTimeout(flush, 0),
          options,
        );
        window.addEventListener("blur", flush, { signal: ctl.signal });
      },
      true,
    );
  }
  return (render: () => void) => {
    if (!host.isConnected) return;
    if (gate.held) gate.waiting.add(render);
    else render();
  };
}
