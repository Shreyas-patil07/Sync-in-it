# Android changelog

## 0.6.0 — 2026-12-19

- Add persistent Light and Dark appearance modes to the native Android app.
- Place the theme switch immediately after the Sync In It brand in the app header.
- Support tap-to-toggle and horizontal dragging, with sun/moon indicators and the active mode label.
- Animate the thumb and app palette over 750 ms, including backgrounds, cards, text, input fields and system bars.
- Persist the selected appearance across app restarts.
- Apply the AndroidX Media3 opt-in marker consistently so the release lint task can validate the playback service and ViewModel.

### Compatibility

- Package: `com.syncinit.mobile`
- Minimum Android: 8.0 (API 26)
- Version code: 18
