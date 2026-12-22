# audio-spike

Throwaway app. It tests whether an Expo app can play a playlist of short recitation
clips on a locked iPhone, and pause and resume from the lock screen.

```bash
npm ci
npm run check   # type check and log tests
npm run web     # check the screen only; web says nothing about locked playback
```

The iOS app is built unsigned by the manual workflow in `.github/workflows/ios.yml`.
