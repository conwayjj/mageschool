import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent, KINDS } from '../engine/registry.js';
import { readFile, packIds } from '../tools/build-index.mjs';

test('every pack loads on top of the base game without problems', async () => {
  for (const id of packIds()) assert.deepEqual((await loadContent(readFile, [...new Set(['core', id])])).problems, [], id);
});
test('every kind of content is used by the base game', async () => {
  const c = await loadContent(readFile, ['core']); for (const k of KINDS) assert.ok(Object.keys(c[k]).length, k);
});
test('a later pack can add, patch and restyle', async () => {
  const c = await loadContent(readFile, ['core', 'frostbound']);
  assert.ok(c.topics.frostcraft); assert.equal(c.objects.bed.name, 'Fur-lined bed'); assert.deepEqual(c.objects.bed.size, [1, 2], 'a patch keeps what it does not mention');
  assert.match(c.sprites.bed, /frostbound/); assert.match(c.sprites.desk, /core/);
});
test('mistakes in a mod are reported with the file name, and do not stop the game', async () => {
  const files = { 'packs/bad/pack.json': { name: 'Bad' }, 'packs/bad/index.json': { topics: ['oops.json'], events: ['e.json'], tasks: ['relax.json'], objects: ['harp.json'] },
    'packs/bad/topics/oops.json': { name: 'Oops', tier: 1, depth: 0, research: 1, requires: [{ topic: 'nope', level: 5 }, { topic: 'letters', level: 'wizardly' }] },
    'packs/bad/events/e.json': { name: 'E', text: '', when: { moonPhase: 1 }, effects: [{ type: 'explode' }] }, 'packs/bad/objects/harp.json': { remove: true } };
  const c = await loadContent(async p => { if (files[p]) return files[p]; if (p.startsWith('packs/bad')) throw new Error('missing'); return readFile(p); }, ['core', 'bad']);
  const all = c.problems.join('\n');
  for (const want of [/oops\.json: unknown level "wizardly"/, /oops\.json: unknown topic "nope"/, /oops\.json: "depth"/, /unknown condition "moonPhase"/, /unknown effect "explode"/, /relax\.json: missing/]) assert.match(all, want);
  assert.equal(c.objects.harp, undefined);
});
