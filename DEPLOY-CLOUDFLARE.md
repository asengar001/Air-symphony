# Cloudflare deployment quick guide

The project is configured as a **Worker with Static Assets** in `wrangler.jsonc`.

```bash
npm install
npx wrangler login
npm run deploy
```

Wrangler will create/update the Worker named `air-symphony` and upload everything inside `public/`. After deployment, open the HTTPS `workers.dev` URL and grant camera permission.

To use a custom domain, open the Worker in Cloudflare Dashboard → Settings → Domains & Routes → Add → Custom Domain, then follow the prompts.
