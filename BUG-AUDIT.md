# Air Symphony gesture and project audit

## Fixes applied

1. Added the missing `DEFAULT_ZONES` and `loadZoneSettings()` definitions. The custom-zones app previously referenced both without defining them, which could stop the app during startup.
2. Reworked thumb validation: optional MediaPipe visibility/presence scores are checked when available, and geometric checks reject implausible thumb chains and thumb tips estimated deep inside the palm. Thumb display uses the raw current landmark so smoothing cannot leave a stale-looking marker.
3. Pinch detection now uses raw thumb/index landmarks and a palm-relative distance with hysteresis. This avoids smoothing delaying the pinch and makes the threshold scale with camera distance.
4. Two-hand drawing now records the widest separation during a gesture and uses those endpoints on release. A short pinch/release that never stretches far enough does not create a string.
5. Added clear status guidance when fewer than two hands are detected. The camera gesture requires two hands; a one-hand camera view cannot complete the two-hand draw gesture.
6. Fixed the pointer handler guard so mouse/touch drawing is active only in touch/mouse mode, not while camera mode is running.
7. Cleared stale hand/pinch state sooner after a hand leaves view.
8. Added automated tests for visible/occluded thumb geometry and pinch recognition/rejection.

## Important limitation

MediaPipe HandLandmarker normalized landmarks do not provide a dependable physical-visibility signal in every browser/runtime version. The thumb filter combines optional confidence metadata and geometry; it reduces phantom markers but cannot prove that a thumb is physically visible in every occlusion or camera angle. Test with the actual camera and lighting.

## Camera gesture

1. Keep both hands inside the camera frame.
2. Pinch thumb and index finger on both hands.
3. Keep both pinches held and move the hands apart.
4. Release both pinches. One string is created using the maximum separation reached.

If the status says `Show both hands to draw a string`, only one hand is currently being detected. Move the second hand fully into frame and improve lighting if needed.

## Validation performed

- `node --check public/src/app.js`
- `node --check public/src/music.js`
- `node --test`: 13 tests pass
- HTML ID references checked against `public/index.html`: no missing IDs
- Full `npm install` could not be completed in this environment (install timed out), so a production bundle/deployment was not verified here.
