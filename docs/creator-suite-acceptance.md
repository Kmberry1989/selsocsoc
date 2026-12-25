# Creator Suite: linked-authoring milestone

This pass preserves the existing deployed game and live authored layout. Test in
an isolated workspace, without using any real player's saved town or profile.

## Checks
- `npm run build` (includes the runtime world-layout contract).
- `npm run test:creator-suite` (layout/scene, layer behavior, GLB, audio).
- `node tests/npc-mayor-gideon.test.js`, `node tests/lyla-studio.test.js`.
- `node scripts/check-creator-glb.mjs --strict candidate.glb`.
- `npm run test:town-smoke` on a graphics-enabled browser.

## Existing NPC / opt-in event flow
1. Use NPC Showcase to select a real roster member. Check the manifest version,
   accessory slot and face/outfit paths. Use the existing Gideon asset for this
   fixture; it does not register a new NPC or replace existing art.
2. In World Editor, import the current `assets/world/default-layout.json`.
   Move `easel-plaza-01` by +1m and use the optional existing
   `assets/world/examples/plaza-welcome.layout.json` fixture as reference.
3. Export a partial v1 layout. Intercept `assets/world/layout.json` in an isolated
   game test, or use a disposable local checkout. Verify the real scene easel
   moves and a neighbor remains unchanged, the biome dab appears, and the
   dialogue zone fires once on entry. Do not change the live layout.
4. Play the example cinematic with `?cine=gideon-town-welcome` in a local town.
   Verify the face/outfit, pose, caption, skip and normal end, and restored
   player controls.
5. For a new NPC, obtain the approved identity and original face/outfit assets
   before creating a roster entry. Validate unique ID, actual assets, and paths;
   do not silently invent new canon.

## Builder-only handoff
The separate World Editor and Object Creator repositories require the
web-artifact builder's plan/build/audit/submit interface. If that builder is
available:
- World Editor: adopt the current 199-object shipped layout; expose validation
  issues before export, mark unknown IDs as preview-only, preserve the draft
  on invalid import, and verify the fixture above in the game.
- Object Creator: add file-size/triangle/embedded-asset validation to GLB export
  and a true avatar scale reference. Use the game-side checker and load a single
  sample prop in the actual town.
Do not hand-edit their generated artifacts or claim a builder submission from a
source-only patch.

Browser results, screenshots, opt-in replay steps and builder prompts are in [Creator QA](creator-qa/README.md).
