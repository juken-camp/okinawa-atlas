import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { requestGround } from "../drive/ground-source.ts";

function withGround(t, get, decode) {
  const old = globalThis.Image;
  t.after(() => {
    if (old === undefined) delete globalThis.Image;
    else globalThis.Image = old;
  });
  t.mock.method(globalThis, "fetch", get);
  const images = [];
  globalThis.Image = class {
    naturalWidth = 1024;
    naturalHeight = 1024;
    decode() {
      images.push(this.src);
      return decode(this);
    }
    removeAttribute(key) {
      images.push("remove:" + key);
    }
  };
  return images;
}

test("近傍の地図に合わせて航空色と土地被覆を先読みし、色のない区画は追加で取りに行かない", async (t) => {
  const calls = [];
  const frames = withGround(
    t,
    async (p) => {
      calls.push(p);
      return new Response(gzipSync(new Uint8Array([12, 90, 95])));
    },
    () => Promise.resolve(),
  );
  const a = requestGround("3504-1736", true);
  const b = requestGround("3505-1736", false);
  assert.deepEqual(calls, ["./land/3504-1736.bin", "./land/3505-1736.bin"]);
  assert.deepEqual(frames, ["./ground-colour/3504-1736.webp"]);
  assert.equal((await a.photo).naturalHeight, 1024);
  assert.deepEqual([...(await a.cover)], [12, 90, 95]);
  assert.equal(await b.photo, undefined);
  assert.deepEqual([...(await b.cover)], [12, 90, 95]);
  a.cancel();
  b.cancel();
  assert.equal(frames.length, 1);
});

test("先読み中に視点が移ったら通信を止め、遅れて届く古い画像を採用しない", async (t) => {
  let fetchSignal;
  const frames = withGround(
    t,
    async (_, { signal }) => {
      fetchSignal = signal;
      return new Response(gzipSync(new Uint8Array([80])));
    },
    async () => {},
  );
  const a = requestGround("3504-1736", true);
  a.cancel();
  a.cancel();
  assert.equal(fetchSignal.aborted, true);
  assert.equal(await a.photo, undefined);
  assert.equal(await a.cover, undefined);
  assert.deepEqual(frames, ["./ground-colour/3504-1736.webp", "remove:src"]);
});
test("破損画像、寸法違い、応答失敗でも地表の代替処理に戻る", async (t) => {
  let n = 0;
  withGround(
    t,
    async () =>
      n ? new Response("bad") : Promise.reject(new Error("offline")),
    async (img) => {
      if (n === 0) throw Error("bad image");
      img.naturalWidth = 256;
    },
  );
  for (; n < 2; n++) {
    const job = requestGround("3504-1736", true);
    assert.deepEqual(await Promise.all([job.cover, job.photo]), [
      undefined,
      undefined,
    ]);
  }
});
