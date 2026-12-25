// Serve the game root on loopback port 8123. Never connect to a player account.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const output = await mkdtemp(join(tmpdir(), 'home-'));
const url = 'http://127.0.0.1:8123';
const browser = await chromium.launch({
  executablePath: process.env.AUDIT_CHROMIUM,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 0.6,
    isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(60000);
  await page.route('**/*', route => new URL(route.request().url()).origin === url ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', socket => socket.close());
  // Keep the game's document mapping, autosave timer and scene logic.
  // Replace auth/read and write SDK calls in the response only.
  await page.route(url + '/assets/selfie-social-society-app.bundle.js*', async route => {
    const src = await (await route.fetch({maxRedirects: 0})).text();
    const body=src.replace(/async function ec\(E,D\)\{.*?,G=V.exists\(\)\?/,'async function ec(E,D){let I=null,O=null,k="memory",q="local",P={uid:q,isAnonymous:true},L=null,$=q,V={exists:()=>true,data:()=>JSON.parse(localStorage.players)},z={exists:()=>true,data:()=>JSON.parse(localStorage.houses)},G=V.exists()?')
    .replace('async function rv(E,D){','async function rv(E,D){const m7=(_,key)=>key,cK=(key,data)=>localStorage.setItem(key,JSON.stringify(data)),Tk=()=>0;');
    assert.ok(body.includes('JSON.parse(localStorage.houses)') && body.includes('cK=(key,data)=>localStorage'));
    await route.fulfill({body, contentType: 'application/javascript'});
  });
  await page.addInitScript(() => {
    localStorage['snug-fresh-start-version'] = '1';
    localStorage.players ||= JSON.stringify({inventory: ['plant-pal', 'easel']});
    localStorage.houses ||= JSON.stringify({furniturePlacements: [{itemId: 'plant-pal'}]});
  });
  const tap = name => page.getByRole('button', {name, exact: true}).tap();
  const shot = name => page.screenshot({path: join(output, name + '.jpg')});
  const item = page.locator('.shop-item').filter({hasText: "Artist's Easel"}).locator('button');
  const check = async placed => {
    await page.waitForFunction(expected => {
      const saved = JSON.parse(localStorage.houses).furniturePlacements;
      const mesh = window.__snugWorld?.scene.getObjectByName('snug-house-furniture-easel');
      return saved.map(x => x.itemId).join() === (expected ? 'plant-pal,easel' : 'plant-pal') &&
        Boolean(mesh) === expected && document.querySelector('.home-banner')?.innerText.includes(expected ? '2 pieces placed' : '1 piece placed');
    }, placed);
  };
  async function enter(first) {
    if (first) await page.goto(url, {waitUntil: 'domcontentloaded'});
    else await page.reload({waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => window.__snugSession?.uid === 'local');
    for (const name of ['Play - choose your adventure', 'Enter Cyclical City', 'Confirm']) {
      await page.getByRole('button', {name, exact: true}).click();
    }
    await page.locator('.snug-start-screen').waitFor({state:'detached'});
    { // The mock account has no portraits, so welcome opens on every load.
      await page.locator('.welcome-help').tap();
      await page.locator('.snug-help-skip').tap();
    }
    await tap('Dismiss session-only notice');
    await page.waitForFunction(() => window.__snugFeatureChunksReady);
    await tap('My Home');
    const skip = page.locator('.snug-first-cine-skip');
    await skip.or(page.locator('.home-banner')).first().waitFor();
    if (await skip.isVisible()) await skip.tap();
    await page.locator('.home-banner').waitFor();
    console.log('My Home', first ? 'initial' : 'reload');
  }
  async function market() {
    await page.locator('.coin-chip').tap();
    await item.evaluate(el => el.scrollIntoView({block: 'center'}));
    assert.equal(await page.locator('.fit-review-launch:visible,.wall-tray-fab:visible,.season-fab:visible').count(), 0);
  }
  await enter(true);
  await market();
  assert.equal(await item.innerText(), 'Place');
  await shot('market');
  await item.tap();
  await check(true);
  await tap('Close Meadow Market');
  await shot('placed');
  await enter(false);
  await check(true);
  await shot('restored');
  await market();
  assert.equal(await item.innerText(), 'Placed');
  await item.tap();
  await check(false);
  await tap('Close Meadow Market');
  await shot('removed');
  console.log('PASS', output);
} finally {
  await browser.close();
}
