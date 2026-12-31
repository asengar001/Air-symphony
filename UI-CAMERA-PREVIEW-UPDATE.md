# Air Symphony camera preview UI update

- The live camera feed now appears in a compact preview panel above the instrument controls in the right sidebar.
- Hand skeleton landmarks are drawn over the camera preview.
- The main performance canvas no longer renders the camera video; it remains dedicated to strings and interaction effects.
- The Camera control hides/shows the preview without stopping hand tracking.

## Build and deploy on Windows

Run these commands from the project root in the VS Code terminal:

```powershell
npm install
npm run build
npm test
npm run deploy
```

The build step regenerates `public/src/app.bundle.js` from `public/src/app.js` before deployment.
