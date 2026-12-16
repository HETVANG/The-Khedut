# THE KHEDUT — Production Specification

## Technical Parameters
- **Projects**:
  - `16x9/`: `1920 × 1080`, `30 fps`, `65.0s` (`1950 frames`) → rendered to `the-khedut-premium-explainer-16x9.mp4`
  - `9x16/`: `1080 × 1920`, `30 fps`, `65.0s` (`1950 frames`, TikTok/Reels/Shorts safe bounds `x: 120..888 / <=780 bottom`, `y: 290..1248`) → rendered to `the-khedut-premium-explainer-9x16.mp4`
- **Brand Color System**:
  - Deep Background: `#030805` / `#0C2014`
  - Dark Forest Surface: `#153621` / Dark Slate Glass `rgba(15, 23, 42, 0.84)`
  - Primary Forest Green: `#245B38`
  - Leaf Highlight Accent: `#A5C96A`
  - Secondary Dawn Accent: `#E6EFE4` / `#FCD34D` (used sparingly for meteorological highlights)
  - Crisp Text: `#FFFFFF` on dark surfaces, `#153621` inside bright highlight badges
- **Typography**:
  - Display: `Outfit` (`700`, `800`)
  - Body/UI: `Inter` (`400`, `500`, `600`, `700`)
  - Indic Scripts (Google Fonts): `Noto Sans Devanagari`, `Noto Sans Gujarati`, `Noto Sans Bengali`, `Noto Sans Gurmukhi`, `Noto Sans Tamil`, `Noto Sans Telugu`, `Noto Sans Kannada`, `Noto Sans Malayalam`, `Noto Sans Oriya`

## Reusable Component Architecture (`compositions/components/khedut-kit.*`)
1. `AnimatedText`: Kinetic slide-up + scale reveals (`expo.out` entrance, crisp `>= 28px` body floor).
2. `GlowBackground`: Layered emerald radial spotlight orbs + deterministic field-particle array + horizon perspective grid.
3. `FloatingDashboard`: 3D glassmorphic Chrome/Web container (`perspective(1400px)`) with crisp hairline emerald rim.
4. `SmartphoneMockup`: Dark hardware bezel frame with dynamic screen mount.
5. `FeatureCard`: Faithful dark-slate UI cards matching `Landing.tsx` & module `.tsx` designs.
6. `ScannerAnimation`: GPU `translateY` emerald beam + corner reticle markers over crop photography.
7. `DataChart`: Self-drawing SVG sparklines (`strokeDashoffset`) + NPK horizontal gauge meters.
8. `LogoReveal`: 3D-scaled emblem entrance with subtle radial rim illumination.
9. `CinematicTransition`: Deterministic iris clip wipes, directional blur pans, and 3D depth pulls between scenes.

## Audio Mix Architecture
- **Track 1 — Electronic Ambient Music**: Openverse CC-BY `"Electronic Ambient 02"` (`tyops`, `484302`), normalized to `-16 LUFS`, bed level `volume="0.14"` (gently ducked to preserve clarity of Hindi speech).
- **Track 2 — Hindi Narration**: `hi-IN-MadhurNeural`, 8 normalized `-16 LUFS` WAV segments aligned inside every exact scene window with `>= 0.6s` clean margins.
- **Track 3 & Track 4 — Sound Design**: Bundled Pixabay SFX + Openverse CC0 `"Sci-Fi Sensors"` scanner pulse (`chime`, `impact-bass-1`, `impact-bass-2`, `whoosh-cinematic`, `whoosh-short`, `digital-scan`, `click-soft`, `ping`, `pop`, `notification`, `sparkle`), levels `0.22–0.32`.
