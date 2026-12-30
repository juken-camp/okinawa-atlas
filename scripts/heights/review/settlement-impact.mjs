// Optional check for the baseline Atlas snapshot. Newer decoders may deliberately
// differ from this reference, in which case only the original version is accepted.
import {readFileSync, writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const file = name => resolve(process.env.ATLAS_ROOT, name);
const {readSettlement} = await import(pathToFileURL(file('drive/settlements.ts')));
const index = JSON.parse(readFileSync(file('drive/settlements.json'), 'utf8'));
const models = JSON.parse(readFileSync('deployment-table.json', 'utf8')).table;
const groups = {}, stats = {};

for (const [key, n] of Object.entries(index)) {
  const raw = gunzipSync(readFileSync(file('public/settlements/' + key + '.bin')));
  const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const records = readSettlement(buffer, key, n, (ring, front, code) => {
    let twice = 0;
    for (let i = 1, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      twice += ring[i] * ring[j+1] - ring[i+1] * ring[j];
    }
    const area = Math.abs(twice) * .5 * (69/128) ** 2;
    assert.ok(area >= 17 && area <= 2400);
    const b3 = +(area >= 85) + +(area >= 305);
    const b5 = b3 + +(area >= 155) + +(area >= 650);
    const mapped = ring[0];
    const proposed = models['5_' + code]?.bands[b5].height ?? mapped;
    assert.ok(Math.abs(mapped - (b3+1) * 3.3) < .001);
    const bucket = groups[code] ??= {
      total: 0, levels: [0,0,0], bands: [0,0,0,0,0], base: 0, proposed: 0
    };
    bucket.total++;
    bucket.levels[b3]++;
    bucket.bands[b5]++;
    bucket.base += mapped;
    bucket.proposed += proposed;
    const row = stats[key] ??= {};
    row[code] = (row[code] ?? 0) + 1;
  });
  assert.equal(n, records.length);
}
for (const b of Object.values(groups)) {
  b.base = +(b.base / b.total).toFixed(3);
  b.proposed = +(b.proposed / b.total).toFixed(3);
}
writeFileSync('settlement-impact.json', JSON.stringify({groups, tiles: stats}, null, 1));
console.log('Baseline inventory', Object.keys(stats).length, groups);
