// Run against a local static checkout with the actual audio engine and WAV files.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const origin = new URL(process.env.AUDIT_URL || "http://localhost:8080").origin;
const browser = await chromium.launch({ executablePath: process.env.AUDIT_CHROMIUM });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  let failures = 0;
  const errors = [];
  page.on("pageerror", error => errors.push(String(error)));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/audio-test.html") {
      return route.fulfill({ contentType: "text/html", body: `
        <button>Start audio</button>
        <script>window.__snugWorld = {mode:"home"}</script>
        <script src="/assets/snug-audio.js"></script>` });
    }
    if (url.pathname === "/assets/audio/music/home.wav") {
      failures++;
      return route.fulfill({status: 404, body: ""});
    }
    return route.continue();
  });
  await page.goto(origin + "/audio-test.html");
  await page.getByRole("button").click();
  await page.waitForFunction(() => {
    const music = window.__snugAudio.state.music;
    return music?.dataset.snugMusic === "plaza" && music.currentTime > 0 && music.volume === 0.18;
  });
  assert.ok(failures > 0);
  const track = page.locator("audio[data-snug-music]");
  assert.equal(await track.count(), 1);
  assert.equal(await track.evaluate(audio => audio.loop), true);
  await page.evaluate(() => window.__snugAudio.toggleMusic());
  await track.waitFor({state:"detached"});
  assert.deepEqual(errors, []);
  console.log("Home load failure recovered to a looping plaza track at 18%, then muted.");
} finally {
  await browser.close();
}
