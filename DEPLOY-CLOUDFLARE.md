# Cloudflare deployment

1. Open this folder in VS Code.
2. Run `npm install`.
3. Run `npm test`.
4. Run `npm run deploy` (the deploy script builds the browser bundle and local MediaPipe assets first).
5. Open the URL printed by Wrangler and test camera permission, hand tracking, instrument switching and gestures.
6. Add `air-symphony.bugcapture.in` as a custom domain on the `air-symphony` Worker in Cloudflare. Add only this subdomain; do not modify the root domain or existing website routes.

For later updates, run `npm run deploy` after editing. Push source changes to GitHub separately with `git add .`, `git commit -m "Describe update"`, and `git push origin main`.
