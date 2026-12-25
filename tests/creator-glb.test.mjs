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
test('flags missing UV and texture buffer indices before Three tries to render them', async () => {
  const oak = await readFile(new URL('../assets/environment-props/trees/tree-oak.glb', import.meta.url));
  const errors = inspectGlb(oak).errors;
  assert.ok(errors.some(error => error.includes('bufferView 3')));
  assert.ok(errors.some(error => error.includes('bufferView 4')));
});
test('malformed collections and out-of-range views return diagnostics', () => {
  for (const doc of [null, {buffers: {}}, {meshes:[null]}, {images:[{uri:5}]}]) {
    assert.ok(inspectGlb(fixture(doc)).errors.length);
  }
  const report = inspectGlb(fixture({...base, buffers:[{byteLength:4, uri:'data:application/octet-stream;base64,AAAAAA=='}],
    bufferViews:[{buffer:0, byteOffset:1, byteLength:4}]}));
  assert.ok(report.errors.includes('Out-of-range bufferView 0'));
});
