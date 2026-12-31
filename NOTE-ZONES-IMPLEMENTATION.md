# Air Symphony – Horizontal Note Zones

## Behaviour
- Note zones are optional and disabled by default, preserving the original string-note behaviour.
- When enabled, the canvas is divided into 4, 6, 8, or 12 equal horizontal bands.
- A string pluck uses the vertical canvas position where the moving fingertip crosses the string to select the note assigned to that band.
- String creation, string length, retuning, and the existing string note remain unchanged. Turning note zones off restores the original string note playback.
- Users can assign each zone a chromatic note from C3 through C6 and adjust overlay visibility.
- Settings persist in localStorage on the current device.

## Controls
Open **Note zones** in the studio toolbar. Enable the feature, choose the number of bands, assign notes from top to bottom, and adjust visibility. Reset restores the default eight-zone C-major layout and disables the feature.

## Build and deploy
Run `npm install`, `npm run build`, `npm test`, then `npm run deploy`. The build command regenerates `public/src/app.bundle.js`, which is the file loaded by `public/index.html`.
