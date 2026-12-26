# Review fixtures for the existing web artifacts

[Pinned builder regression cases and executable checks](builder/README.md)

Use each repository’s plan → build → audit → submit workflow on a review copy. Do not publish to production or edit generated bundles.

## World Editor change request

Load the game’s current assets/world/default-layout.json (199 objects). Validate meters, axes, v1 format, finite transforms, bounds, IDs and duplicates before committing imports or enabling export. Keep the previous draft intact on rejection. Mark unknown IDs preview-only. Preserve optional biome, path and zone layers on partial export.

Import plaza-cottage.layout.json over the defaults. Re-export and load it only through local browser interception of assets/world/layout.json. In the town inspect the actual cottages at z = −7.2. Southwest should move from −8.6 to −7.6 and southeast should stay at 8.6. Verify the easel at (12, 8), Clover Commons dab at (10, 9), and one Gideon line on entry. Reimport a copy with the cottage duplicated, then one with y set to null. Both must fail without losing the good draft. Check touch selection and undo on a narrow viewport.

## Object Creator change request

Use the game’s original avatar as a removable meter reference. Show transformed world bounds, including parent transforms, beside the preview. Exclude guides and avatar from export. Report bytes, triangles and external dependencies before download. Warn above 2,000,000 bytes or 25,000 source triangles. Reject broken containers and external files. Reopen exported GLB, compare dimensions and test beside the avatar in a disposable town scene.

Import the [native two-part recipe](builder/visibility.object.json). Use assets/environment-props/props/rock-cluster.glb only as a downstream loader control (2,284 bytes, 36 triangles). Run node scripts/check-creator-glb.mjs --strict on the output. Use tests/creator-glb.test.mjs for malformed, external-image and over-budget cases. Accessor bounds alone cannot prove world scale.

## Local game replay

Use a disposable checkout with npm dependencies installed. Run `python -m http.server 8080 --bind 127.0.0.1` from the game root. In a second shell at the same root run

```sh
AUDIT_URL=http://127.0.0.1:8080 AUDIT_OUTPUT_DIR=/tmp/creator-shots \
AUDIT_CHROMIUM=/usr/bin/chromium AUDIT_SOFTWARE_GL=1 npm run test:town-smoke
```

The software setting is for trusted local content on machines without a GPU. Omit it and AUDIT_CHROMIUM to use Playwright’s browser with normal graphics. The test creates fresh contexts, blocks cross-origin requests, marks the one-time account migration complete locally and substitutes the layout only in browser requests. It uses the guest menu and clicks the visible ceremony skip button. On desktop it measures scene positions, exercises the trigger, plays Gideon through skip and normal completion, opens the dialogue, and checks movement. The mobile profile checks the menu and welcome view.

For an editor round trip, set AUDIT_EXPORT_DIR to a directory outside the served root with these files.

- **layout.json** — a copy of plaza-cottage.layout.json or the equivalent partial editor export.
- **cine.json** — import assets/cinematics/gideon-town-welcome.sequence.json into Cinematic Studio and download the sequence without editing. Verify the ID stays gideon-town-welcome.
- **pack.json** — use Dialogue Scripter’s Download JSON with the original newspaper-photo scene. The test chooses “Make it official.” and checks the next line.
- **entry.json and texture.png** — optional matching Outfit Painter downloads. Use a unique test ID and the Spring festival option. The game test supplies local inventory responses for locked and owned states. It never claims an item.

The test invokes the game’s file players directly after onboarding. The production override and NPC roster remain untouched. To view the standalone example in the isolated game, use the query string `?cine=gideon-town-welcome` or `?dialogue=gideon-plaza-preview` separately.

## Chromium 156 review results

The browser used SwiftShader on Linux. Network requests for game assets in the editors were fulfilled from the review checkout. External fonts were unavailable. These checks cover simulated screens, with no production account, live inventory grant or hardware performance claim.

| Check | Observed result |
| --- | --- |
| [Town](screenshots/selsocsoc-town-desktop.png) and [mobile onboarding](screenshots/selsocsoc-town-mobile.png) | Desktop 800 × 480, mobile 390 × 844. The actual town scene reported cottage x values −7.6 and 8.6, easel (12, 8), dab (10, 9). Two simulated zone entries emitted one Gideon event. |
| [Gideon in the roster](screenshots/npc-showcase.jpg) | Manifest v8 had 14 NPCs and 42 accessories. Used the existing character. |
| [Lighting](screenshots/lights.jpg) | The spring test entry was locked until a simulated ownership response. The real player overlay loaded the downloaded 2240 × 1120 image. |
| [Editor](screenshots/plaza-editor.jpg) and [mobile editor](screenshots/plaza-mobile.jpg) | Imported sequence, downloaded and compared parsed JSON with the original. Preserved ID, beats, camera and dialogue. |
| [Game intro](screenshots/gideon.jpg) and [portrait player](screenshots/portrait-intro.jpg) | Desktop skip and normal end. A separate portrait harness ran the actual cinematic player with its query parameter. |
| [Dialogue](screenshots/dialogue.jpg) | The exported pack loaded in town. Selecting the first choice advanced to the expected Lyla line. Keyboard movement and rendered frames advanced afterward. |
| [Audio](screenshots/audio-sampler.jpg) | Catalog audition, loop, volume and stop passed. Run node scripts/playwright-audio-fallback.mjs with the same AUDIT_URL and AUDIT_CHROMIUM to inject a failed home track in an isolated browser page. Plaza playback advanced at 18% volume with looping and stopped on mute. |

### Regressions found through the UI

- The old test waited for town entry before choosing guest and Play. On a fresh offline profile the account reset also blocked the ceremony. The test seeds the migration version only in the disposable context.
- [Welcome help remained open](screenshots/skip.jpg) 60 seconds after Skip. The input guard excluded the help dialog. After correction the dialog and ceremony both closed.
- Layout application exposed ten uncaught calls to the missing window.__snugEnsureDockRow helper in Garden and Build. Both buttons now reach the existing dock fan.
- The original tree-oak.glb lacks buffer indices on views 3 and 4. Four plaza trees failed at GLTFParser.loadBuffer. Both cinematic loaders resolve these views in memory. Strict inspection flags the source issue.
- [Render Studio startup failure](screenshots/diag-render-studio.jpg) reported “THREE.CapsuleGeometry is not a constructor”. The bundled Three version now uses a lathed profile with the same radius and length.
- At 1200 × 800 the editor stage measured 718 × 1520 and put the actor below the viewport. It now measures 718 × 493. Narrow screens preserve a minimum horizontal field of view.
- The final desktop run recorded no uncaught errors, unexpected console issues or HTTP error responses. Existing Three duplicate import, Clock and shadow-map deprecation warnings remain visible in the test log.

### Actual Render Studio downloads

The hard-coded list excluded Mayor Mayor, Gideon and Kyle, and random selection could return undefined. The picker now offered all 14 manifest entries plus the blank player. The [Gideon full portrait](screenshots/portrait-export.png) and [Gideon and Lyla ensemble](screenshots/group-export.png) are unedited 1024 × 1024 PNG downloads. The existing peg rig shows visible seams at the neck and base and a segmented edge around the head. No artwork or original mesh files were changed.

The graphics checks are functional verification on software WebGL. The builder exports, real-device performance, live multiplayer and persisted inventory are outside these results.

[Second pass with browser exports, measurements and screenshots](second-pass.md)

[Release checklist and furnished-home QA](readiness.md)
