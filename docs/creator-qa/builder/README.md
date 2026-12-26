# Builder regression handoff

Use a disposable review copy of each pinned revision. Follow plan → build → audit → submit through the supported builder only. Keep production unchanged. These are inputs and game-side checks. No editor submission or real editor download has been verified in this pass.

Run from the game checkout with dependencies installed. Put downloads outside the checkout. Start a loopback server in a separate shell with `python -m http.server 8124 --bind 127.0.0.1`. For trusted local files on Linux use

```sh
export AUDIT_URL=http://127.0.0.1:8124 AUDIT_CHROMIUM=/usr/bin/chromium AUDIT_SOFTWARE_GL=1
unset AUDIT_EXPORT_DIR
node scripts/check-builder-fixtures.mjs
```

## World Editor

[Import and validation](https://github.com/Kmberry1989/selsocsoc-world-editor/blob/429a36a6985b4a6add07cf13e0659816ee72f198/index.html#L827-L836) assign a replacement layout before checking the contract. Numeric conversion turns null into zero. Export rewrites header fields, so a clean-looking header alone cannot prove rejection.

**Builder request.** Parse into a temporary candidate and validate raw values against the game's [v1 contract](../../../assets/world/layout-contract.mjs) before normalization or any state changes. Report the failing field or ID. Reject duplicate IDs, wrong format, wrong version, wrong units and null height. Retain valid zero heights. Accept partial object sets with optional layers omitted. Preserve supplied layers. Keep the last valid draft exportable.

1. Open [partial.json](partial.json) using Open. It has only the southwest cottage and no optional layers. Export a baseline. Check x = −7.6 and y = 0. The game supplies the other 198 objects.
2. Open [the layered plaza fixture](../plaza-cottage.layout.json) and export it as /tmp/baseline.json. Confirm its easel, biome dab and trigger survived. Try [format](reject-format.json), [version](reject-version.json), [units](reject-units.json), [duplicate](reject-duplicate.json), [null](reject-null.json) and [combined](reject-combined.json) separately through Open. Each includes a changed x = −6.6 to expose replacement. Expect an error, no success toast and unchanged selection, source, viewport, layers and undo state. After each failure export as /tmp/after-FIELD.json. Compare parsed content below. Repeat a failure with a selected unsaved edit and verify dirty state and undo before exporting.
3. Save the actual successful layered download unmodified. Route it only in the disposable browser. Confirm southwest x = −7.6, southeast x = 8.6 and both z = −7.2. The full smoke test also requires the easel and trigger, so use the layered export here.

```sh
node scripts/check-builder-fixtures.mjs layout /tmp/baseline.json /tmp/after-*.json
AUDIT_LAYOUT=/tmp/baseline.json AUDIT_OUTPUT_DIR=/tmp/town-review node scripts/playwright-town-smoke.mjs
```

## Object Creator

[Recipe import](https://github.com/Kmberry1989/selsocsoc-object-creator/blob/3311850216c8e540fa3a777444cea504063e3c6d/index.html#L546-L554) supports native JSON. [GLB export](https://github.com/Kmberry1989/selsocsoc-object-creator/blob/3311850216c8e540fa3a777444cea504063e3c6d/index.html#L558-L568) currently adds every part to the default scene. A custom extras.visible flag does not hide that geometry in the game's standard loader.

**Builder request.** Keep both parts editable in the recipe. Establish whether the eye means viewport only or exclusion from the active exported scene using documented product intent before changing semantics. If unresolved, record the discrepancy and leave behavior unchanged. If viewport only, explain it beside export. If exclusion is confirmed, keep hidden parts out of active geometry and its bounds without losing recipe state.

1. Choose Import recipe → [visibility.object.json](visibility.object.json). Base is visible. Marker sits above it and is hidden. Choose Recipe, save as /tmp/roundtrip.object.json, reimport the download and confirm the eye state. Export GLB as /tmp/hidden.glb. Show Marker and export /tmp/shown.glb.
2. Run the following checks. The rock is a downstream loader control only. Never supply it to Import recipe. Compare the printed active mesh names, triangle totals, visibleExtra values, measured heights and each scale.png beside the original 2.192 m avatar. Generated IDs may differ.

```sh
node scripts/check-builder-fixtures.mjs recipe /tmp/roundtrip.object.json
for file in assets/environment-props/props/rock-cluster.glb /tmp/hidden.glb /tmp/shown.glb; do
  node scripts/check-creator-glb.mjs --strict "$file" || exit 1
  AUDIT_GLB="$file" AUDIT_OUTPUT_DIR="/tmp/$(basename "$file")-review" node scripts/playwright-creator-scale.mjs || exit 1
done
```

A visible Base alone measures 1 m and 12 triangles. With Marker active the pair measures 2 m and 24 triangles. The pinned code predicts the latter for both exports. Record actual results and the approved visibility rule before submission. Attach both downloads, recipe, scene reports and screenshots to the review.
