# Review checklist

Review only. No deployment or live account tests. For a local preview serve the matching checkout with `python -m http.server 8080 --bind 127.0.0.1` and open [the local root](http://127.0.0.1:8080/). Hub links point to public deployments. Use isolated routing for review builds.

## Reviewed code revisions

Repository | Review branch | Tested revision
---|---|---
audio-sampler | [review](https://github.com/Kmberry1989/selsocsoc-audio-sampler/tree/lotty/creator-suite-2026-12-25) | [d7c1d61](https://github.com/Kmberry1989/selsocsoc-audio-sampler/commit/d7c1d61660fab0baf38d038889293751dd44cfed)
cinematic-studio | [review](https://github.com/Kmberry1989/selsocsoc-cinematic-studio/tree/lotty/creator-suite-2026-12-25) | [8faaa2a](https://github.com/Kmberry1989/selsocsoc-cinematic-studio/commit/8faaa2a2fbf4500e46105e5caf213cf4ffa1cfa7)
dialogue-scripter | [review](https://github.com/Kmberry1989/selsocsoc-dialogue-scripter/tree/lotty/creator-suite-2026-12-25) | [4d8d4a0](https://github.com/Kmberry1989/selsocsoc-dialogue-scripter/commit/4d8d4a0acad91cad7542139289185d198021351b)
npc-showcase | [review](https://github.com/Kmberry1989/selsocsoc-npc-showcase/tree/lotty/creator-suite-2026-12-25) | [338f4a2](https://github.com/Kmberry1989/selsocsoc-npc-showcase/commit/338f4a2f399003887949fc47e39d6a6919bbc650)
outfit-painter | [review](https://github.com/Kmberry1989/selsocsoc-outfit-painter/tree/lotty/creator-suite-2026-12-25) | [f3eb20e](https://github.com/Kmberry1989/selsocsoc-outfit-painter/commit/f3eb20ea386304587c8c5902da161e483231ebea)
render-studio | [review](https://github.com/Kmberry1989/selsocsoc-render-studio/tree/lotty/creator-suite-2026-12-25) | [a801ee9](https://github.com/Kmberry1989/selsocsoc-render-studio/commit/a801ee92807a104df949564c9b6aa27fa2479c1d)
selsocsoc | [review](https://github.com/Kmberry1989/selsocsoc/tree/lotty/creator-suite-2026-12-25) | [db6a820](https://github.com/Kmberry1989/selsocsoc/commit/db6a82071f02800470547c9e541765bccf3dc1ec)
suite-hub | [review](https://github.com/Kmberry1989/selsocsoc-suite-hub/tree/lotty/creator-suite-2026-12-25) | [38ef544](https://github.com/Kmberry1989/selsocsoc-suite-hub/commit/38ef544347752e0af658994a5027bb105ace345c)

## Gates

- [x] [Town, welcome and opt-in Gideon fixtures](README.md#local-game-replay) and [actual editor handoffs](second-pass.md) checked in Chromium.
- [ ] [World Editor](https://github.com/Kmberry1989/selsocsoc-world-editor) — use the supported builder on a review copy. Plan → build → audit → submit with the [cottage fixture and rejection tests](README.md#world-editor-change-request). Recheck both cottages with that export.
- [ ] [Object Creator](https://github.com/Kmberry1989/selsocsoc-object-creator) — plan → build → audit → submit in the supported builder using the [reference scale and validation prompt](README.md#object-creator-change-request). Strict-check the exported GLB and compare its in-game size.

Neither builder was available here. No generated builder artifacts changed.

## Furnished home

- [x] 390 × 844 Chromium touch emulation, software WebGL. Enter Cyclical City → My Home → shells → Meadow Market. The separate Decorate button opens wall tools.
- [x] The [original shop](screenshots/home-missing.jpg) listed only three furniture items. The core catalog never populated its furniture array. After connecting the existing manifest loader, [floating shortcuts overlapped the shop](screenshots/home-shop.jpg). They now disappear while shopping. The [final shop](screenshots/home-restored-shop.jpg) uses the authored Artist's Easel label and keeps the original pricing order.
- [x] [Plant Pal alone](screenshots/home-before.jpg) → [tap Place](screenshots/home-market.jpg) → [two items](screenshots/home-placed.jpg) → full browser reload → [same plant and easel](screenshots/home-restored.jpg) → tap Placed → [plant alone](screenshots/home-removed.jpg). The mock house saved plant-pal in slot 0 throughout and easel in slot 1 until removal. At reload the easel scene node returned to (−1.2, 0, −3.8).
- The renderer uses ordered slots, ignoring the placeholder position stored on the house document. Furniture toggles immediately. There is no pending placement to cancel or manual furniture movement or rotation. Camera controls are separate.
- Only the test substitutes local records for the auth and Firestore calls in the browser response. Offline notices are expected. Real account sync, other players' views and physical devices remain unverified. No Firebase access is needed.

For the isolated check, serve the game checkout with `python -m http.server 8123 --bind 127.0.0.1` and run `AUDIT_CHROMIUM=/usr/bin/chromium node scripts/playwright-home.mjs` in another shell. The harness opens [the loopback game](http://127.0.0.1:8123/) in disposable storage, blocks external requests and WebSockets, and prints the screenshot directory. The mock depends on this revision's bundled function signatures.
