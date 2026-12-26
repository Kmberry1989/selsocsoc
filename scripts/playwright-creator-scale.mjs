// Compare the actual catalog model with the developer's reference avatar at unit scale.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const origin = new URL(process.env.AUDIT_URL || 'http://localhost:8080').origin;
const candidate = process.env.AUDIT_GLB;
const output = process.env.AUDIT_OUTPUT_DIR || os.tmpdir();
await mkdir(output, {recursive:true});
const browser = await chromium.launch({
  executablePath: process.env.AUDIT_CHROMIUM,
  args: process.env.AUDIT_SOFTWARE_GL === '1' ? ['--use-angle=swiftshader','--enable-unsafe-swiftshader'] : []
});
try {
  const page = await browser.newPage({ viewport:{width:960,height:620}, serviceWorkers:'block' });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (candidate && url.pathname === '/candidate.glb') return route.fulfill({path:candidate});
    if (url.pathname === '/scale.html') return route.fulfill({ contentType:'text/html',
      body:'<style>body{margin:0}footer{position:fixed;inset:auto 0 0;text-align:center;font:18px system-ui;color:#263242;padding:16px;background:white}</style><body><footer></footer>' });
    return route.continue();
  });
  await page.goto(origin+'/scale.html');
  const result = await page.evaluate(async custom => {
    const THREE = await import('./assets/vendor/three/three.module.js');
    const {GLTFLoader} = await import('./assets/vendor/three/GLTFLoader.js');
    const {loadSnugAssetPipeline} = await import('./assets/snug-asset-pipeline.js');
    const catalog = await loadSnugAssetPipeline();
    const easel = catalog.furniture.find(item => item.id === 'easel');
    const loader = new GLTFLoader();
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe8eff4);
    const camera = new THREE.OrthographicCamera(-2.24,2.24,1.45,-1.45,0.1,30);
    camera.position.set(2,2.3,9);
    camera.lookAt(0,1.04,0);
    const renderer = new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    renderer.setSize(innerWidth,innerHeight);
    document.body.appendChild(renderer.domElement);
    const light = new THREE.DirectionalLight(0xffffff,2);
    light.position.set(4,6,4);
    scene.add(light,new THREE.HemisphereLight(0xffffff,0x9ca6af,1.8),new THREE.GridHelper(8,16));
    const stats = [];
    for (const [url,x] of [['assets/snug-avatar-template.glb',-0.9],[custom ? '/candidate.glb' : easel.path,0.85]]) {
      const obj = (await loader.loadAsync(url)).scene;
      obj.traverse(n => { if (x < 0 && n.name.includes('DoNotExport')) n.visible = false; });
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3();
      let triangles = 0;
      const meshes = [];
      obj.traverseVisible(n => {
        if (!n.isMesh) return;
        const pos = n.geometry.attributes.position, index = n.geometry.index;
        const count = index ? index.count : pos.count;
        meshes.push({name:n.name, triangles:count/3, visibleExtra:n.userData.visible});
        triangles += count/3;
        const point = new THREE.Vector3();
        for (let i=0; i<count; i++) {
          const vertex = index ? index.getX(i) : i;
          if (vertex >= pos.count) throw Error('Invalid index in '+url);
          box.expandByPoint(point.fromBufferAttribute(pos,vertex).applyMatrix4(n.matrixWorld));
        }
      });
      if (box.isEmpty() || !triangles) throw Error('Empty active scene: '+url);
      stats.push({url,triangles,meshes,height:box.max.y-box.min.y,minY:box.min.y});
      obj.position.x += x;
      scene.add(obj);
    }
    document.querySelector('footer').textContent = 'Avatar '+stats[0].height.toFixed(2)+' m   •   '+(custom ? 'Candidate' : 'Easel')+' '+stats[1].height.toFixed(2)+' m   •   Grid 0.5 m   •   Original origins';
    renderer.render(scene,camera);
    if (renderer.getContext().getError()) throw Error('WebGL render failed');
    return stats;
  }, Boolean(candidate));
  console.log(JSON.stringify(result,null,2));
  if (!candidate) {
    assert.equal(result[1].triangles,84);
    assert.ok(Math.abs(result[1].height-1.8)<0.001);
  }
  assert.ok(Math.abs(result[0].height-2.192)<0.001);
  await page.screenshot({path:path.join(output,'scale.png')});
} finally {
  await browser.close();
}
