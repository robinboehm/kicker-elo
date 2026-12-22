import { defineConfig } from 'astro/config';
import { readFileSync } from 'node:fs';
import tailwind from '@astrojs/tailwind';

// Zusammengeführte Doppelprofile (sources/player-merges.tsv): alte Profil-URL leitet weiter
const redirects = Object.fromEntries(
  readFileSync('./sources/player-merges.tsv', 'utf-8').split('\n')
    .map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)
    .map((l) => l.split(/\s+/))
    .map(([from, to]) => [`/players/${from}`, `/players/${to}/`])
);

// https://astro.build/config
export default defineConfig({
  integrations: [tailwind()],
  output: 'static',
  site: 'https://elo.tfcb.de',
  redirects,
  build: {
    assets: 'assets'
  }
});
