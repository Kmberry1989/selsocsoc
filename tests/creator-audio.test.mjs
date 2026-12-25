import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
const source=await readFile(new URL('../assets/snug-audio.js',import.meta.url),'utf8');
const sync=source.slice(source.indexOf('  function syncMusic('),source.indexOf('  function playSynth('));
const sfx=source.slice(source.indexOf('  function playSfx('),source.indexOf('  function updateToggles('));
function harness({current='home',files={'plaza':'plaza.wav'},reject=new Set()}={}) {
  const played=[], frames=[];let synthCount=0;
  class Audio {
    constructor(src){this.src=src;this.dataset={};this.listeners={};this.paused=false;played.push(this);}
    addEventListener(n,fn){this.listeners[n]=fn;}
    play(){if(reject.has(this.src)) return Promise.reject(new Error('fixture load failure'));return Promise.resolve();}
    pause(){this.paused=true;} remove(){this.removed=true;}
  }
  const audioState={unlocked:true,musicEnabled:true,sfxEnabled:true,context:null,music:null};
  const sandbox={Audio,audioState,document:{body:{appendChild(){}}},musicContext:()=>current, byId:(_kind,id)=>files[id]||'',fadeOut:a=>a?.pause(),performance:{now:()=>0},requestAnimationFrame:fn=>frames.push(fn),normalize:s=>s,synthMethod:{},canonicalId:{},playSynth:()=>{synthCount++;}};
  vm.runInNewContext(sync+sfx+'globalThis.sync=syncMusic;globalThis.play=playSfx;',sandbox);
  return {sandbox,audioState,played,frames,get synthCount(){return synthCount;}};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('missing scene track falls back to existing plaza, with looping and fade volume',async()=>{
  const h=harness();h.sandbox.sync();await tick();assert.equal(h.played[0].src,'plaza.wav');assert.ok(h.played[0].loop);assert.equal(h.played[0].dataset.snugMusic,'plaza');
  h.frames.shift()(1800);assert.equal(h.played[0].volume,.18);
});
test('failed track loads one fallback and duplicate error cannot restart it',async()=>{
  const h=harness({files:{home:'home.wav',plaza:'plaza.wav'},reject:new Set(['home.wav'])});
  h.sandbox.sync();await tick();h.played[0].listeners.error();await tick();
  assert.deepEqual(h.played.map(a=>a.src),['home.wav','plaza.wav']);
  assert.equal(h.audioState.music,h.played[1]);
});
test('muted or replaced audio never restarts after stale failure',async()=>{
  const h=harness({files:{home:'home.wav',plaza:'plaza.wav'},reject:new Set(['home.wav'])});
  h.sandbox.sync();h.audioState.musicEnabled=false;h.audioState.music=null;await tick();assert.equal(h.played.length,1);
});
test('missing custom SFX invokes procedural fallback once even if play and error both fail',async()=>{
  const h=harness({files:{'ui-confirm':'bad.wav'},reject:new Set(['bad.wav'])});
  h.sandbox.play('ui-confirm');h.played[0].listeners.error();await tick();assert.equal(h.synthCount,1);
});
