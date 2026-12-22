import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeIndices } from '../src/database/downsample.ts';

test('short lines stay complete', () => {
  assert.deepEqual(shapeIndices([], 100), []);
  assert.deepEqual(shapeIndices([3, 1, 2], 100), [0, 1, 2]);
});

test('long lines keep first, last, highest and lowest value within the limit', () => {
  const values = Array.from({ length: 600 }, (_, i) => Math.round(1500 + 80 * Math.sin(i / 9) + ((i * 37) % 11)));
  values[123] = 1900;
  values[457] = 1100;
  const kept = shapeIndices(values, 100);
  assert.equal(kept.length, 100);
  assert.equal(new Set(kept).size, 100);
  assert.deepEqual(kept, [...kept].sort((a, b) => a - b));
  for (const i of [0, 123, 457, 599]) assert.ok(kept.includes(i));
});

test('a flat line does not loop forever', () => {
  assert.equal(shapeIndices(new Array(300).fill(1500), 100).length, 100);
});
