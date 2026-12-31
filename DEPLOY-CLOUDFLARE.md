# Cloudflare deployment quick guide

The project is configured as a **Worker with Static Assets** in `wrangler.jsonc`.

```bash
npm install
npx wrangler login
npm run deploy
```

Wrangler will create/update the Worker named `air-symphony` and upload everything inside `public/`. After deployment, open the HTTPS `workers.dev` URL and grant camera permission.

To use a custom domain, open the Worker in Cloudflare Dashboard → Settings → Domains & Routes → Add → Custom Domain, then follow the prompts.


## Local MediaPipe build (recommended)

The browser no longer downloads the MediaPipe JavaScript module from jsDelivr or unpkg. The build bundles the npm package and copies its WASM runtime into `public/wasm`. It downloads the hand model into `public/models` during the first build. Run `npm install` and then `npm run deploy`. The model download needs to be allowed from the development machine once; after that it is hosted by this Worker.
