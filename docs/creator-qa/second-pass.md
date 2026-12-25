# Creator Suite second pass

Chromium with disposable storage, local review code and isolated game modules. No live save, production override, or deployment. All repositories use lotty/creator-suite-2026-12-25.

## Navigation and handoffs

- [Hub at 390 × 844](screenshots/hub.jpg) displayed the public game manifest v8 with 14 NPCs. This measures the repository version only. All ten registry targets returned HTTP 200 and the expected page titles. Clicked each Open button and checked popup destinations using captured public HTML with scripts disabled. Separately followed Hub → Audio Sampler → Dialogue Scripter with review builds routed at those URLs. Five tool menus fit a 667 × 375 viewport.
- [Dialogue Scripter](screenshots/dialogue-mobile.jpg) at 4d8d4a0 downloaded selfie-social-society-dialogue.json. Served those exact bytes to the game dialogue player via ?dialogue=selfie-social-society-dialogue:newspaper-photo and followed “Make it official” to the next line. Changing version to 99 used to overwrite the draft. Both readers now reject it. Missing versions and numeric or string 1 still work.
- Audio Sampler d7c1d61. Loop Sequencer → Save as new slot (home) → Export game music pack produced an invalid month and day in both ZIP headers. The new export uses 1980-01-01 and passed unzip -t. Routed its unchanged home.wav (1,234,844 bytes, seven seconds) to snug-audio.js in home mode and observed playback with loop enabled. These handoffs simulate file installation without publishing.
- Render Studio a801ee9. The original peg radius was 0.40 and the studio capsule radius is 0.29. Collar and hem radii of 0.372 and 0.415 and the old body stitching left detached lines. Hide these decorations only on substitution. The original model, proportions and head stitching remain unchanged. Compare [portrait before](screenshots/portrait-export.png) and [after](screenshots/portrait-fixed.png), [group before](screenshots/group-export.png) and [after](screenshots/group-fixed.png). These are UI downloads.

## Object scale and malformed assets

[Catalog easel beside reference avatar](screenshots/scale.png). The original second primitive referenced vertices 32 through 63 with only 32 available. Five of six parts needed local indices. Only index bytes changed. The unmodified fixture fails strict inspection with “Mesh index exceeds POSITION count.” Tests also cover nonfinite coordinates, missing views and invalid indices. Binary stream checks cover ordinary embedded data, with no claim of complete glTF conformance for compressed or sparse streams.

The repaired easel has 84 triangles in 6,420 bytes. At unit scale its dimensions are 0.72 × 1.80 × 0.647 m against the 2.192 m avatar. The authored minimum Y of −0.07 m remains. Gideon's flag measured 0.893 m tall with 774 triangles in 29,204 bytes. Both pass strict checks. This compares checked-in assets through the loader, without testing placement in a saved home or claiming a fresh Object Creator export.

Run from the game checkout with a local static server at port 8191 and Chromium installed.

```sh
npm run build
npm run test:creator-suite
node scripts/check-creator-glb.mjs --strict assets/furniture/easel.glb assets/npc-accessories/flag.glb
AUDIT_URL=http://127.0.0.1:8191 AUDIT_OUTPUT_DIR=/tmp AUDIT_CHROMIUM=/usr/bin/chromium AUDIT_SOFTWARE_GL=1 node scripts/playwright-creator-scale.mjs
```

## Remaining inputs

All 27 face PNGs, 27 outfit PNGs and older roster keys map to the existing 14 IDs. Kyle is already registered. The generic reference rig, props, accessories and replacement slots establish no unused named character. A new registration needs an approved name and matching original face, outfit and compatible rig with documented provenance. Keep the existing Gideon example opt-in. World Editor and Object Creator still require their unavailable plan/build/audit/submit builder. See the [handoff](README.md).
