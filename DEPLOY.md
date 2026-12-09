# Deploy James Ronald Daguio's portfolio

This repository is configured for GitHub Pages.

## GitHub Pages

- Repository: https://github.com/jms-rnld-dgi/jms-minimal-design
- Live site: https://jms-rnld-dgi.github.io/jms-minimal-design/
- Default branch: `main`
- Deployment source: GitHub Actions

A push to `main` or a manual run from **Actions → Deploy portfolio → Run workflow** publishes the static site. The Cloudflare Worker source is deployed separately.

## Cloudflare contact Worker

The Worker lives in `cloudflare-worker/`.

1. Install Wrangler and authenticate with the Cloudflare account that owns the Worker.
2. From the repository root, run:

   ```bash
   cd cloudflare-worker
   npx wrangler deploy
   ```

3. Configure the Turnstile secret as a Worker secret; never commit it:

   ```bash
   npx wrangler secret put TURNSTILE_SECRET_KEY
   ```

4. Confirm the `CONTACT_LIMITER` rate-limit binding is configured and matches `wrangler.toml`.
5. Confirm the Turnstile site key and Worker URL in `index.html` match the active Cloudflare configuration.
6. Test a real submission from the live site and verify email receipt.

## Security and privacy notes

- The Worker accepts requests only from the published GitHub Pages origin.
- Turnstile is verified server-side.
- Rate limiting is applied before forwarding a message.
- The contact service forwards submitted details through FormSubmit. Do not submit passwords, financial information, or other sensitive data.

## Local preview

Open `index.html` directly or use VS Code Live Server. The contact endpoint depends on the deployed Worker and Turnstile configuration.
