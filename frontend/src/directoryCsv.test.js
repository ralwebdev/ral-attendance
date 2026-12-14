import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvTemplates, parseDirectoryCsv, templateCsv } from './directoryCsv.js';

test('every downloadable sample can be imported', () => {
  for (const section of Object.keys(csvTemplates)) {
    const [row] = parseDirectoryCsv(templateCsv(section), section);
    assert.deepEqual(Object.values(row.values), csvTemplates[section].example);
  }
});

test('handles BOM, reordered columns, escaped quotes and multiline fields', () => {
  const rows = parseDirectoryCsv('\uFEFFname,code\r\n"Art, ""Creative""\nClass",C01\r\n', 'courses');
  assert.deepEqual(rows, [{ line: 2, values: { name: 'Art, "Creative"\nClass', code: 'C01' } }]);
});

test('rejects malformed or mismatched CSV before importing any rows', () => {
  assert.throws(() => parseDirectoryCsv('code,name\nC01,"broken', 'courses'), /Unclosed/);
  assert.throws(() => parseDirectoryCsv('code,code\nC01,C02', 'courses'), /headers/);
  assert.throws(() => parseDirectoryCsv('code,name\nC01,Course\nC02', 'courses'), /Line 3/);
  assert.throws(() => parseDirectoryCsv('code,name\n', 'courses'), /no data rows/);
});
