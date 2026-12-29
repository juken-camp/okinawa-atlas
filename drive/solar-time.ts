import { getPosition, getTimes } from "suncalc";

export interface Locality {
  lat: number;
  lon: number;
}

// A date chosen in the UI is always an Okinawan civil date. Avoid both the
// browser's time zone and historical summer-time transitions outside Japan.
const minute = 60_000;
const jst = 540;
export const clockParts = (instant: number) => {
  const text = new Date(instant + jst * minute).toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
};
export function localInstant(date: string, time: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^[0-2]\d:[0-5]\d$/.test(time))
    return;
  const ms = Date.parse(`${date}T${time}:00+09:00`);
  if (!Number.isFinite(ms)) return;
  const x = clockParts(ms);
  // Date.parse normalises 24:00 and 31 February on some engines.
  if (x.date === date && x.time === time) return ms;
}
export const minuteOfDay = (hhmm: string) =>
  Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
export const hhmm = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");

export function solarDay(when: number, { lat, lon }: Locality) {
  // Sea-level, unobstructed horizon, not the viewer's eye height or a
  // particular building. The almanac uses the upper limb of the sun.
  const t = getTimes(new Date(when), lat, lon, 0, jst);
  const text = (d: Date | null) =>
    d ? clockParts(Math.round(+d / minute) * minute).time : undefined;
  return {
    rise: text(t.sunrise),
    noon: text(t.solarNoon),
    set: text(t.sunset),
  };
}

const rad = Math.PI / 180;
const smooth = (lo: number, hi: number, a: number) => {
  const u = Math.min(1, Math.max(0, (a - lo) / (hi - lo)));
  return u * u * (3 - 2 * u);
};

// Relative optical air mass of a low sun at sea level (Kasten & Young,
// Applied Optics 28, 4735, 1989). The formula expects apparent altitude.
// Below the horizon the sun is hidden. The upper atmosphere fades separately.
export function sunTransmission(altitude: number) {
  const elevation = Math.min(90, Math.max(0, altitude));
  const path = Math.max(
    1,
    1 /
      (Math.sin(rad * elevation) + 0.50572 * (elevation + 6.07995) ** -1.6364),
  );
  // Effective optical depths relative to red. The three broad display
  // channels, marine haze and eye adaptation are approximations, not a
  // local weather, aerosol or UV measurement.
  const green = Math.exp(-0.038 * (path - 1));
  const blue = Math.exp(-0.112 * (path - 1));
  const cloudLight = smooth(-6.4, -0.8, altitude);
  return { path, green, blue, cloudLight };
}

// East is +x, north is -z, elevation is +y. The solar direction is distinct
// from the artistic light and sky approximations below the horizon.
export function skyPosition(when: number, { lat, lon }: Locality) {
  const { azimuth, altitude } = getPosition(new Date(when), lat, lon);
  const horizontal = Math.cos(altitude * rad);
  const x = Math.sin(azimuth * rad) * horizontal;
  const y = Math.sin(altitude * rad);
  const z = -Math.cos(azimuth * rad) * horizontal;
  // Keep a blue civil twilight after the upper limb has disappeared.
  // Window and street lighting comes on before the sky goes dark.
  const dark = 1 - smooth(-8, 1.8, altitude);
  const warm = 1 - smooth(5, 24, altitude);
  const disk = smooth(-0.65, 0.38, altitude);
  const key = smooth(-0.32, 7.8, altitude);
  const fill = smooth(-6.3, 3, altitude);
  const rooms = 1 - smooth(-5.9, 11, altitude);
  return {
    azimuth,
    altitude,
    x,
    y,
    z,
    dark,
    warm,
    disk,
    key,
    fill,
    rooms,
    beam: sunTransmission(altitude),
  };
}
export type SolarSample = ReturnType<typeof skyPosition>;

// Keep the chosen local time attached to a point on the route. Simulated
// time, not rendering rate or the time a tab spends asleep, moves the sun.
export function solarTimeline() {
  let start: number | undefined;
  let sample: SolarSample | undefined;
  let checkedAt = 0,
    lastLat = 0,
    lastLon = 0;
  return {
    get start() {
      return start;
    },
    anchor(instant: number | undefined, elapsed: number) {
      start = instant === undefined ? undefined : instant - elapsed * 1000;
      sample = undefined;
    },
    read(elapsed: number) {
      return start === undefined ? undefined : start + elapsed * 1000;
    },
    position(elapsed: number, at: Locality) {
      if (start === undefined) return;
      const instant = start + elapsed * 1000;
      // Reuse one sample between small moves. At the equator two seconds
      // move the sun at most 0.0084°, far less than the diameter of its disc.
      if (
        !sample ||
        Math.abs(instant - checkedAt) >= 2000 ||
        Math.abs(at.lat - lastLat) + Math.abs(at.lon - lastLon) > 0.0008
      ) {
        sample = skyPosition(instant, at);
        checkedAt = instant;
        lastLat = at.lat;
        lastLon = at.lon;
      }
      return sample;
    },
  };
}
