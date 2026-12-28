import { skyExposure, type RoofSamples } from "./sky-exposure.ts";

// A maximum of one request and one replacement can be in flight. Never
// block camera motion or input for an irradiance update.
self.onmessage = ({ data }: { data: RoofSamples }) => {
  const { origin, sitesUsed } = data;
  const bytes = skyExposure(data);
  self.postMessage({ origin, sitesUsed, bytes }, { transfer: [bytes.buffer] });
};
