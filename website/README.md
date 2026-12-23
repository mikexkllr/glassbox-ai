# glassbox.mikekeller.cloud

Static Astro site: start page and support in English and German, privacy policy
(built from [`PRIVACY.md`](../PRIVACY.md)) and imprint. The screenshots come from
`docs/store/screenshots`.

```bash
npm ci
npm run dev
```

A push to `main` deploys it (`.github/workflows/deploy-website.yml`): the image goes over
SSH to the VPS, where it runs behind the shared Caddy. On the server:
`/opt/sites/glassbox-website` (compose file) and `/opt/proxy/sites/glassbox-website.caddy`.
It needs the secrets `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `VPS_USER` and `VPS_HOST`.
