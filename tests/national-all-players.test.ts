import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regionalPlayerId, regionsOfLicense, licenseId } from '../src/scraper/national.ts';

test('rating for everyone: players without license get ids apart from license ids, one per Landesverband', () => {
  assert.equal(regionalPlayerId('berlin', 108), 1_000_000_108);
  assert.notEqual(regionalPlayerId('berlin', 5), regionalPlayerId('hamburg', 5));
  assert.ok(regionalPlayerId('berlin', 90_000_123) > licenseId('99-99999'));
  assert.throws(() => regionalPlayerId('nirgendwo', 1));
});

test('rating for everyone: Landesverband of a licensed player from the license prefix', () => {
  const none = () => false;
  assert.deepEqual(regionsOfLicense('02-0009', none), ['berlin']);
  assert.deepEqual(regionsOfLicense('15-0042', none), ['mtfv']);
  assert.deepEqual(regionsOfLicense('42-0001', none), []); // Komm-Kickern app number: no Landesverband
  // 08: Niedersachsen and Bremen; decided by the databases the player appears in
  assert.deepEqual(regionsOfLicense('08-1234', none), ['niedersachsen']);
  assert.deepEqual(regionsOfLicense('08-1234', (r) => r === 'bremen'), ['bremen']);
  assert.deepEqual(regionsOfLicense('08-1234', () => true), ['niedersachsen', 'bremen']);
});
