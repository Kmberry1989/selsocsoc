import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
const src=await readFile(new URL('../assets/dialogue-player.js',import.meta.url),'utf8');
const sample=JSON.parse(await readFile(new URL('../assets/dialogue/gideon-plaza-preview.json',import.meta.url),'utf8'));
function setup() {
  const events=[];
  const makeElement=()=>({children:[],style:{},textContent:'',appendChild(el){this.children.push(el);},removeChild(el){this.children=this.children.filter(x=>x!==el)},get firstChild(){return this.children[0]},remove(){this.removed=true},addEventListener(n,fn){this[n]=fn}});
  const window={location:{search:''},addEventListener(){},removeEventListener(){},dispatchEvent(e){events.push(e);}};
  const sandbox={window,document:{createElement:makeElement,body:makeElement()},CustomEvent,URLSearchParams,console:{warn(){}},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){}};
  vm.runInNewContext(src,sandbox);
  return {player:window.__snugDialoguePlayer, events, body:sandbox.document.body};
}
test('canonical fixture from suite is accepted by actual game player and completes',()=>{
  const h=setup();assert.equal(h.player.validate(sample).length,0);assert.equal(h.player.play(sample),true);
  const overlay=h.body.children[0],panel=overlay.children[0],actions=panel.children[3];
  assert.equal(panel.children[2].textContent,"He's Mr. Mayor Mayor now!");
  actions.children[0].click();assert.equal(h.player.playing(),false);
  assert.equal(h.events.at(-1).detail.reason,'done');
});
test('duplicate or dangling branches are rejected before replacing a playing scene',()=>{
  const h=setup();h.player.play(sample);
  const corrupt=structuredClone(sample);corrupt.scenes[0].nodes[0].next='missing';
  assert.equal(h.player.play(corrupt),false);assert.equal(h.player.playing(),true);
  corrupt.scenes[0].nodes.push(corrupt.scenes[0].nodes[0]);
  assert.ok(h.player.validate(corrupt).some(x=>x.includes('duplicate')));
});
test('unsupported packs cannot displace active dialogue, legacy packs remain compatible',()=>{
  const {player}=setup();
  assert.equal(player.play(sample),true);
  for(const version of [0,2,null,'future']){
    assert.equal(player.play({...sample,version}),false);
    assert.equal(player.playing(),true);
  }
  for(const version of [1,'1']) assert.equal(player.validate({...sample,version}).length,0);
});
