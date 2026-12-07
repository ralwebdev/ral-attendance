import { canonicalJson } from '../modules/audit/service.js';

function sameOptions(expected, actual) {
  for (const option of ['unique', 'sparse']) if (Boolean(expected[option]) !== Boolean(actual[option])) return false;
  if ((expected.expireAfterSeconds ?? null) !== (actual.expireAfterSeconds ?? null)) return false;
  if (canonicalJson(expected.partialFilterExpression ?? null) !== canonicalJson(actual.partialFilterExpression ?? null)) return false;
  return true;
}

export async function ensureIndexes(models, mode) {
  if (mode === 'create') { await Promise.all(models.map(model => model.createIndexes())); return; }
  if (mode !== 'verify') throw new Error('Invalid index mode');
  for (const model of models) {
    const expectedIndexes = model.schema.indexes();
    if (!expectedIndexes.length) continue;
    const actualIndexes = await model.collection.indexes();
    for (const [key, options] of expectedIndexes) {
      if (!actualIndexes.some(actual => JSON.stringify(actual.key) === JSON.stringify(key) && sameOptions(options, actual))) throw new Error(`Required index missing for ${model.collection.name}`);
    }
  }
}
