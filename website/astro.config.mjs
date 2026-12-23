import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://glassbox.mikekeller.cloud',
  // Pages read PRIVACY.md and the store screenshots from the repo around this folder.
  vite: { server: { fs: { allow: ['..'] } } },
});
