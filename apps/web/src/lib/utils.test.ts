import assert from 'node:assert';
import test from 'node:test';
import { compareUnitNumbers, sortByUnitNumber } from './utils';

test('compareUnitNumbers sorts numeric and alphanumeric flats naturally', () => {
  const units = ['10A', '2B', '1B', '2A', '10B', '1A', '101', '21', '1001', '102'];
  const sorted = [...units].sort(compareUnitNumbers);
  assert.deepStrictEqual(sorted, ['1A', '1B', '2A', '2B', '10A', '10B', '21', '101', '102', '1001']);
});

test('compareUnitNumbers handles Bengali digits and missing values last', () => {
  const rows = [
    { id: 'none', unit: null },
    { id: 'b10', unit: '১০বি' },
    { id: 'a2', unit: '২এ' },
    { id: 'empty', unit: '' },
    { id: 'a1', unit: '১এ' },
  ];
  const sorted = sortByUnitNumber(rows, (r) => r.unit).map((r) => r.id);
  assert.deepStrictEqual(sorted, ['a1', 'a2', 'b10', 'none', 'empty']);
});
