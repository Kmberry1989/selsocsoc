/* snug-cinematic-player-v1
 * Plays Cinematic Studio sequences (schema selsocsoc.cinematic.v1) in town.
 * A sequence JSON dropped into assets/cinematics/ plays with:
 *   window.__snugCinematicPlayer.playFile('<id>')
 * or by opening the game with ?cine=<id>.
 *
 * Playback runs in its own overlay scene (same pattern as the welcome
 * cinematic) so it never fights the town camera, the roster bob tick, or
 * player input: figures are roster-style (capsule body r 0.29, floating
 * coin head at 1.66, face circle 0.30, hands ±0.46, box feet, shoulder
 * disc; NPC painted face + wraparound outfit from the live NPC manifest,
 * player outfit from the outfit-textures manifest), poses are the
 * studio's poses, camera keys drive an overlay camera,
 * lighting keys scale the overlay lights, and dialogue lines show as
 * subtitles. Input locks during playback (Skip button + Esc end early)
 * unless playback.nonInteractive is false. Everything is guarded: a bad
 * file, a missing texture, or no WebGL ends with a warning, never a crash.
 */
(function () {
  'use strict';
  if (window.__snugCinematicPlayer) return;

  var DEFAULT_SKIN = 0xc99a56;
  var SPAWNS = {
    'stage-left': [-2.5, 0, 0.5], 'stage-right': [2.5, 0, 0.5],
    'center': [0, 0, 0], 'stage-center': [0, 0, 0]
  };
  var FRAME_FOV = { wide: 46, medium: 38, close: 30 };

  var threePromise = null;
  function getThree() {
    if (!threePromise) {
      threePromise = import(new URL('assets/vendor/three/three.module.js', document.baseURI).href)
        .catch(function () { return null; });
    }
    return threePromise;
  }

  var manifestPromise = null;
  function getManifest() {
    if (!manifestPromise) {
      manifestPromise = fetch(new URL('assets/npc/manifest.json', document.baseURI).href)
        .then(function (r) { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); })
        .catch(function () { return null; });
    }
    return manifestPromise;
  }

  // Player outfit manifest (assets/outfit-textures/manifest.json). Roster
  // unification 2026-10-27: the player figure now wears a real outfit
  // instead of the blue-grey fallback. Default is the studio's intended
  // harvest tunic; a sequence may override via actor.outfitId or
  // actor.outfit (id or path).
  var outfitManifestPromise = null;
  function getOutfitManifest() {
    if (!outfitManifestPromise) {
      outfitManifestPromise = fetch(new URL('assets/outfit-textures/manifest.json', document.baseURI).href)
        .then(function (r) { if (!r.ok) throw new Error('outfit manifest ' + r.status); return r.json(); })
        .catch(function () { return null; });
    }
    return outfitManifestPromise;
  }
  function resolvePlayerOutfit(spec, outfitManifest) {
    if (spec.outfit) {
      if (/\.png$/i.test(spec.outfit)) return spec.outfit;
      spec = Object.assign({}, spec, { outfitId: spec.outfit });
    }
    var list = (outfitManifest && outfitManifest.outfits) || [];
    var byId = null, i;
    for (i = 0; i < list.length; i++) if (list[i].id === spec.outfitId) byId = list[i];
    if (byId) return byId.path;
    for (i = 0; i < list.length; i++) if (list[i].id === 'outfit-harvest-tunic') return list[i].path;
    if (list.length) return list[0].path;
    return 'assets/outfit-textures/outfit-harvest-tunic-v2.png';
  }

  function toast(msg) {
    try {
      var el = document.createElement('div');
      el.textContent = msg;
      el.style.cssText = 'position:fixed;left:50%;bottom:84px;transform:translateX(-50%);background:rgba(20,20,20,.92);color:#fff;font:600 14px system-ui;padding:10px 16px;border-radius:12px;z-index:100000;max-width:88vw;text-align:center;';
      document.body.appendChild(el);
      setTimeout(function () { el.remove(); }, 3500);
    } catch (_) { /* ignore */ }
    try { console.warn('[cinematic-player]', msg); } catch (_) {}
  }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function smooth(x) { return x * x * (3 - 2 * x); }
  // Per-beat easing from the studio export (beats[].easing). The studio
  // writes its global easing select per beat: 'Smooth in / out',
  // 'Ease in', 'Ease out', or 'Linear' (canonical 'ease-in-out' etc.
  // also accepted). Missing/unknown values fall back to smooth, which
  // is exactly what the player did before, so old sequences play
  // unchanged. Pure timing math — no visual asset involved.
  function easeValue(easing, t) {
    var e = (easing === undefined || easing === null) ? '' : String(easing).toLowerCase();
    if (e.indexOf('linear') !== -1) return t;
    if (e.indexOf('smooth') !== -1) return smooth(t);
    var hasIn = e.indexOf('in') !== -1, hasOut = e.indexOf('out') !== -1;
    if (hasIn && hasOut) return smooth(t);
    if (hasOut) return 1 - (1 - t) * (1 - t);
    if (hasIn) return t * t;
    return smooth(t);
  }
  // Envelope: ramps a beat's pose in over 0.25s and out over its last 0.25s.
  function envelope(local, dur) {
    if (dur <= 0) return 1;
    var inn = clamp01(local / 0.25);
    var out = clamp01((dur - local) / 0.25);
    return Math.min(inn, out);
  }

  function wraparoundUVs(THREE, geo) {
    var src = geo.index ? geo.toNonIndexed() : geo.clone();
    var pos = src.getAttribute('position');
    var uv = new Float32Array(pos.count * 2);
    var minY = Infinity, maxY = -Infinity, i;
    for (i = 0; i < pos.count; i++) {
      minY = Math.min(minY, pos.getY(i));
      maxY = Math.max(maxY, pos.getY(i));
    }
    var h = Math.max(0.0001, maxY - minY);
    for (i = 0; i < pos.count; i++) {
      var theta = Math.atan2(pos.getX(i), pos.getZ(i));
      var u = 0.5 - theta / (Math.PI * 2);
      uv[i * 2] = ((u % 1) + 1) % 1;
      uv[i * 2 + 1] = (pos.getY(i) - minY) / h;
    }
    src.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    src.computeVertexNormals();
    return src;
  }

  function makeTexture(THREE, url) {
    return new Promise(function (res, rej) {
      new THREE.TextureLoader().load(url, function (t) {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        res(t);
      }, undefined, rej);
    });
  }

  // One roster-style figure: capsule body, floating coin head (1.66, as in
  // the game), painted face, hands, shoes. Returns part refs for poses.
  async function buildFigure(THREE, scene, spec, manifest) {
    var g = new THREE.Group();
    var skin = new THREE.MeshStandardMaterial({ color: DEFAULT_SKIN, roughness: 0.7 });
    var char = null;
    if (manifest && spec.id !== 'player') {
      char = (manifest.characters || []).find(function (c) { return c.id === spec.id; }) || null;
    }
    var outfitTex = null, faceTex = null;
    try {
      if (char && char.outfitUrl) {
        outfitTex = await makeTexture(THREE, new URL(char.outfitUrl, document.baseURI).href);
        outfitTex.wrapS = THREE.RepeatWrapping;
      } else if (spec.id === 'player') {
        // Roster unification: player wears a real outfit on the same
        // wraparound capsule. Blue-grey is now only the failure fallback.
        var om = await getOutfitManifest();
        var outfitPath = resolvePlayerOutfit(spec, om);
        outfitTex = await makeTexture(THREE, new URL(outfitPath, document.baseURI).href);
        outfitTex.wrapS = THREE.RepeatWrapping;
      }
    } catch (_) { outfitTex = null; }
    try {
      if (char && char.faceUrl) {
        faceTex = await makeTexture(THREE, new URL(char.faceUrl, document.baseURI).href);
      } else if (spec.id === 'player' && spec.faceUrl) {
        // A sequence (or future town handoff) may supply the player's
        // selfie face; it sits on the same 0.30 circle as NPC faces.
        // Without one, the face stays the plain skin circle below.
        faceTex = await makeTexture(THREE, new URL(spec.faceUrl, document.baseURI).href);
      }
    } catch (_) { faceTex = null; }

    var bodyMat = outfitTex
      ? new THREE.MeshStandardMaterial({ map: outfitTex, roughness: 0.85 })
      : new THREE.MeshStandardMaterial({ color: 0x4a6b8a, roughness: 0.85 });
    var bodyGeo = wraparoundUVs(THREE, new THREE.CapsuleGeometry(0.29, 0.54, 8, 20));
    var body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.66; body.castShadow = true; g.add(body);
    var shoulders = new THREE.Mesh(
      new THREE.CylinderGeometry(0.27, 0.27, 0.045, 22), bodyMat);
    shoulders.rotation.x = Math.PI / 2; shoulders.position.y = 0.97; g.add(shoulders);

    var head = new THREE.Group();
    head.position.y = 1.66; g.add(head);
    var coin = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.15, 32), skin);
    coin.rotation.x = Math.PI / 2; coin.castShadow = true; head.add(coin);
    var faceMat = faceTex
      ? new THREE.MeshBasicMaterial({ map: faceTex, transparent: true })
      : new THREE.MeshBasicMaterial({ color: DEFAULT_SKIN });
    var face = new THREE.Mesh(new THREE.CircleGeometry(0.30, 40), faceMat);
    face.position.z = 0.083; head.add(face);
    var living = addLivingFace(THREE, head, spec.id);

    function hand(side) {
      var h = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), skin);
      h.position.set(0.46 * side, 0.68, 0); h.castShadow = true; g.add(h); return h;
    }
    function shoe(side) {
      var s = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.14, 0.42),
        new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.9 }));
      s.position.set(0.19 * side, 0.15, 0.045); g.add(s); return s;
    }
    var fig = {
      group: g, head: head, handL: hand(-1), handR: hand(1),
      shoeL: shoe(-1), shoeR: shoe(1),
      mouth: living ? living.mouth : null,
      lids: living ? living.lids : null,
      blink: { next: 0, start: 0 },
      base: { x: 0, y: 0, z: 0, rotY: 0 },
      home: null
    };
    fig.home = snapshot(fig);
    scene.add(g);
    return fig;
  }

  // Living faces, matching the game roster + the studio: a canvas smile
  // on every actor, skin-colored blink lids over the 13 NPCs' measured
  // eye spots. Eye fractions measured from the v2 face PNGs (same table
  // as npc-blinking.js); if a face PNG is ever redrawn, re-measure.
  var EYES = {
    'mayor-mayor': { l: [0.29, 0.55], r: [0.71, 0.545], w: 0.22, h: 0.105, skin: '#c88c5e' },
    'gideon': { l: [0.33, 0.42], r: [0.68, 0.42], w: 0.135, h: 0.065, skin: '#b27b59' },
    'lyla-lens': { l: [0.29, 0.47], r: [0.73, 0.45], w: 0.25, h: 0.10, skin: '#ca8d5f' },
    'chip-chance': { l: [0.32, 0.62], r: [0.68, 0.62], w: 0.14, h: 0.035, skin: '#cc9a6c' },
    'barnaby-bargain': { l: [0.28, 0.46], r: [0.71, 0.46], w: 0.22, h: 0.06, skin: '#c88c5c' },
    'pip-parade': { l: [0.31, 0.435], r: [0.69, 0.43], w: 0.18, h: 0.07, skin: '#ca8d5f' },
    'agnes-alley': { l: [0.29, 0.53], r: [0.70, 0.53], w: 0.22, h: 0.11, skin: '#ca8d5f' },
    'dottie-daly': { l: [0.30, 0.51], r: [0.70, 0.51], w: 0.19, h: 0.03, skin: '#daa576' },
    'peggy-plank': { l: [0.28, 0.40], r: [0.72, 0.40], w: 0.245, h: 0.09, skin: '#ca8d5f' },
    'mr-buck-coinsworth': { l: [0.30, 0.46], r: [0.72, 0.46], w: 0.22, h: 0.05, skin: '#c68a5d' },
    'fern-bramble': { l: [0.28, 0.46], r: [0.71, 0.46], w: 0.20, h: 0.04, skin: '#ce986f' },
    'stanley-stamp': { l: [0.29, 0.445], r: [0.70, 0.44], w: 0.195, h: 0.10, skin: '#d29567' },
    'bobby-gill': { l: [0.29, 0.43], r: [0.71, 0.43], w: 0.19, h: 0.07, skin: '#be815a' }
  };

  function addLivingFace(THREE, head, npcId) {
    var out = { mouth: null, lids: null };
    try {
      var canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 128;
      var ctx = canvas.getContext('2d');
      ctx.strokeStyle = '#3a1214'; ctx.lineWidth = 14; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(64, 44);
      ctx.quadraticCurveTo(128, 108, 192, 44); ctx.stroke();
      var tex = new THREE.CanvasTexture(canvas);
      if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
      var mouth = new THREE.Mesh(
        new THREE.PlaneGeometry(0.26, 0.13),
        new THREE.MeshStandardMaterial({
          map: tex, transparent: true, depthWrite: false,
          alphaTest: 0.02, roughness: 0.92, color: '#ffffff'
        }));
      mouth.position.set(0, -0.135, 0.10);
      mouth.renderOrder = 13;
      mouth.frustumCulled = false;
      head.add(mouth);
      out.mouth = mouth;
      var spec = EYES[npcId];
      if (spec) {
        var lidW = spec.w * 0.60 * 1.3;
        var lidH = Math.max(spec.h * 0.60 * 1.8, 0.05);
        var mat = new THREE.MeshStandardMaterial({ color: spec.skin, roughness: 1 });
        out.lids = ['l', 'r'].map(function (key) {
          var fx = spec[key][0], fy = spec[key][1];
          var lid = new THREE.Mesh(new THREE.PlaneGeometry(lidW, lidH), mat);
          lid.position.set((2 * fx - 1) * 0.30, (1 - 2 * fy) * 0.30, 0.095);
          lid.visible = false;
          head.add(lid);
          return lid;
        });
      }
    } catch (e) {
      console.warn('[cinematic-player] living face failed for', npcId, e);
    }
    return out;
  }

  function updateLivingFace(fig, t, now, reducedMotion) {
    if (reducedMotion) return;
    if (fig.mouth) {
      var s = 1 + Math.sin(t * 2.2) * 0.03;
      fig.mouth.scale.set(s, s, 1);
    }
    if (fig.lids) {
      var b = fig.blink;
      if (!b.next) b.next = now + 1500 + Math.random() * 4000;
      if (!b.start && now >= b.next) b.start = now;
      if (b.start) {
        var e = now - b.start, o = 0;
        if (e < 60) o = e / 60;
        else if (e < 150) o = 1;
        else if (e < 210) o = 1 - (e - 150) / 60;
        else { o = 0; b.start = 0; b.next = now + 2500 + Math.random() * 4000; }
        var show = o > 0;
        fig.lids.forEach(function (lid) {
          lid.visible = show;
          if (show) lid.scale.set(1, Math.max(o, 0.02), 1);
        });
      }
    }
  }

  function snapshot(fig) {
    return {
      groupX: fig.group.position.x, groupY: fig.group.position.y, groupZ: fig.group.position.z,
      groupRX: fig.group.rotation.x, groupRY: fig.group.rotation.y, groupRZ: fig.group.rotation.z,
      headRX: fig.head.rotation.x, headRY: fig.head.rotation.y, headRZ: fig.head.rotation.z,
      handLX: fig.handL.position.x, handLY: fig.handL.position.y, handLZ: fig.handL.position.z,
      handLRX: fig.handL.rotation.x, handLRY: fig.handL.rotation.y, handLRZ: fig.handL.rotation.z,
      handRX: fig.handR.position.x, handRY: fig.handR.position.y, handRZ: fig.handR.position.z,
      handRRX: fig.handR.rotation.x, handRRY: fig.handR.rotation.y, handRRZ: fig.handR.rotation.z
    };
  }

  function resetPose(fig) {
    var h = fig.home, g = fig.group;
    g.position.set(h.groupX, h.groupY, h.groupZ);
    g.rotation.set(h.groupRX, h.groupRY, h.groupRZ);
    fig.head.rotation.set(h.headRX, h.headRY, h.headRZ);
    fig.handL.position.set(h.handLX, h.handLY, h.handLZ);
    fig.handL.rotation.set(h.handLRX, h.handLRY, h.handLRZ);
    fig.handR.position.set(h.handRX, h.handRY, h.handRZ);
    fig.handR.rotation.set(h.handRRX, h.handRRY, h.handRRZ);
  }

  // Pose offsets. t is seconds into the beat (for oscillations), env is the
  // beat envelope (0..1). All offsets add on top of the base pose.
  function applyPose(fig, pose, t, env, base) {
    var g = fig.group;
    switch (pose) {
      case 'bow':
        g.rotation.x = 0.30 * env;
        fig.head.rotation.x = 0.45 * env;
        break;
      case 'wave':
        fig.handR.position.y = 0.68 + 0.38 * env;
        fig.handR.rotation.z = (-0.5 + Math.sin(t * 10) * 0.5) * env;
        break;
      case 'cheer':
        g.position.y = Math.abs(Math.sin(t * 6)) * 0.25 * env;
        fig.handL.position.y = 0.68 + 0.32 * env; fig.handL.rotation.z = 0.9 * env;
        fig.handR.position.y = 0.68 + 0.32 * env; fig.handR.rotation.z = -0.9 * env;
        break;
      case 'point':
        fig.handR.position.z = 0.38 * env;
        fig.handR.rotation.x = -1.2 * env;
        fig.head.rotation.y = 0.25 * env;
        break;
      case 'shrug':
        fig.handL.position.x = -0.46 - 0.14 * env;
        fig.handR.position.x = 0.46 + 0.14 * env;
        fig.head.rotation.z = 0.12 * env;
        break;
      case 'think':
        fig.head.rotation.x = -0.15 * env;
        fig.head.rotation.z = 0.18 * env;
        fig.handR.position.set(0.30 * env + 0.46 * (1 - env), 0.68 + 0.62 * env, 0.25 * env);
        break;
      case 'curtsy':
        g.position.y = -0.12 * env;
        g.rotation.x = 0.18 * env;
        break;
      case 'dance':
        g.rotation.y = base.rotY + Math.sin(t * 4) * 0.4 * env;
        g.position.y = Math.abs(Math.sin(t * 8)) * 0.15 * env;
        break;
      default: /* neutral and unknown poses: base pose */
        break;
    }
  }

  function sortedKeys(keys) {
    return (keys || []).slice().sort(function (a, b) { return (a.time || 0) - (b.time || 0); });
  }

  // Interpolated camera state at time t. Keys without a field keep the
  // previous value, so sparse keyframes (lens-only, like the studio's
  // defaults) never snap the shot.
  function cameraAt(cam, t) {
    var keys = cam.keys;
    var pos = cam.basePos.slice(), rot = cam.baseRot.slice(), fov = cam.baseFov;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if ((k.time || 0) > t) break;
      var next = null;
      for (var j = i + 1; j < keys.length; j++) {
        if (keys[j].position || keys[j].rotationDegrees || keys[j].lens !== undefined || keys[j].frame) { next = keys[j]; break; }
      }
      var span = next ? Math.max(0.001, (next.time || 0) - (k.time || 0)) : 1;
      var f = next ? clamp01((t - (k.time || 0)) / span) : 1;
      if (k.position) {
        var target = next && next.position ? next.position : k.position;
        pos = [lerp(k.position[0], target[0], f), lerp(k.position[1], target[1], f), lerp(k.position[2], target[2], f)];
      }
      if (k.rotationDegrees) {
        var rtarget = next && next.rotationDegrees ? next.rotationDegrees : k.rotationDegrees;
        rot = [lerp(k.rotationDegrees[0], rtarget[0], f), lerp(k.rotationDegrees[1], rtarget[1], f), lerp(k.rotationDegrees[2], rtarget[2], f)];
      }
      // Roster unification: the studio's lens is a focal length in mm,
      // not degrees. Convert exactly as the studio does
      // (fov = 2*atan(12/lens)); the old code used mm as degrees, so a
      // 52mm key played at 52deg instead of ~26deg.
      if (k.lens !== undefined && k.lens > 0) fov = 2 * Math.atan(12 / k.lens) * 180 / Math.PI;
      else if (k.frame && FRAME_FOV[k.frame]) fov = FRAME_FOV[k.frame];
    }
    return { pos: pos, rot: rot, fov: fov };
  }

  function lightFactor(keys, t) {
    var ks = sortedKeys(keys);
    var cur = ks.length ? (ks[0].intensity !== undefined ? ks[0].intensity : 1) : 1;
    for (var i = 0; i < ks.length; i++) {
      if ((ks[i].time || 0) > t) break;
      var next = ks[i + 1];
      if (next && next.intensity !== undefined && ks[i].intensity !== undefined) {
        var f = clamp01((t - (ks[i].time || 0)) / Math.max(0.001, (next.time || 0) - (ks[i].time || 0)));
        cur = lerp(ks[i].intensity, next.intensity, f);
      } else if (ks[i].intensity !== undefined) {
        cur = ks[i].intensity;
      }
    }
    return cur;
  }

  var current = null;

  function stop() {
    if (!current) return;
    var c = current; current = null;
    try { cancelAnimationFrame(c.raf); } catch (_) {}
    try { window.removeEventListener('keydown', c.onKey); } catch (_) {}
    try { document.removeEventListener('visibilitychange', c.onVis); } catch (_) {}
    try { if (c._cleanupResize) c._cleanupResize(); } catch (_) {}
    try { c.renderer.dispose(); } catch (_) {}
    try { c.overlay.remove(); } catch (_) {}
    try {
      window.dispatchEvent(new CustomEvent('snug-cinematic-complete', { detail: { id: c.seq.id || null } }));
    } catch (_) {}
  }

  async function play(seq) {
    if (!seq || typeof seq !== 'object') { toast('That cinematic file looks empty.'); return false; }
    if (current) stop();
    var THREE = await getThree();
    if (!THREE) { toast('3D is not available right now, so the cinematic cannot play.'); return false; }
    var manifest = await getManifest();

    var overlay = document.createElement('div');
    overlay.id = 'snug-cine-overlay';
    var locked = !seq.playback || seq.playback.nonInteractive !== false;
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#14262e;' +
      (locked ? '' : 'pointer-events:none;');
    var canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%;';
    overlay.appendChild(canvas);
    var title = document.createElement('div');
    title.textContent = seq.title || seq.id || 'Cinematic';
    title.style.cssText = 'position:absolute;top:14px;left:16px;color:#fff;font:700 15px system-ui;text-shadow:0 1px 6px #000;';
    overlay.appendChild(title);
    var subs = document.createElement('div');
    subs.style.cssText = 'position:absolute;left:50%;bottom:56px;transform:translateX(-50%);color:#fff;font:700 19px system-ui;text-align:center;text-shadow:0 2px 8px #000,0 0 2px #000;background:rgba(0,0,0,.45);padding:8px 18px;border-radius:12px;max-width:86vw;display:none;';
    overlay.appendChild(subs);
    var skip = null;
    if (locked) {
      skip = document.createElement('button');
      skip.type = 'button'; skip.textContent = 'Skip';
      skip.style.cssText = 'position:absolute;right:16px;bottom:16px;min-height:44px;padding:0 20px;border:0;border-radius:12px;background:#fff;color:#14262e;font:700 15px system-ui;cursor:pointer;';
      skip.addEventListener('click', stop);
      overlay.appendChild(skip);
    }
    document.body.appendChild(overlay);

    var renderer, scene, camera;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
      else renderer.outputEncoding = THREE.sRGBEncoding;
    } catch (e) {
      overlay.remove();
      toast('3D is not available right now, so the cinematic cannot play.');
      return false;
    }
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x14262e);
    scene.fog = new THREE.Fog(0x14262e, 14, 30);
    camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.rotation.order = 'YXZ';

    var ambient = new THREE.AmbientLight(0x8a97a8, 0.55); scene.add(ambient);
    var keyLight = new THREE.SpotLight(0xffd9a0, 1.15, 32, Math.PI / 5, 0.45, 1);
    keyLight.position.set(4.5, 6.5, 5.5); keyLight.castShadow = true;
    keyLight.target.position.set(0, 1, 0);
    scene.add(keyLight, keyLight.target);
    var fill = new THREE.DirectionalLight(0x9db8d6, 0.35);
    fill.position.set(-5, 3.5, 4); scene.add(fill);
    var ground = new THREE.Mesh(new THREE.CircleGeometry(16, 48),
      new THREE.MeshStandardMaterial({ color: 0x2c3838, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

    // Roster unification: stage the studio's set props for the sets
    // the studio exports (cyclical-city-gate, cyclical-city-plaza),
    // using the game's environment-props GLBs at the studio's
    // positions. Any failure is non-fatal: figures still play on the
    // bare ground. The gate block below is byte-identical to before —
    // existing gate scenes stage exactly as they always did.
    if (seq.set && seq.set.id === 'cyclical-city-gate') {
      try {
        var gltfMod = await import(new URL('assets/vendor/three/GLTFLoader.js', document.baseURI).href);
        var loader = new gltfMod.GLTFLoader();
        var propBase = 'assets/environment-props/props/';
        var propDefs = [
          { file: 'fence-gate.glb', pos: [-3.4, 0, 2.4], rotY: Math.PI / 2 },
          { file: 'fence-gate.glb', pos: [3.4, 0, 2.4], rotY: 0 },
          { file: 'lantern-post.glb', pos: [-2.4, 0, -1.6], rotY: 0 },
          { file: 'lantern-post.glb', pos: [2.4, 0, -1.6], rotY: 0 },
          { file: 'park-bench.glb', pos: [3.2, 0, -2.2], rotY: -0.5 },
          { file: 'signpost.glb', pos: [-3.2, 0, -2.2], rotY: 0.5 }
        ];
        for (var pi = 0; pi < propDefs.length; pi++) {
          try {
            var gltf = await loader.loadAsync(new URL(propBase + propDefs[pi].file, document.baseURI).href);
            var obj = gltf.scene;
            obj.position.set(propDefs[pi].pos[0], propDefs[pi].pos[1], propDefs[pi].pos[2]);
            obj.rotation.y = propDefs[pi].rotY;
            obj.traverse(function (n) { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
            scene.add(obj);
          } catch (e) { console.warn('[cinematic-player] set prop failed', propDefs[pi].file, e); }
        }
      } catch (e) { console.warn('[cinematic-player] set props unavailable', e); }
    } else if (seq.set && seq.set.id === 'cyclical-city-plaza') {
      // Plaza set: canonical data in assets/cinematics/sets/ (same file
      // the studio loads), positions verbatim from the game layout.
      // A failed prop is logged and skipped — never replaced with a
      // placeholder mesh.
      try {
        var gltfModP = await import(new URL('assets/vendor/three/GLTFLoader.js', document.baseURI).href);
        var loaderP = new gltfModP.GLTFLoader();
        // The original oak omits the buffer index on its UV and bark views.
        // Resolve unambiguous single-buffer views in memory before Three reads them.
        loaderP.register(function (parser) {
          return { name: 'SnugPlazaBufferViews', beforeRoot: function () {
            var doc = parser.json;
            if (doc.buffers?.length !== 1 || doc.buffers[0].uri) return;
            (doc.bufferViews || []).forEach(function (view) {
              if (view.buffer === undefined) view.buffer = 0;
            });
          } };
        });
        var setRes = await fetch(new URL('assets/cinematics/sets/cyclical-city-plaza.json', document.baseURI).href);
        if (!setRes.ok) throw new Error('plaza set ' + setRes.status);
        var setDoc = await setRes.json();
        var propsP = Array.isArray(setDoc.props) ? setDoc.props : [];
        for (var pp = 0; pp < propsP.length; pp++) {
          var pd = propsP[pp];
          try {
            var pUrl = 'assets/environment-props/' + (pd.category === 'trees' ? 'trees/' : 'props/') + pd.file;
            var pGltf = await loaderP.loadAsync(new URL(pUrl, document.baseURI).href);
            var pObj = pGltf.scene;
            pObj.position.set(pd.pos[0], pd.pos[1], pd.pos[2]);
            pObj.rotation.y = pd.rotY;
            pObj.scale.setScalar(pd.scale || 1);
            pObj.traverse(function (n) { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
            scene.add(pObj);
          } catch (e) { console.warn('[cinematic-player] set prop failed', pd.id, pd.file, e); }
        }
        ground.scale.setScalar(1.25);
      } catch (e) { console.warn('[cinematic-player] plaza set unavailable', e); }
    }

    // Cast: one figure per actor. Roster NPCs resolve through the manifest;
    // 'player' now wears a real outfit (see buildFigure) and keeps the
    // skin face circle unless a sequence supplies a selfie faceUrl.
    // Spawn positions are studio-stage spots. Each actor gets its own
    // home spot for move:true beats: the first actor walks to centre
    // (0, 0, 0) exactly as before; later actors home 0.9 m to the side
    // (alternating sides for a hypothetical third), so two actors with
    // move beats never end up standing inside each other.
    var actors = [];
    var list = Array.isArray(seq.actors) ? seq.actors : [];
    for (var ai = 0; ai < list.length; ai++) {
      var spec = list[ai] || {};
      try {
        var fig = await buildFigure(THREE, scene, spec, manifest);
        var spawn = SPAWNS[spec.spawn] || [0, 0, 0];
        fig.group.position.set(spawn[0], spawn[1], spawn[2]);
        fig.base = { x: spawn[0], y: spawn[1], z: spawn[2], rotY: 0 };
        fig.home = snapshot(fig);
        var homeX = actors.length === 0 ? 0 : (actors.length % 2 ? 0.9 : -0.9);
        actors.push({
          spec: spec, fig: fig, home: [homeX, 0, 0],
          beats: (spec.beats || []).slice().sort(function (a, b) { return (a.time || 0) - (b.time || 0); }),
          movedHome: false
        });
      } catch (e) {
        console.warn('[cinematic-player] could not stage actor', spec.id, e);
      }
    }
    if (!actors.length) {
      // Still play camera/lighting/dialogue over an empty stage rather
      // than failing: the sequence itself remains viewable.
      console.warn('[cinematic-player] sequence has no stageable actors');
    }

    var camDef = seq.camera || {};
    var camT = camDef.transform || {};
    var cam = {
      keys: sortedKeys(camDef.keys || []),
      basePos: camT.position || [0, 1.6, 6.5],
      baseRot: camT.rotationDegrees || [-8, 0, 0],
      baseFov: 38
    };
    var lightKeys = (seq.lighting && seq.lighting.keys) || [];
    var dialogue = Array.isArray(seq.dialogue) ? seq.dialogue : [];
    var duration = seq.duration || 0;
    actors.forEach(function (a) {
      a.beats.forEach(function (b) {
        duration = Math.max(duration, (b.time || 0) + (b.duration || 0));
      });
    });
    if (!duration) duration = 6;

    var lastW = 0, lastH = 0;
    function resize() {
      var w = overlay.clientWidth || window.innerWidth;
      var h = overlay.clientHeight || window.innerHeight;
      if (w === lastW && h === lastH) return;
      lastW = w; lastH = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Retain at least a 4:3 stage width on narrow screens without changing lens keys.
      camera.zoom = Math.min(1, camera.aspect * 0.75);
      camera.updateProjectionMatrix();
    }
    resize();
    window.addEventListener('resize', resize);

    var state = { seq: seq, raf: 0, overlay: overlay, renderer: renderer, onKey: null, t: 0 };
    state.onKey = function (e) { if (e.key === 'Escape') stop(); };
    if (locked) window.addEventListener('keydown', state.onKey);
    // Wall-clock playback: t comes from elapsed real time, so slow frames
    // (software rendering, background tabs) never stretch the sequence.
    // Hidden time is excluded so a backgrounded tab resumes in sync.
    var startAt = performance.now(), hiddenAt = 0;
    state.onVis = function () {
      var now = performance.now();
      if (document.hidden) hiddenAt = now;
      else if (hiddenAt) { startAt += now - hiddenAt; hiddenAt = 0; }
    };
    document.addEventListener('visibilitychange', state.onVis);
    current = state;
    var reducedMotion = !!(window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    function frame(now) {
      if (current !== state) return;
      state.t = Math.max(0, (now - startAt) / 1000);
      var t = state.t;

      actors.forEach(function (a) {
        resetPose(a.fig);
        updateLivingFace(a.fig, t, now, reducedMotion);
        var g = a.fig.group;
        // Start from the spawn spot; a beat with move:true walks the actor
        // to its home spot over its duration, and they stay there after.
        g.position.set(a.fig.base.x, a.fig.base.y, a.fig.base.z);
        var active = null;
        for (var i = 0; i < a.beats.length; i++) {
          var b = a.beats[i];
          if (t >= (b.time || 0) && t <= (b.time || 0) + (b.duration || 0)) { active = b; break; }
          if (t > (b.time || 0) + (b.duration || 0) && b.move) a.movedHome = true;
        }
        if (a.movedHome) g.position.set(a.home[0], a.home[1], a.home[2]);
        if (active) {
          var local = t - (active.time || 0);
          var dur = active.duration || 0;
          var env = envelope(local, dur);
          if (active.move && dur > 0) {
            var f = easeValue(active.easing, clamp01(local / dur));
            g.position.set(
              lerp(a.fig.base.x, a.home[0], f),
              lerp(a.fig.base.y, a.home[1], f),
              lerp(a.fig.base.z, a.home[2], f));
          }
          if (active.hop) g.position.y += Math.abs(Math.sin(local * 8)) * 0.3 * env;
          applyPose(a.fig, active.action || active.pose || 'neutral', local, env, a.fig.base);
        }
      });

      var cs = cameraAt(cam, t);
      camera.position.set(cs.pos[0], cs.pos[1], cs.pos[2]);
      camera.rotation.set(
        cs.rot[0] * Math.PI / 180, cs.rot[1] * Math.PI / 180, cs.rot[2] * Math.PI / 180);
      if (camera.fov !== cs.fov) { camera.fov = cs.fov; camera.updateProjectionMatrix(); }

      var lf = lightFactor(lightKeys, t);
      ambient.intensity = 0.55 * lf;
      keyLight.intensity = 1.15 * lf;
      fill.intensity = 0.35 * lf;

      var line = null;
      for (var di = 0; di < dialogue.length; di++) {
        var d = dialogue[di];
        var start = d.time !== undefined ? d.time : d.start;
        var end = d.end !== undefined ? d.end : (start !== undefined ? start + 3 : undefined);
        if (start !== undefined && t >= start && t <= end) { line = d; break; }
      }
      if (line) {
        subs.textContent = (line.speaker ? line.speaker + ': ' : '') + (line.text || '');
        subs.style.display = 'block';
      } else {
        subs.style.display = 'none';
      }

      resize();
      renderer.render(scene, camera);
      if (t >= duration) {
        // playback.loop: restart from t=0 instead of stopping. Reset
        // movedHome so a walk-in beat walks in again on each pass
        // rather than snapping to centre stage. Note: the studio
        // currently exports loop:false always (its Loop toggle is
        // preview-only), so this only fires for sequences that
        // actually set playback.loop — a future studio export change
        // (outside this file) is needed before studio files loop.
        if (seq.playback && seq.playback.loop) {
          actors.forEach(function (a) { a.movedHome = false; });
          startAt = now;
          state.t = 0;
          state.raf = requestAnimationFrame(frame);
          return;
        }
        stop(); return;
      }
      state.raf = requestAnimationFrame(frame);
    }
    state.raf = requestAnimationFrame(frame);
    state._cleanupResize = function () { window.removeEventListener('resize', resize); };
    return true;
  }

  async function playFile(id) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) {
      toast('That cinematic name is not valid.');
      return false;
    }
    var url = new URL('assets/cinematics/' + id + '.sequence.json', document.baseURI).href;
    var res;
    try { res = await fetch(url); } catch (e) { res = null; }
    if (!res || !res.ok) {
      toast('No cinematic named "' + id + '" was found.');
      return false;
    }
    var seq;
    try { seq = await res.json(); } catch (e) {
      toast('That cinematic file could not be read.');
      return false;
    }
    return play(seq);
  }

  window.__snugCinematicPlayer = { play: play, playFile: playFile, stop: stop,
    playing: function () { return !!current; } };

  // Auto-play ?cine=<id> once the game is past its welcome flow, so a
  // shared link never fights the onboarding ceremony.
  try {
    var params = new URLSearchParams(window.location.search);
    var cineId = params.get('cine');
    if (cineId) {
      var waited = 0;
      var timer = setInterval(function () {
        waited += 500;
        var startOpen = !!document.querySelector('.snug-start-screen');
        var welcomeBusy = !!window.__snugWelcomePending || !!window.__snugWelcomeActive ||
          document.documentElement.classList.contains('snug-start-open');
        if ((!startOpen && !welcomeBusy) || waited >= 60000) {
          clearInterval(timer);
          if (!startOpen && !welcomeBusy) playFile(cineId);
        }
      }, 500);
    }
  } catch (_) { /* URL parsing unavailable; API still works */ }
})();
