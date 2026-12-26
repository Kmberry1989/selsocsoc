import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {layoutIssues, mergeLayout} from '../assets/world/layout-contract.mjs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const fixture = name => read(new URL('../docs/creator-qa/builder/'+name+'.json', import.meta.url));
const defaults = read(new URL('../assets/world/default-layout.json', import.meta.url));
function cottages(layout) {
  assert.deepEqual(layoutIssues(layout), []);
  const {effective} = mergeLayout(defaults,layout);
  assert.equal(effective.length,199);
  for (const [id,x] of [['cottage-plaza-sw',-7.6],['cottage-plaza-se',8.6]]) {
    const o = effective.find(item => item.id === id);
    assert.deepEqual([o.x,o.y,o.z],[x,0,-7.2]);
  }
}
cottages(fixture('partial'));
for (const key of ['format','version','units','duplicate','null','combined']) {
  const bad = fixture('reject-'+key);
  const result = mergeLayout(defaults,bad);
  assert.ok(result.overrideIssues.length,key);
  assert.deepEqual(result.effective,result.defaults);
}
const recipe = fixture('visibility.object');
function checkRecipe(data) {
  for (const key of ['format','version','asset']) assert.deepEqual(data[key],recipe[key]);
  assert.equal(data.parts.length,2);
  for (const expected of recipe.parts) {
    const actual = data.parts.find(p => p.name === expected.name);
    for (const key of ['type','visible','pos','rot','scale','color']) assert.deepEqual(actual[key],expected[key],expected.name+' '+key);
  }
}
checkRecipe(recipe);
assert.deepEqual(recipe.parts.map(p=>p.visible),[true,false]);
const [mode,...paths] = process.argv.slice(2);
if (mode === 'layout') {
  assert.ok(paths.length >= 2,'Supply the baseline and at least one subsequent export');
  const baseline = read(paths[0]);
  cottages(baseline);
  for (const path of paths.slice(1)) assert.deepEqual(read(path), baseline, path);
} else if (mode === 'recipe') {
  assert.equal(paths.length,1);
  checkRecipe(read(paths[0]));
} else assert.equal(mode,undefined);
console.log('PASS',mode || 'game contract and fixture sanity',...paths);
