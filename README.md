# LimitLight

**The light that watches your AI limits.** Free and open source (MIT), made by
[ExpoXR](https://expoxr.com).

| Platform | Folder | What it is | Status |
|---|---|---|---|
| Windows | [`windows/`](windows/) | Floating pill + tray app (Electron) | 1.4.0, see [windows/README.md](windows/README.md) |
| Android | [`android/`](android/) | Phone app with home-screen widgets | planned |
| Wear OS | [`wearos/`](wearos/) | Tile and complications, fed by the phone | planned |

Roadmap: [`PLAN.md`](PLAN.md). Changes: [`CHANGELOG.md`](CHANGELOG.md).

## Design system

LimitLight uses the ExpoXR design system (`website/Design/system/tokens.css`, contract in the root
`Design-full.md`, product key `limitlight`). These files are generated and must never be edited by
hand:

- `windows/renderer/expoxr-system.css` and `windows/renderer/fonts/*`
- `android/core/src/main/kotlin/com/expoxr/limitlight/core/design/ExpoTokens.kt`

Change the canonical source, then run `npm run design:sync && npm run design:check` in `website/`.
