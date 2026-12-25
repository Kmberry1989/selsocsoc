import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import * as THREE from '../assets/vendor/three/three.module.js';
import * as contract from '../assets/world/layout-contract.mjs';

const defaults = JSON.parse(await readFile(new URL('../assets/world/default-layout.json', import.meta.url), 'utf8'));
const actualOverride = JSON.parse(await readFile(new URL('../assets/world/layout.json', import.meta.url), 'utf8'));
const pack = (objects, layers = {}) => ({ format: contract.FORMAT, version: 1, units: 'meters', objects, ...layers });
const cottage = defaults.objects.find((o) => o.id === 'cottage-plaza-sw');
const neighbor = defaults.objects.find((o) => o.id === 'cottage-plaza-se');
const easel = defaults.objects.find((o) => o.id === 'easel-plaza-01');

test('both shipped world layouts satisfy the same import contract', () => {
  assert.deepEqual(contract.layoutIssues(defaults), []);
  assert.deepEqual(contract.layoutIssues(actualOverride), []);
  assert.equal(defaults.objects.length, 199);
  const easels = defaults.objects.filter((o) => o.props.source === 'prop-easel');
  assert.equal(easels.length, 3);
  assert.ok(easels.every((o) => o.y === 0));
});
test('a missing height, null, blanks, booleans, and duplicate IDs are rejected', () => {
  for (const value of [undefined, null, '', ' ', false, 'NaN']) {
    assert.ok(contract.layoutIssues(pack([{ ...cottage, y: value }])).some((s) => s.includes('invalid y')));
  }
  assert.ok(contract.layoutIssues(pack([cottage, cottage])).some((s) => s.includes('duplicate id')));
});
test('one moved cottage keeps the neighbor, unknown IDs and properties safe', () => {
  const merged = contract.mergeLayout(defaults, pack([{ ...cottage, x: cottage.x + 1, props: {} }, { ...cottage, id: 'new-test-only' }]));
  assert.equal(merged.effective.length, defaults.objects.length);
  assert.equal(merged.effective.find((o) => o.id === cottage.id).x, -7.6);
  assert.deepEqual(merged.effective.find((o) => o.id === neighbor.id), contract.normalize(neighbor));
  assert.deepEqual(merged.ignoredIds, ['new-test-only']);
  assert.equal(merged.effective.find((o) => o.id === cottage.id).props.source, 'base-cottage');
});
test('invalid override uses defaults and exposes errors', () => {
  const merged = contract.mergeLayout(defaults, pack([cottage, cottage]));
  assert.equal(merged.source, 'defaults');
  assert.deepEqual(merged.effective, merged.defaults);
  assert.equal(merged.overrideIssues.length, 1);
  assert.ok(contract.mergeLayout(defaults, null).overrideIssues.length);
});
test('layers keep valid data and reject malformed entries', () => {
  const data = pack([], {
    biomePaint: [{ x: 2, z: 3, radius: 4, biome: 'Clover Commons' }, { x: null, z: 3, radius: 4, biome: 'Clover Commons' }],
    npcPaths: [{ id: 'p', npc: 'Tilly Turner', waypoints: [{x: 0,z:0},{x: 1,z:1}] }],
    triggerZones: [{ id:'z', shape:'rect', x:0,z:0,width:-2,depth:2,event:'sound' }, { id:'z2',shape:'circle',x:0,z:0,radius:2,event:'sound',config:[] }]
  });
  const layers = contract.mergeLayout(defaults, data).layers;
  assert.equal(layers.biomePaint.length, 1);
  assert.equal(layers.npcPaths.length, 1);
  assert.equal(layers.triggerZones.length, 1);
  assert.deepEqual(layers.triggerZones[0].config, {});
});
const source = await readFile(new URL('../assets/world-layout.js', import.meta.url), 'utf8');
async function loadScene(override) {
  const scene = new THREE.Scene();
  const buildCottage = (record) => {
    const g = new THREE.Group();
    g.position.set(record.x, record.y, record.z);
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 1, 2.4), new THREE.MeshBasicMaterial()));
    scene.add(g);
    return g;
  };
  const left = buildCottage(cottage);
  const right = buildCottage(neighbor);
  const timers = [];
  const events = [];
  const window = { __snugWorld: { scene, mode:'village' }, addEventListener() {}, dispatchEvent(e) { events.push(e); } };
  const harness = vm.createContext({
    THREE, contract, window, CustomEvent, console,
    fetch: async (path) => ({ ok: true, json: async () => path.includes('default-layout') ? defaults : override }),
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
  });
  // Only inject the real bundled modules into the VM instead of dynamic import;
  // every loader/scene behavior remains the actual production source.
  const injected = source.replace("Promise.all([import('./vendor/three/three.module.js'), import('./world/layout-contract.mjs')])", 'Promise.resolve([THREE, contract])');
  assert.notEqual(injected, source);
  await vm.runInContext(injected, harness);
  for (let i=0; i<15 && !window.__cylindricWorldLayout; i++) await new Promise((r) => setImmediate(r));
  assert.ok(window.__cylindricWorldLayout, 'world loader published diagnostics');
  timers.forEach((fn) => fn());
  return { window, scene, events, left, right };
}
test('actual game scene loader moves the exported cottage and places default easels at their absolute positions', async () => {
  const loaded = await loadScene(pack([{ ...cottage, x: cottage.x + 1 }]));
  const { scene, window, left, right } = loaded;
  assert.equal(left.position.x, -7.6);
  assert.equal(right.position.x, 8.6);
  assert.equal(scene.getObjectByName('Easel_'+easel.id).position.x, easel.x);
  assert.equal(scene.getObjectByName('Easel_'+easel.id).position.z, easel.z);
  assert.equal(scene.children.filter((o)=>o.name.startsWith('Easel_')).length, 3);
  assert.ok(window.__cylindricWorldLayout.appliedIds.includes(cottage.id));
  assert.equal(window.__cylindricWorldLayout.overrideCount, 1);
});
test('actual game scene loader moves an overridden procedural easel without origin drift or duplicates', async () => {
  const { scene } = await loadScene(pack([{...easel, x:12, y:0.1, z:9, rotY:45, scale:2}]));
  const group = scene.getObjectByName('Easel_'+easel.id);
  assert.deepEqual(group.position.toArray(), [12, 0.1, 9]);
  assert.ok(Math.abs(group.rotation.y + Math.PI/4) < 1e-10);
  assert.deepEqual(group.scale.toArray(), [2,2,2]);
  assert.equal(scene.children.filter((o)=>o.name === group.name).length, 1);
});
test('new NPC name from the shared roster and the opt-in sample remain compatible', async () => {
  const roster = JSON.parse(await readFile(new URL('../assets/npc/manifest.json', import.meta.url),'utf8'));
  const names = roster.characters.map(c=>c.name);
  assert.ok(names.includes('Kyle'));
  const data = pack([], { npcPaths:[{id:'kyle-path',npc:'Kyle',waypoints:[{x:1,z:1},{x:2,z:2}]}] });
  assert.equal(contract.mergeLayout(defaults,data,{npcNames:names}).layers.npcPaths.length,1);
  const sample = JSON.parse(await readFile(new URL('../assets/world/examples/plaza-welcome.layout.json',import.meta.url),'utf8'));
  const merged = contract.mergeLayout(defaults,sample,{npcNames:names});
  assert.deepEqual(merged.overrideIssues,[]);
  assert.equal(merged.overridden.size,1);
  assert.equal(merged.layers.triggerZones.length,1);
  assert.equal(merged.layers.biomePaint.length,1);
});
