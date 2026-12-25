// Registered control points only. Project back onto the sampled route so
// intersections are centred on the point rather than the first nearby vertex.
export function crossingDistance(m: number, controls: Map<number, number>) {
  let nearest = 20;
  for (const [slot, kind] of controls) {
    if (kind !== -2) continue;
    const diff = m - 2 * slot;
    if (Math.abs(diff) < Math.abs(nearest)) nearest = diff;
  }
  return nearest;
}

// Blue pedestrian crossing shield. Illustration, never regulatory guidance.
export function pedestrianPanel() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  ctx.beginPath();
  ctx.moveTo(96, 4);
  ctx.lineTo(187, 94);
  ctx.lineTo(187, 187);
  ctx.lineTo(5, 187);
  ctx.lineTo(5, 94);
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.lineWidth = 7;
  ctx.strokeStyle = "white";
  ctx.fillStyle = "#1257a0";
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "white";
  ctx.strokeStyle = "white";
  ctx.beginPath();
  ctx.arc(94, 56, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 11;
  ctx.lineCap = "round";
  for (const line of [
    [55, 104, 80, 87, 92, 75, 114, 99, 136, 103],
    [93, 79, 101, 109, 76, 140],
    [98, 107, 125, 121, 143, 144],
  ]) {
    ctx.beginPath();
    for (let i = 0; i < line.length; i += 2) ctx.lineTo(line[i], line[i + 1]);
    ctx.stroke();
  }
  for (let i = 0; i < 5; i++) ctx.fillRect(25 + i * 30, 154, 21, 14);
  return canvas;
}
