# QA Review Log — The Khedut Dark Emerald Product Explainer

## Visual, Lint & Safe-Zone Audits Passed

| ID | Scope | Finding | Resolution |
| --- | --- | --- | --- |
| E1 | Both | Shared external `khedut-kit.css` styled `#root` directly (`subcomposition_root_styled_by_class` + `subcomposition_linked_style_names_root_id`) | Moved `#root` background/typography inline per scene template and kept reusable UI chrome classes inside `khedut-kit.css` — verified `0 errors, 0 warnings` in `hyperframes lint --json` on both `16x9/` and `9x16/` |
| E2 | Both | Scene 02 Beat 1 dummy `fromTo` tween overlapped exit tween on opacity | Replaced initial `fromTo` with `style="opacity:1;"` and single `tl.to(..., 1.85)` exit fade |
| E3 | 16x9 | Scene 05 Part A/B mid-cut crossfade softened `35.5s` contrast; Scene 06 right modules delayed entrance | Tightened Part A exit (`4.1s`) + Part B entry (`4.35s`) and staggered Scene 06 card entrances early (`0.15s–0.85s`) with active emerald border highlights |
| E4 | 9x16 | Scene 01 `"ARE WE READY FOR THE FUTURE?"` touched TikTok right margin; Scene 03 mobile hero clipped CTA below fold | Constrained `.hook-center` (`right: 296px`) inside TikTok/Shorts safe area and expanded `.mini-web` container (`470px`) to frame full CTA buttons |
| E5 | Audio | Electronic BGM (`Electronic Ambient 02`, `tyops`) + 8 Hindi neural voiceovers (`hi-IN-MadhurNeural`) + `Sci-Fi Sensors` scan SFX | Every Hindi VO segment ends `>= 0.62s` before scene cuts (`vo_01`..`vo_08`), explicitly pronouncing `"The Khedut"` cleanly in English |
