import { execSync } from 'node:child_process';

/**
 * Version in the footer: build date, build number of the GitHub workflow run and the commit,
 * e.g. "2026.12.29.412 (5a62b94)". Locally the build number is "lokal".
 */
const sha = (process.env.GITHUB_SHA || (() => {
  try { return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; }
})()).slice(0, 7);
const build = process.env.GITHUB_RUN_NUMBER || 'lokal';
const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
  .format(new Date()).replace(/-/g, '.');

export const VERSION = { date, build, sha, label: `${date}.${build}`, commitUrl: sha ? `https://github.com/robinboehm/kicker-elo/commit/${sha}` : '' };
