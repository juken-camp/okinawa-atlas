// The gauge plane shares the dashboard's crop and scales with the windshield.
export function instruments(host: HTMLElement) {
  const dial = (cx: number, rpm: boolean) => {
    const ticks = Array.from({ length: 41 }, (_, i) => {
      const a = ((i * 6 - 120) * Math.PI) / 180;
      const x = (r: number) => Math.sin(a) * r,
        y = (r: number) => -Math.cos(a) * r;
      return `<path d="M${x(36)} ${y(36)}L${x(i % 5 ? 34 : 31)} ${y(i % 5 ? 34 : 31)}" stroke="${rpm && i >= 33 ? "#fe6859" : "#88ceff"}" stroke-width=".9"/>${i % 5 ? "" : `<text x="${x(26)}" y="${y(26) + 2}">${i * (rpm ? 0.2 : 4)}</text>`}`;
    }).join("");
    return `<g transform="translate(${cx} 139) scale(1 1.07)">
 <circle r="40" fill="url(#glass)" stroke="#6f818f" stroke-width="1"/>
 <circle r="37" stroke="#267bd7" stroke-width="1.4" fill="none"/>
 ${ticks}<text y="-13" font-size="4.4">${rpm ? "×1000 rpm" : "km/h"}</text>
 <g id="${rpm ? "tach" : "needle"}"><path d="M-1.5 3L0 -35L1.5 3Z" fill="#4caeff" stroke="#e6faff" stroke-width=".5"/></g>
 <circle r="4" fill="#222c3a" stroke="#516582"/>
 </g>`;
  };
  host.innerHTML = `<svg viewBox="0 0 600 220" preserveAspectRatio="none" width="100%" height="100%" fill="#e2f6ff" font-size="5.3" font-family="system-ui" text-anchor="middle" aria-hidden="true">
 <defs><radialGradient id="glass"><stop stop-color="#10243c"/><stop offset=".85" stop-color="#041023"/><stop offset="1" stop-color="#0e3668"/></radialGradient></defs>
 <path d="M275 98H326V176H275Z" fill="#050d18"/>
 ${dial(233, true)}${dial(369, false)}
 <text id="gear" x="300" y="113" font-size="9" fill="#79ddff"/>
 <text id="kmh" x="300" y="141" font-size="22" font-weight="bold"/>
 <text x="300" y="151" font-size="6">km/h</text>
 <text id="odo" x="300" y="168" font-size="6"/>
 </svg>`;
  const get = (id: string) => host.querySelector("#" + id)!;
  const gear = get("gear"),
    kmh = get("kmh"),
    needle = get("needle"),
    tach = get("tach"),
    odo = get("odo");
  return (v: number, m: number) => {
    gear.textContent = v > 0 ? "D" : "P";
    kmh.textContent = String(v);
    needle.setAttribute("transform", `rotate(${-120 + 1.5 * v})`);
    tach.setAttribute("transform", `rotate(${-96 + v * 0.7})`);
    odo.textContent = (m / 1000).toFixed(2) + " km";
  };
}

export function movable(panel: HTMLElement, handle: HTMLElement) {
  let at: { x: number; y: number } | undefined,
    moved = false;
  const parent = panel.parentElement!;
  function layout() {
    if (!panel.offsetWidth) return;
    const y = panel.offsetTop;
    const docked = y + panel.offsetHeight >= parent.clientHeight - 45;
    parent.style.setProperty(
      "--dock",
      (docked ? parent.clientHeight - y : 0) + "px",
    );
    parent.style.setProperty(
      "--hud-top",
      (y < 175 && parent.clientWidth < 960 ? y + panel.offsetHeight + 8 : 0) +
        "px",
    );
  }
  function set(x: number, y: number) {
    const top = parent.querySelector(".tripTop")!.getBoundingClientRect();
    const clamp = (p: number, limit: number) =>
      Math.max(4, Math.min(p, limit - 4));
    const maxY = parent.clientHeight - panel.offsetHeight;
    const left = Math.min(
      clamp(x, parent.clientWidth - panel.offsetWidth),
      parent.clientWidth - panel.offsetWidth,
    );
    const minY =
      left + panel.offsetWidth > top.left && left < top.right
        ? top.bottom + 4
        : 0;
    Object.assign(panel.style, {
      left: left + "px",
      top: clamp(Math.max(minY, y), maxY) + "px",
      bottom: "auto",
      transform: "none",
    });
    layout();
  }
  handle.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    const r = panel.getBoundingClientRect();
    at = { x: e.clientX - r.left, y: e.clientY - r.top };
    moved = false;
    handle.setPointerCapture(e.pointerId);
  };
  handle.onpointermove = (e) => {
    if (!at) return;
    const x = e.clientX - at.x,
      y = e.clientY - at.y;
    if (
      !moved &&
      Math.hypot(
        x - panel.getBoundingClientRect().left,
        y - panel.getBoundingClientRect().top,
      ) < 5
    )
      return;
    moved = true;
    set(x, y);
  };
  handle.onlostpointercapture = () => {
    at = undefined;
  };
  handle.onclick = (e) => {
    if (moved && e.detail) {
      moved = false;
      return;
    }
    const wide = parent.clientWidth > panel.offsetWidth * 1.7;
    const r = panel.getBoundingClientRect();
    if (wide)
      set(
        r.left < parent.clientWidth * 0.25
          ? parent.clientWidth - panel.offsetWidth - 12
          : 12,
        r.top,
      );
    else
      set(
        r.left,
        r.top > parent.clientHeight * 0.45
          ? 105
          : parent.clientHeight - panel.offsetHeight - 12,
      );
  };
  new ResizeObserver(() => {
    if (panel.style.top && panel.offsetWidth)
      set(
        parseFloat(panel.style.left),
        parent.style.getPropertyValue("--dock") !== "0px"
          ? parent.clientHeight - panel.offsetHeight - 8
          : parseFloat(panel.style.top),
      );
    layout();
  }).observe(panel);
  window.addEventListener("resize", () => {
    panel.removeAttribute("style");
    layout();
  });
}
