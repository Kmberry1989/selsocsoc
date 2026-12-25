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
const base = {asset:{version:'2.0'},accessors:[{type:'VEC3',componentType:5126,count:6,min:[0,0,0],max:[1,2,1]}],meshes:[{primitives:[{attributes:{POSITION:0}}]}]};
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
test('real easel rejects bad vertices, index values and oversized accessors', async () => {
  const original = await readFile(new URL('../assets/furniture/easel.glb', import.meta.url));
  assert.deepEqual(inspectGlb(original).errors, []);
  const end = 20 + original.readUInt32LE(12);
  const doc = JSON.parse(original.toString('utf8', 20, end));
  const first = doc.meshes[0].primitives[0];
  const vertex = doc.accessors[first.attributes.POSITION];
  const index = doc.accessors[first.indices];
  const offset = a => end + 8 + (doc.bufferViews[a.bufferView].byteOffset || 0) + (a.byteOffset || 0);
  const badVertex = Buffer.from(original);
  badVertex.writeFloatLE(NaN, offset(vertex));
  assert.match(inspectGlb(badVertex).errors.join(), /Non-finite/);
  const badIndex = Buffer.from(original);
  badIndex.writeUInt32LE(vertex.count, offset(index));
  assert.match(inspectGlb(badIndex).errors.join(), /Mesh index/);
  vertex.bufferView = 9999;
  assert.match(inspectGlb(fixture(doc)).errors.join(), /missing bufferView/);
});
test('easel repair changes only the global indices into primitive-local indices', async () => {
  const source = await readFile(new URL('fixtures/easel-original.glb', import.meta.url));
  const runtime = await readFile(new URL('../assets/furniture/easel.glb', import.meta.url));
  assert.match(inspectGlb(source).errors.join(), /Mesh index/);
  const end = 20 + source.readUInt32LE(12);
  const doc = JSON.parse(source.toString('utf8',20,end));
  let base = 0;
  for (const prim of doc.meshes[0].primitives) {
    const index = doc.accessors[prim.indices];
    const start = end + 8 + doc.bufferViews[index.bufferView].byteOffset;
    for (let i = start; i < start + 4 * index.count; i += 4) {
      source.writeUInt32LE(source.readUInt32LE(i) - base, i);
    }
    base += doc.accessors[prim.attributes.POSITION].count;
  }
  assert.deepEqual(runtime,source);
  assert.equal(inspectGlb(runtime).triangles,84);
});
