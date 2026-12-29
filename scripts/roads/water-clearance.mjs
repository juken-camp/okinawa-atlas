// Unlike a check that looks only for large gaps, include the decks
// that have already collapsed on to the sea. Probe the visible surface
// of each upper link, independent of any inferred height or material.
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { channelDecks } from "./bridge-shell.mjs";
import { shoreContact } from "./shore-contact.mjs";
import { beamFootings } from "./beam-feet.mjs";
const sites = {
  "shore-itoman-car": 405,
  "shore-tomigusuku-walk": 1205,
  "shore-itoman-walk": 456,
  "shore-tomigusuku-car": 1234,
  itoman: 919,
};
process.env.COURSES ??= Object.keys(sites).join(",");
for (const c of selected()) {
  const metres = Number(process.env.STATION ?? sites[c.id] ?? c.metres);
  await inspectCourse(
    { ...c, metres },
    (ctx) => {
      const m = ctx.t * ctx.length;
      const rows = channelDecks(ctx, m, 150, true);
      const open = shoreContact(ctx, ctx.t, 80).open.filter((r) => r[5] > 0.65);
      const feet = beamFootings(ctx, m);
      const peak = (key, fn) =>
        rows.length ? fn(...rows.map((r) => r[key])) : null;
      console.log(
        JSON.stringify({
          id: c.id,
          station: m,
          n: rows.length,
          floor: peak("y", Math.min),
          gap: peak("gap", Math.max),
          rail: rows.filter((r) => r.rise > 0.003).length,
          unsupported: open.length,
          piers: feet.length,
          footGap: feet.length ? Math.max(...feet.map((r) => r.peak)) : null,
          detail: process.env.DETAIL ? { rows, open, feet } : undefined,
        }),
      );
    },
    { trackArms: true },
  );
}
