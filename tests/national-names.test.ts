import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchByName, nameKey } from '../src/scraper/national.ts';

test('license by full name: only for unique names', () => {
  const regions = new Map([
    ['hessen', [{ id: 1, name: 'Felix Droese', license: '06-4134' }, { id: 2, name: 'Thomas Müller', license: '06-0001' }]],
    ['nrw', [
      { id: 10, name: 'Felix  droese' },          // unique in Germany -> 06-4134
      { id: 11, name: 'Thomas Müller' },          // two licenses of that name
      { id: 12, name: 'Anna Neu' },               // nobody licensed of that name
      { id: 13, name: 'Eva Zwei' }, { id: 14, name: 'Eva Zwei' }, // twice in the region
    ]],
    ['saarland', [{ id: 20, name: 'Thomas Müller', license: '07-0002' }, { id: 21, name: 'Eva Zwei', license: '07-0003' }]],
  ]);
  const r = matchByName(regions);
  assert.deepEqual([...r.get('nrw')!], [[10, '06-4134']]);
  assert.equal(r.get('hessen')!.size, 0);
  assert.equal(nameKey(' Felix  Droese '), 'felix droese');
});

test('license by full name: not if the holder is another player of the same region', () => {
  const r = matchByName(new Map([['nrw', [{ id: 1, name: 'Max Muster', license: '10-0001' }, { id: 2, name: 'Max  Muster' }]]]));
  assert.equal(r.get('nrw')!.size, 0, 'two profiles of that name in the region: no guess');
});

test('license by full name: Kickertool names count', () => {
  const r = matchByName(new Map([['nrw', [{ id: 1, name: 'Max Muster' }]]]), new Map([['05-1234', 'Max Muster']]));
  assert.deepEqual([...r.get('nrw')!], [[1, '05-1234']]);
});

test('license by full name: common last name only within the own Landesverband', () => {
  const many = ['Anna', 'Bert', 'Carl', 'Dora', 'Emil', 'Fritz'].map((f, i) => ({ id: 100 + i, name: `${f} Wagner`, license: `00-0${i}` }));
  const r = matchByName(new Map([
    ['bayern', many],
    ['mtfv', [{ id: 1, name: 'Anna Wagner' }]],          // common name, license from Bayern: no
    ['nrw', [{ id: 2, name: 'Felix Droese' }]],          // rare name, license from Hessen: yes
    ['hessen', [{ id: 3, name: 'Felix Droese', license: '06-4134' }]],
  ]), new Map(), { bayern: ['00'], mtfv: ['12'], nrw: ['10'], hessen: ['06'] });
  assert.equal(r.get('mtfv')!.size, 0);
  assert.deepEqual([...r.get('nrw')!], [[2, '06-4134']]);
});
