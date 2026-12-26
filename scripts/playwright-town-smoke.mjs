import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const baseUrl = process.env.AUDIT_URL || "http://localhost:8080";
const outputDir = process.env.AUDIT_OUTPUT_DIR || os.tmpdir();
const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const software = process.env.AUDIT_SOFTWARE_GL === "1";
const executablePath = process.env.AUDIT_CHROMIUM || (fs.existsSync(macChrome) ? macChrome : undefined);
const origin = new URL(baseUrl).origin;
const exportsDir = process.env.AUDIT_EXPORT_DIR;
fs.mkdirSync(outputDir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: software ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [],
});
const profiles = [
  { name: "desktop", viewport: software ? { width: 800, height: 480 } : { width: 1440, height: 900 }, liveTown: true },
  { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, liveTown: false },
];

try {
  for (const profile of profiles) {
    const context = await browser.newContext({ ...profile, serviceWorkers: "block", reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(120_000);
    // A disposable offline guest must never run the remote account reset.
    await page.addInitScript(() => localStorage.setItem("snug-fresh-start-version", "1"));
    const blocked = new Set();
    await page.route("**/*", route => {
      const url = route.request().url();
      if (new URL(url).origin === origin) return route.continue();
      blocked.add(url);
      return route.abort();
    });
    const layout = exportsDir ? path.join(exportsDir, "layout.json") : process.env.AUDIT_LAYOUT || "docs/creator-qa/plaza-cottage.layout.json";
    await page.route(origin + "/assets/world/layout.json", route => route.fulfill({ path: layout }));
    if (exportsDir) {
      await page.route(origin + "/assets/cinematics/gideon-town-welcome.sequence.json",
        route => route.fulfill({ path: path.join(exportsDir, "cine.json") }));
      await page.route(origin + "/assets/dialogue/review.json",
        route => route.fulfill({ path: path.join(exportsDir, "pack.json") }));
    }
    const outfitFile = exportsDir && path.join(exportsDir, "entry.json");
    const outfit = outfitFile && fs.existsSync(outfitFile) && JSON.parse(fs.readFileSync(outfitFile, "utf8"));
    if (outfit) {
      const manifest = JSON.parse(fs.readFileSync("assets/outfit-textures/manifest.json", "utf8"));
      assert.ok(!manifest.outfits.some(item => item.id === outfit.id));
      manifest.outfits.push(outfit);
      await page.route(origin + "/assets/outfit-textures/manifest.json", route => route.fulfill({ json: manifest }));
      await page.route(origin + "/" + outfit.path, route => route.fulfill({ path: path.join(exportsDir, "texture.png") }));
    }
    const pageErrors = [];
    const consoleProblems = [];
    const badResponses = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    page.on("console", (message) => {
      if (!["warning", "error"].includes(message.type())) return;
      if (/glCopySubTextureCHROMIUM/.test(message.text())) return;
      if (blocked.has(message.location().url)) return;
      if (/^THREE\.(WARNING: Multiple instances|Clock: This module|WebGLShadowMap: PCFSoftShadowMap)/.test(message.text())) {
        console.warn(message.text());
        return;
      }
      consoleProblems.push(`${message.type()}: ${message.text()}`);
    });
    page.on("response", (response) => {
      if (response.status() >= 400) badResponses.push(`${response.status()} ${new URL(response.url()).pathname}`);
    });

    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.locator(".snug-start-screen").waitFor({ state: "visible", timeout: 90000 });
    await page.getByRole("button", { name: "Continue as guest" }).click();
    await page.getByRole("button", { name: "Play - choose your adventure" }).click();
    const townButton = page.getByRole("button", { name: "Enter Cyclical City" });
    await townButton.waitFor({ state: "visible", timeout: 90000 });
    assert.equal(await townButton.isEnabled(), true, "town entry was not ready");
    assert.equal(await page.evaluate(() => typeof window.__snugEnsureCoreReady), "function");

    await townButton.click();
    await page.getByRole("button", { name: "Confirm" }).click();
    await page.locator(".snug-start-screen").waitFor({ state: "detached", timeout: 90_000 });
    assert.equal(await page.evaluate(() => typeof window.render_game_to_text), "function");
    await page.locator(".welcome-cinematic").waitFor({ state: "visible", timeout: 30_000 });
    if (!profile.liveTown) {
      const bounds = await page.locator(".welcome-cinematic").boundingBox();
      assert.ok(bounds && bounds.width <= profile.viewport.width && bounds.height <= profile.viewport.height, "mobile welcome overflowed the viewport");
      assert.ok(await page.locator(".welcome-help").isVisible(), "mobile welcome help was not reachable");
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(consoleProblems, []);
      assert.deepEqual(badResponses, []);
      await page.screenshot({ path: path.join(outputDir, `selsocsoc-town-${profile.name}.png`) });
      console.log("mobile: menu and responsive welcome passed");
      await context.close();
      continue;
    }
    await page.locator(".welcome-help").click();
    await page.locator(".snug-help-skip").waitFor({ state: "visible", timeout: 60000 });

    await page.locator(".snug-help-skip").click();
    await page.locator(".welcome-cinematic").waitFor({ state: "detached", timeout: 60000 });

    await page.waitForFunction(() => window.__snugCinematicPlayer && window.__snugDialoguePlayer &&
      window.__cylindricWorldLayout?.appliedIds.includes("cottage-plaza-sw"));
    const cottages = await page.evaluate(() => window.__snugWorld.scene.children
      .filter(o => o.isGroup && !o.name && o.children.some(c => c.geometry?.parameters?.width === 2.4))
      .filter(o => Math.abs(o.position.z + 7.2) < 0.01)
      .map(o => Number(o.position.x.toFixed(2))).sort((a,b) => a-b));
    assert.deepEqual(cottages, [-7.6, 8.6]);
    await page.waitForFunction(() => window.__snugFeatureChunksReady);
    const scene = await page.evaluate(() => {
      const world = window.__snugWorld;
      const easel = world.scene.getObjectByName("Easel_easel-plaza-01");
      const dab = world.scene.getObjectByName("SnugBiomePaint_CloverCommons_0");
      return { easel: [easel?.position.x, easel?.position.z], dab: [dab?.position.x, dab?.position.z] };
    });
    console.log({ cottages, scene });
    assert.deepEqual(scene, { easel: [12, 8], dab: [10, 9] });
    for (const dock of [".garden-dock", ".housing-dock"]) {
      assert.equal(await page.locator(".snug-dock-fan " + dock).count(), 1);
    }
    // Walk the trigger edge twice with the disposable local avatar, restoring its position.
    const lines = await page.evaluate(async () => {
      const position = window.__snugWorld.player.position;
      const saved = position.clone();
      const events = [];
      const collect = e => events.push(e.detail.speaker);
      window.addEventListener("snug-trigger-dialogue", collect);
      try {
        for (const x of [12, 9, 12]) {
          position.set(x, saved.y, 8);
          await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 350)));
        }
      } finally {
        position.copy(saved);
        window.removeEventListener("snug-trigger-dialogue", collect);
      }
      return events;
    });
    console.log({ lines });
    assert.deepEqual(lines, ["Gideon"]);
    if (outfit) {
      assert.equal(outfit.unlock.season, "spring");
      const result = await page.evaluate(async id => {
        const wardrobe = window.__snugWardrobe;
        const overlay = () => (window.__snugPlayerAvatar || window.__snugWorld.player)
          .userData.body.getObjectByName("SnugPaintedOutfitOverlay");
        // Simulate inventory responses only. Never grant items or save a profile.
        try {
          window.__snugWardrobe = { owns: () => false };
          await window.__snugApplyTextureOutfit(id);
          const locked = !overlay();
          window.__snugWardrobe = { owns: key => key === id };
          await window.__snugApplyTextureOutfit(id);
          const image = overlay()?.material.map.image;
          return { locked, size: [image?.width, image?.height] };
        } finally {
          await window.__snugApplyTextureOutfit("");
          window.__snugWardrobe = wardrobe;
        }
      }, outfit.id);
      console.log(result);
      assert.deepEqual(result, { locked: true, size: [2240, 1120] });
    }
    const playIntro = () => page.evaluate(() => window.__snugCinematicPlayer.playFile("gideon-town-welcome"));
    const intro = page.locator("#snug-cine-overlay");
    assert.ok(await playIntro());
    await intro.getByRole("button", {name: "Skip"}).click();
    await intro.waitFor({state: "detached"});
    assert.ok(await playIntro());
    await page.waitForTimeout(1400);
    await page.screenshot({ path: path.join(outputDir, "gideon.jpg") });
    await intro.waitFor({state: "detached"});
    const dialogue = page.locator("#snug-dialogue-overlay");
    assert.ok(await page.evaluate(useExport => useExport
      ? window.__snugDialoguePlayer.playFile("review", "newspaper-photo")
      : window.__snugDialoguePlayer.playFile("gideon-plaza-preview"), Boolean(exportsDir)));
    await page.screenshot({ path: path.join(outputDir, "dialogue.jpg") });
    if (exportsDir) {
      await dialogue.getByText(/Make it official/).click();
      await dialogue.getByText(/Government documents fear joy/).waitFor();
    }
    await dialogue.getByRole("button", { name: "Close" }).click();
    await dialogue.waitFor({ state: "detached" });
    const before = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    let after = before;
    for (const key of ["ArrowRight", "d", "ArrowUp"]) {
      await page.keyboard.down(key);
      await page.waitForTimeout(650);
      await page.keyboard.up(key);
      await page.waitForTimeout(200);
      after = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
      if (after.player && before.player && (after.player.x !== before.player.x || after.player.z !== before.player.z)) break;
    }

    assert.equal(after.mode, "village");
    assert.equal(after.welcomeActive, false);
    assert.ok(after.renderer.renderedFrames > before.renderer.renderedFrames, "town renderer did not advance");
    assert.ok(before.player && after.player, "player state was unavailable");
    assert.notDeepEqual({ x: after.player.x, z: after.player.z }, { x: before.player.x, z: before.player.z }, "player did not move");
    console.log({ pageErrors, consoleProblems, badResponses });
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleProblems, []);
    assert.deepEqual(badResponses, []);

    await page.screenshot({ path: path.join(outputDir, `selsocsoc-town-${profile.name}.png`) });
    console.log(`${profile.name}: menu, welcome, renderer, and movement passed`);
    await context.close();
  }
} finally {
  await browser.close();
}
