import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { categoriesOf, readCorrections } from '../src/database/categories';

const ids = (name: string) => categoriesOf(name).map((c) => c.id);

test('Kategorie nur aus der Disziplin, nicht aus dem Veranstaltungsnamen', () => {
  assert.deepEqual(ids('DTFB Challenger Damen, Junioren, Senioren: Junioren Einzel'), ['junioren']);
  assert.deepEqual(ids('3. Berliner DS Challenger 2026: Damen Doppel'), ['damen']);
  assert.deepEqual(ids('Landesmeisterschaft: Senioren Einzel (Ü50)'), ['senioren']);
  assert.deepEqual(ids('Jugendturnier: U16 Doppel'), ['junioren']);
  assert.deepEqual(ids('DM: Juniorinnen Einzel'), ['damen', 'junioren']);
  assert.deepEqual(ids('Damen Challenger Bielefeld (DE, DD)'), ['damen']);
});

test('gemischte Disziplinen zählen nicht', () => {
  assert.deepEqual(ids('Berliner Meisterschaften 2019: gemeinsame Vorrunde Damen und Herren'), []);
  assert.deepEqual(ids('1. Berliner Damen, Junioren, Senioren Challenger: Gemeinsame Vorrunde Doppel'), []);
  assert.deepEqual(ids('2. Berliner Damen und Senioren Challenger 2026'), []);
  assert.deepEqual(ids('Sidekick Challenger Damendoppel (C): Offenes Doppel'), []);
  assert.deepEqual(ids('Turnier: Mixed Doppel'), []);
  assert.deepEqual(ids('Turnier: Herren Einzel'), []);
});

test('Korrekturdatei: Wertung:Id und Spielernummer', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'kat-')), 'damen.tsv');
  writeFileSync(f, '# Kopf\nbayern:12\t+\t# nur Liga\n02-0174\t-\n\n');
  assert.deepEqual(readCorrections(f), [{ add: true, region: 'bayern', id: 12 }, { add: false, license: 200174 }]);
  writeFileSync(f, 'bayern:12\tja\n');
  assert.throws(() => readCorrections(f));
});

test('DTFB categories decide over the disciplines played', async () => {
  const { officialMember } = await import('../src/database/categories.ts');
  assert.equal(officialMember('damen', ['men', 'senior']), false);
  assert.equal(officialMember('senioren', ['men', 'senior']), true);
  assert.equal(officialMember('damen', ['women', 'junior']), true);
  assert.equal(officialMember('junioren', ['women']), false);
  assert.equal(officialMember('damen', []), undefined);
});
