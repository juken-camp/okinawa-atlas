import { districtHaze } from "./district-haze.ts";
import { lowWindows } from "./window-wash.ts";
import { rollingSky } from "./sky-exposure.ts";
import { porchLights, type LightingSamples } from "./porch-light.ts";

const skyExposure = rollingSky();
// A maximum of one request and one replacement can be in flight. Never
// block camera motion or input for an irradiance update.
self.onmessage = ({ data }: { data: LightingSamples }) => {
  const { origin, sitesUsed } = data;
  const lamps = data.windows ? lowWindows(data.windows) : [];
  const sky = skyExposure(data);
  const doors = data.doors.concat(lamps);
  const haze = data.windows
    ? districtHaze(origin.x, origin.z, doors)
    : undefined;
  const bytes = data.windows ? porchLights({ ...data, doors }, sky) : sky;
  self.postMessage(
    { origin, sitesUsed, bytes, lamps: lamps.length, haze },
    { transfer: [bytes.buffer] },
  );
};
