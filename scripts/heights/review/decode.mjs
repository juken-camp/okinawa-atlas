// Public GSI experimental_bvmap, z15, integer extent 4096.
// Read verified tiles using the manifest. Every output is kept in the run directory.
import {readFileSync, writeFileSync} from 'node:fs';
import {gzipSync, gunzipSync} from 'node:zlib';
import {VectorTile, classifyRings} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import files from './gsi-manifest.json' with {type: 'json'};

const counts = {};
const increment = (obj, key) => obj[key] = (obj[key] ?? 0) + 1;
for (const {file, url, tile, calibration} of files) {
  if (process.argv.includes('--naha') && !calibration) continue;
  let data = readFileSync(resolve(process.env.GSI_CACHE, file));
  if (data[0] === 0x1f && data[1] === 0x8b) data = gunzipSync(data);
  const layer = new VectorTile(new PbfReader(data)).layers.building;
  const out = [], types = {}, polyTypes = {}, orgs = {}, orders = {};
  assert.equal(url.split('/').slice(-2).join('-').slice(0, -4), tile);
  assert.ok(layer?.length, tile);
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i), code = feature.properties.ftCode;
    increment(types, code);
    increment(orgs, feature.properties.orgGILvl);
    increment(orders, feature.properties.lvOrder);
    if (feature.type !== 3) continue;
    increment(polyTypes, code);
    if (feature.extent !== 4096 || ![3101, 3102, 3103].includes(code)) continue;
    for (const rings of classifyRings(feature.loadGeometry())) {
      if (rings.length !== 1) continue;
      const ring = rings[0];
      const xs = ring.map(p => p.x), ys = ring.map(p => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs);
      const y0 = Math.min(...ys), y1 = Math.max(...ys);
      if (x0 <= -80 || x1 >= 4176 || y0 <= -80 || y1 >= 4176) continue;
      if (x0+x1 < 0 || x0+x1 >= 8192 || y0+y1 < 0 || y0+y1 >= 8192) continue;
      out.push([code, ring.flatMap(p => [p.x, p.y]), feature.properties.orgGILvl]);
    }
  }
  counts[tile] = {file, url, total: layer.length, types, polyTypes, orgs, orders, usable: out.length};
  writeFileSync(tile + '.json.gz', gzipSync(JSON.stringify(out), {level: 2}));
}
writeFileSync('records.json', JSON.stringify(counts, null, 1));
console.log('Decoded GSI z15 tiles', Object.keys(counts).length);
