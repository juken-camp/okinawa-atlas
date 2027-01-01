import test from "node:test";
import assert from "node:assert/strict";
import { officeCaption } from "../office-caption.ts";
import { namedDestination } from "../destination-names.ts";
import { placeNames } from "../route-view.ts";

test("確認した庁舎だけに公表住所の付近と表示し、地点の座標はそのまま", () => {
  for (const [name, caption] of [
    ["宮古島市役所", "宮古島市平良字西里1140付近（総合庁舎）"],
    ["浦添市役所", "浦添市安波茶1-1-1付近"],
    ["糸満市役所", "糸満市潮崎町1-1付近"],
    ["豊見城市役所", "豊見城市宜保1-1-1付近"],
    ["南城市役所", "南城市佐敷字新里1870付近"],
    ["今帰仁村役場", "今帰仁村字仲宗根219付近"],
    ["読谷村役場", "読谷村字座喜味2901-1付近"],
    ["北谷町役場", "北谷町桑江付近"],
    ["西原町役場", "西原町字与那城140-1付近"],
  ]) {
    const point = Object.freeze({ ...namedDestination(name) });
    assert.equal(officeCaption(point), caption);
    assert.ok(placeNames([point]).includes("<small>" + caption + "</small>"));
    for (const change of [
      { kind: "レンタサイクル" },
      { kind: "バス停" },
      { kind: "地番" },
      { kind: "ピン" },
      { name: name + "支所" },
      { lon: point.lon + 0.00001 },
    ]) {
      const other = { ...point, ...change };
      assert.equal(officeCaption(other), undefined);
      assert.ok(!placeNames([other]).includes(caption));
    }
  }
  assert.equal(officeCaption(namedDestination("石垣市役所")), undefined);
  assert.equal(officeCaption(namedDestination("那覇空港")), undefined);
});
