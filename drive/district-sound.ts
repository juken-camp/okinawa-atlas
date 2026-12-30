import { Vector3, type Object3D } from "three";

// The district models are parented to a rotated and scaled group. Copy
// the positions actually used for drawing, in streetMixer's world metres.
// Reuse one slot per car across culling and changes in the rendering order.
type Passing = { x: number; y: number; z: number; id: number; speed: number };
export function districtSounds(parent: Object3D) {
  const passing: Passing[] = [], pool: Passing[] = [];
  const point = new Vector3();
  let station = 0, walking = false, routeSpeed = 0;
  return {
    passing,
    begin(s: number, onFoot: boolean, metresPerSecond: number) {
      station = s;
      walking = onFoot;
      routeSpeed = metresPerSecond;
      passing.length = 0;
      parent.updateWorldMatrix(true, false);
    },
    add(id: number, vehicle: Object3D, leading: boolean) {
      if (!vehicle.visible) return;
      // Differentiate the displayed station in kokusai.ts, in scene
      // seconds. Cars held in front of a paused driver do not move.
      const speed = !leading ? 24 / 3.6 : walking ? 7.4
        : routeSpeed * (1 + (5 / 49) * Math.cos(station / 49 + id));
      if (!(speed > 0)) return;
      point.copy(vehicle.position).applyMatrix4(parent.matrixWorld).multiplyScalar(69);
      const car = pool[id] ??= { id, x: 0, y: 0, z: 0, speed };
      car.x = point.x;
      car.y = point.y;
      car.z = point.z;
      car.speed = speed;
      passing.push(car);
    },
  };
}
