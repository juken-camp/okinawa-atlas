import test from "node:test";
import assert from "node:assert/strict";
import { compareSection, setTripPoint } from "../trip-pins.ts";
import { outingLeg } from "../stopover.ts";
import { carDeparture } from "../parking-legs.ts";
import { walkingPoint } from "../explore.ts";
import { meetingPlace } from "../meeting.ts";

const origin = meetingPlace("a01"), destination = meetingPlace("v02");
const via = {
  name: "駐車場", kind: "駐車場", lat: 26.206846, lon: 127.651852,
  carExit: { lat: 26.206837, lon: 127.651599 },
};

test("変更する地点と隣り合う区間だけを比較し、表示中のタブや駐車場の入出庫方向を混同しない", () => {
  for (const motor of [true, false]) {
    for (const transfer of [
      {}, { via }, { via, parkingBack: true }, { stop: via }, { stop: meetingPlace("r06") },
    ]) {
      for (const key of ["from", "to"]) {
        const p = { ...transfer, origin, destination, mode: "walk", motor };
        const original = { ...p };
        const section = compareSection(p, key);
        assert.deepEqual(p, original);
        assert.equal(section.reverse, key === "from");
        assert.equal(section.section, p.via ? "駐車場" : p.stop ? "立ち寄り先" : undefined);
        assert.equal(section.anchor, p.via ?? p.stop ?? (key === "from" ? destination : origin));
        const candidate = meetingPlace("r08");
        setTripPoint(p, key, candidate);
        assert.equal(section.motor, p.motor);
        const [a, b] = section.reverse ? [candidate, section.anchor] : [section.anchor, candidate];
        assert.deepEqual(outingLeg(p), {
          from: section.motor ? carDeparture(a) : walkingPoint(a),
          to: section.motor ? b : walkingPoint(b),
        });
      }
    }
  }
  assert.equal(compareSection({ origin, destination, stop: via }, "stop"), undefined);
});
