import assert from 'node:assert/strict';
import test from 'node:test';
import { takaWords } from './taka-words';
test('Bangladeshi currency in words', () => {
  assert.equal(
    takaWords(12500.75, false),
    'বারো হাজার পাঁচ শত টাকা পঁচাত্তর পয়সা মাত্র',
  );
  assert.equal(takaWords(10000099, true), 'one crore ninety-nine taka only');
  assert.equal(takaWords(0, false), 'শূন্য টাকা মাত্র');
});
