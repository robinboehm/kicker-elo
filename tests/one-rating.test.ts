import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAIN_REGION, legacyRegions, lvRankingUrl, regionById } from '../src/regions.ts';

test('one rating: /de/ with the Landesverbände as filter', () => {
  assert.equal(MAIN_REGION.id, 'de');
  assert.ok(MAIN_REGION.unified);
  assert.equal(lvRankingUrl(regionById('berlin')!), '/de/?lv=berlin');
  assert.ok(legacyRegions().some((r) => r.id === 'hamburg'));
  assert.ok(!legacyRegions().some((r) => r.national || r.hidden));
});

test('one rating: Wrapped finds the championship of every Landesverband', () => {
  const p = MAIN_REGION.championship!.pattern;
  assert.deepEqual(p.exec('Berlin: Berliner Meisterschaften 2026: Herren Doppel')?.slice(1), ['Berliner Meisterschaften 2026', 'Herren Doppel']);
  assert.equal(p.exec('Bayerische Meisterschaft 2026 (BTFV e.V.): Dameneinzel')?.[2], 'Dameneinzel');
  assert.equal(p.exec('Berlin: Stadtliga Spieltag 3'), null);
  assert.ok(!p.test('Hamburg: Berliner Meisterschaften 2026: Herren Doppel'));
});
