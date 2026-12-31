# Air Symphony

A browser-based gesture-controlled virtual string instrument. The camera, hand tracking, rendering and audio run in the browser; no application backend or database is required.

## Features

- Responsive desktop and mobile layout.
- Two-hand pinch-and-stretch gesture to create virtual strings.
- Pinch with one hand near a string endpoint and move to retune its pitch in camera mode.
- Finger sweeps across strings trigger notes.
- Pitch follows string length; pluck speed affects loudness.
- Sampled acoustic-piano mode with a synthesized fallback, plus plucked-string mode.
- Mouse/touch fallback, song layout, themes, camera visibility toggle.
- MediaPipe Hand Landmarker with GPU-to-CPU fallback.
- Camera video is processed locally and is not uploaded by this application.

## Deploy to Cloudflare Workers (static assets)

This project uses Cloudflare Workers Static Assets. The Worker serves the files in `public/`; there is no server-side application code.

### Option A: Deploy from your computer

1. Install Node.js 20 or later.
2. Extract this project and open a terminal in the project folder.
3. Install dependencies:

   ```bash
   npm install
   ```

4. Log in to Cloudflare:

   ```bash
   npx wrangler login
   ```

5. Deploy:

   ```bash
   npm run deploy
   ```

6. Wrangler prints your `https://<worker-name>.<account-subdomain>.workers.dev` address. Open it on desktop or mobile and allow camera permission.

### Option B: Cloudflare dashboard upload

For a dashboard-only deployment, create a **Workers & Pages → Create → Worker** project and use the Static Assets upload/deploy workflow supported by your dashboard. Upload the contents of the `public` folder as the static assets directory. The recommended, repeatable method is the Wrangler deployment above because it reads `wrangler.jsonc` and publishes the assets configuration automatically.

## Local preview

The app is plain HTML, CSS and JavaScript modules. You can preview the `public` directory using any local static server. For example:

```bash
npx wrangler dev
```

Then open the local URL printed by Wrangler. Camera access is allowed on localhost.

## Controls

- Camera mode: pinch with both hands and move apart to draw a string; open your hands to release it; pinch with one hand near either endpoint and move to retune; flick an open fingertip across a string to play.
- Touch/mouse mode: drag to draw a string; swipe across it to play; drag a string endpoint to retune.
- Undo, clear, load a preset, switch sound, change theme, toggle camera and exit using the control dock.

## Browser requirements and limitations

- Use a current Chrome, Edge or Safari browser with camera permission enabled.
- Camera access requires HTTPS on deployed sites. `localhost` is also considered a secure context for development.
- MediaPipe's JavaScript/WASM runtime and hand-landmark model are downloaded from Google's and jsDelivr's public CDNs on first camera start. Piano audio samples are also fetched on demand from a public soundfont host; an internet connection is required for these features. If samples cannot load, the piano mode falls back to synthesized audio.
- Hand tracking runs on the browser main thread in this initial build. Performance varies by device; the CPU fallback is supported when GPU delegation is unavailable.
- Mobile browsers may limit camera frame rate or processing speed. Landscape mode gives more room for the instrument.
- Audio starts only after a user interaction, as required by browser autoplay policies.

## Tests

```bash
npm test
```

## Credits and licensing

Air Symphony is an independent implementation inspired by the interaction concept of [Air Strings](https://github.com/AlapanMondal/air-strings). It does not include that repository's source files. Piano samples are loaded at runtime from a public FluidR3_GM soundfont mirror; review the soundfont source's licensing and hosting terms before commercial distribution. Hand tracking is provided by [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker). Review the respective third-party terms for the services and model assets you use.


## Instrument selection

The performance dock includes five selectable instruments: Piano (sampled acoustic-grand-piano audio with a local synthesized fallback), Harp (bright plucked tone), Guitar (warm nylon-style pluck), Synth (bright sawtooth lead), and Strings (slow-attack bowed tone with vibrato). Select an instrument at any time; the choice applies to the next note played. The four synthesized instruments use the browser Web Audio API and do not require sample downloads.
