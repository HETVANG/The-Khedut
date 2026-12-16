# QA Review Log — The Khedut Official Brand Film

## Visual & Static Audit Findings Fixed

| ID | Project | Severity | Finding | Fix Applied |
| --- | --- | --- | --- | --- |
| R1 | 16:9 | P0 | `data-src` was ignored by HyperFrames composer (`composition_unmounted` + blank sweep) | Switched to `data-composition-src` + added explicit `id` attributes on every composition and audio clip |
| R2 | 16:9 | P0 | `fromTo` exit tweens on Scene 4 Beat Panels triggered GSAP `immediateRender`, causing Panel 4D to paint over 4A/4C | Replaced `fromTo` exits with `tl.to(...)` and kept Beat 4A at `opacity: 1` on entry (`t = 0`) |
| R3 | Both | P1 | Subcomposition root class selectors failed HyperFrames CSS scoping (`subcomposition_root_styled_by_class`) | Normalized every scene root element to `#root` selector |
| R4 | Both | P1 | Layout-triggering tweens (`letterSpacing`, `top`) flagged `gsap_non_transform_motion` & `"Nirmala UI"` lacked `@font-face` | Switched to GPU transforms (`scale`, `y` translate) and bundled Google Fonts Indic families (`Noto Sans *`) |
| R5 | Both | P1 | Beat 4D (`43.25–48.88s`) had `5.63s` stillness; Closing URL pill `27px` fell `1px` under `28px` phone readability floor | Added progressive emerald highlight cascade across all 12 Indian language pills (`19.2s–22.5s`) and bumped `.url-pill` to `28px` |
| R6 | 9:16 | P1 | Beat 4A phone bezel pushed green hero caption card below bottom crop; several cards approached TikTok/Shorts safe edges | Set explicit safe `.phone-bezel` height (`740px`) and aligned all vertical cards within `left: 124px; right: 280px` above `y = 1235px` |
