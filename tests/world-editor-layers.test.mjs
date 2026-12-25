import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import * as THREE from '../assets/vendor/three/three.module.js';

const source=await readFile(new URL('../assets/world-editor-layers.js', import.meta.url),'utf8');
function harness() {
  const scene=new THREE.Scene();
  const roster=new THREE.Group(); roster.name='CylindricalCityNPCs'; scene.add(roster);
  const npc=new THREE.Group(); npc.name='CityNPC_KyleBusker'; npc.userData={npcId:'kyle-busker',baseX:0,baseRotationY:0}; roster.add(npc);
  const player=new THREE.Group(); player.position.set(-5,0,-5);
  const events=[], callbacks=new Map(), frames=[];
  const window = {
    __cylindricWorldLayout:{
      biomePaint:[],
      npcPaths:[{id:'test-path',name:'fixture path',npc:'Kyle',waypoints:[{x:2,z:0},{x:3,z:1}],loop:true}],
      triggerZones:[{id:'test-zone',name:'fixture zone',shape:'circle',x:0,z:0,radius:1,event:'sound',config:{soundId:'ui-confirm'}}],
    },
    __snugWorld:{mode:'village',scene,player},
    __snugAudio:{playSfx(){ throw new Error('The layer must dispatch only one sound event'); }},
    addEventListener(name, cb){const list=callbacks.get(name)||[];list.push(cb);callbacks.set(name,list)},
    dispatchEvent(event){events.push(event);(callbacks.get(event.type)||[]).forEach(cb=>cb(event));},
    matchMedia(){return {matches:false}},
  };
  const sandbox={window,document:{readyState:'complete'},console,CustomEvent,requestAnimationFrame:fn=>frames.push(fn),setTimeout:()=>0};
  vm.runInNewContext(source,sandbox);
  function tick(now){const fn=frames.shift();assert.ok(fn);fn(now);}
  return {window,scene,npc,player,events,tick};
}
test('late layout boot binds existing roster and patrol updates resting animation coordinates', () => {
  const h=harness(); h.tick(200); h.tick(400);
  assert.ok(h.npc.position.x>0);
  assert.equal(h.npc.userData.baseX,h.npc.position.x);
  assert.equal(h.npc.userData.baseRotationY,h.npc.rotation.y);
  h.window.__snugWorld.mode='home';const before=h.npc.position.x;h.tick(600);
  assert.equal(h.npc.position.x,before);
});
test('one-shot zone entry emits exactly one sound event, only in village', () => {
  const h=harness();h.window.__snugWorld.mode='home';
  h.player.position.set(0,0,0);h.tick(200);
  assert.equal(h.events.filter(e=>e.type==='snug-sfx').length,0);
  h.window.__snugWorld.mode='village';h.tick(400);h.tick(600);
  h.player.position.set(2,0,0);h.tick(800);
  h.player.position.set(0,0,0);h.tick(1000);
  assert.equal(h.events.filter(e=>e.type==='snug-trigger-zone').length,1);
  assert.equal(h.events.filter(e=>e.type==='snug-sfx').length,1);
});
