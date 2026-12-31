# Air Symphony — Consolidated Project

A browser-based, gesture-controlled virtual instrument studio for desktop and mobile.

## Included

- Premium single-page homepage and responsive studio UI.
- Piano, Harp, Guitar, Synth and Strings instrument choices.
- Camera hand tracking with locally bundled MediaPipe JavaScript/WASM assets.
- Two-hand pinch/stretch string creation with a one-string-per-continuous-gesture lock.
- Thumb landmark geometry/confidence filtering and pinch gating to reduce phantom thumb dots and false pinches.
- Adaptive landmark smoothing and user calibration for pinch sensitivity and movement response.
- Mouse/touch fallback, plucking, retuning, themes, camera visibility, and help/calibration dialogs.
- Cloudflare Workers Static Assets configuration.

## Requirements

- Node.js 20 or newer (Node.js 22 LTS recommended).
- npm and a Cloudflare account for deployment.
- Camera permission and HTTPS (localhost is also allowed) for camera mode.

## Install and test

```bash
npm install
npm test
```

## Local development

```bash
npm run dev
```

Wrangler builds the browser bundle and copies MediaPipe WASM assets into `public/`. On first build, `scripts/build.mjs` downloads the hand-landmarker model from Google storage into `public/models/hand_landmarker.task`.

## Deploy

```bash
npx wrangler login
npm run deploy
```

The deployment output includes the `workers.dev` URL. To use `air-symphony.bugcapture.in`, configure that custom domain in the Cloudflare Worker dashboard (Workers & Pages → air-symphony → Settings → Domains & Routes → Add Custom Domain). Do not change the apex domain or existing website DNS records; add only the requested subdomain to this Worker.

## GitHub

After local tests and deployment are successful:

```bash
git add .
git commit -m "Consolidate Air Symphony final features"
git push origin main
```

## Important behaviour and limitations

- Camera frames are processed in the browser; this app does not upload camera video to an application backend.
- MediaPipe hand landmarks are model estimates. A single RGB camera cannot prove physical visibility of an occluded thumb in every frame. The thumb filter combines available landmark confidence (when provided) with geometric plausibility checks; it reduces phantom markers but cannot guarantee perfect occlusion classification.
- Lighting, camera focus, motion blur, camera angle and device performance affect tracking. Test in soft, even light with hands fully in frame.
- Piano/audio sample availability can depend on the browser's network access; synthesized audio fallback is used when samples cannot be loaded.
- Live camera testing on the target desktop/mobile devices is still required after deployment.

## Tests

```bash
npm test
```

The included automated tests cover the music geometry and note mapping utilities. They do not replace real camera/gesture testing.

## Camera gesture troubleshooting

Air Symphony's camera string-drawing gesture requires **two hands detected at the same time**. Pinch thumb and index finger on both hands, keep both pinches held while stretching the hands apart, then release. The preview records the maximum separation reached during the gesture and creates one string if the stretch is long enough.

If the studio status says `Show both hands to draw a string`, the camera currently sees only one hand. Move the second hand fully into the camera frame. The mouse/touch mode remains a one-pointer drag alternative.

Thumb markers are gated by optional confidence metadata (when supplied by MediaPipe) and geometric checks. This reduces false thumb dots, but a 2D/3D landmark model cannot guarantee physical visibility in every occlusion or camera angle.

See `BUG-AUDIT.md` for the changes and validation limits in this update.
