import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { inspectGlb } from '../scripts/check-creator-glb.mjs';
function fixture(document) {
  const encoded = Buffer.from(JSON.stringify(document));
  const pad = (4 - encoded.length % 4) % 4;
  const b = Buffer.alloc(20 + encoded.length + pad, 0x20);
  b.writeUInt32LE(0x46546c67, 0); b.writeUInt32LE(2, 4); b.writeUInt32LE(b.length, 8);
  b.writeUInt32LE(encoded.length+pad, 12); b.writeUInt32LE(0x4e4f534a, 16); encoded.copy(b,20);
  return b;
}
const base = {asset:{version:'2.0'},accessors:[{type:'VEC3',count:6,min:[0,0,0],max:[1,2,1]}],meshes:[{primitives:[{attributes:{POSITION:0}}]}]};
test('checks triangle counts, budget, and local accessor bounds', () => {
  const result = inspectGlb(fixture(base));
  assert.deepEqual(result.errors, []); assert.equal(result.triangles, 2);
  const big = {...base,accessors:[{...base.accessors[0], count: 90000}]};
  assert.ok(inspectGlb(fixture(big)).warnings.some(w=>w.includes('25,000')));
});
test('rejects malformed container and external image references', () => {
  assert.ok(inspectGlb(Buffer.alloc(20)).errors.length);
  assert.ok(inspectGlb(fixture({...base,images:[{uri:'outside.png'}]})).errors.some(e=>e.includes('External')));
});
test('checks a shipped original game prop without changing it', async () => {
  const file = await readFile(new URL('../assets/environment-props/props/rock-cluster.glb', import.meta.url));
  const report = inspectGlb(file);
  assert.deepEqual(report.errors, []);
  assert.ok(report.triangles > 0);
});
