import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

const { outputFiles } = buildSync({ entryPoints: ['src/state.ts'], bundle: true, format: 'esm', write: false });
const { defaultApiCfg, loadApiCfg, saveApiCfg, hydrateSchedule, sanitizePlanner } =
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

function storage(){
  const items = new Map();
  return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key) };
}
const key = 'hkust-course-planner-api-v1';
const legacy = 'hkust-course-planner-proxy-v1';
const original = { ...defaultApiCfg(), token: 'first', studentId: '111', url: 'https://first.invalid/' };

test('a tab keeps its own Worker endpoints, token and student ID together across reloads', () => {
  globalThis.localStorage = storage();
  const first = globalThis.sessionStorage = storage();
  saveApiCfg(original);
  globalThis.sessionStorage = storage();
  assert.deepEqual(loadApiCfg(), { ...original, token: '', studentId: '' });
  saveApiCfg({ ...original, token: 'second', studentId: '222', url: 'https://second.invalid/', termId: '2630' });
  globalThis.sessionStorage = first;
  assert.deepEqual(loadApiCfg(), original);
});

test('both persistent formats migrate to one tab, and forgetting removes legacy credentials', () => {
  for (const oldKey of [key, legacy]){
    globalThis.localStorage = storage();
    globalThis.sessionStorage = storage();
    localStorage.setItem(oldKey, JSON.stringify(original));
    assert.deepEqual(loadApiCfg(), original);
    assert.deepEqual(loadApiCfg(), original);
    assert.equal(localStorage.getItem(legacy), null);
    const shared = JSON.parse(localStorage.getItem(key));
    assert.equal(shared.token, undefined);
    assert.equal(shared.studentId, undefined);
    localStorage.setItem(legacy, JSON.stringify(original));
    saveApiCfg({ ...original, token: '', studentId: '' });
    assert.equal(sessionStorage.getItem(key), null);
    assert.equal(localStorage.getItem(legacy), null);
    assert.deepEqual(loadApiCfg(), { ...original, token: '', studentId: '' });
  }
});

test('restore validates imported values and deduplicates by course and section, including unavailable sections', () => {
  const courses = ['A', 'B'].map(code => ({ code, sections: [{ id: '1', label: code }] }));
  const entries = [{ course: 'a', section: ' 1 ' }, { course: 'B', section: '1' }, { course: 'B', section: '2' }];
  const { schedule, missing } = hydrateSchedule([...entries, ...entries, null, { course: 'B', section: ' ' }], courses);
  assert.deepEqual(schedule.map(en => en.label), ['A', 'B']);
  assert.deepEqual(missing.map(en => en.section), ['2']);
  const [item] = sanitizePlanner({ items: [{ sections: [null, ' ', ' 1 '], times: [{ day: 1, time: 9, labels: 'L1' }] }] }).items;
  assert.deepEqual(item.sections, ['1']);
  assert.equal(item.times[0].labels, null);
});
