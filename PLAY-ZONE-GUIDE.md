# Air Symphony — Play Zone

The studio toolbar now includes three Play Zone controls:

- **Zone** toggles the highlighted play area on and off.
- **Edit zone** enters edit mode. Drag inside the rectangle to move it; drag any of its four corner handles to resize it.
- **Reset zone** restores the default rectangle. It is visible only while edit mode is active.

The play zone is a visual guide only. It does not restrict hand tracking, string creation, plucking, or retuning. Its enabled state and rectangle are saved in local storage on the current device/browser.

## Build and deploy

```powershell
npm install
npm run build
npm test
npm run deploy
```
