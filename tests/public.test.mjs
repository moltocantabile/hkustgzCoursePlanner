import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultTerm, publicSchedule } from '../src/data/public.ts';

const termId = '2630';
const courseInfo = { crseCode: 'TEST1000' };
const section = { classId: '123', termId };
const sisn = [{ courseInfo, classSections: [section] }];
const klms = [{ courseInfo, courseModuleInfos: [section] }];

test('the published term and both schedules load anonymously from school services', async t => {
  const requests = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.method, 'POST');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(init.redirect, 'error');
    assert.deepEqual(init.headers, { 'Content-Type': 'application/json' });
    if (url === 'https://sisn-service.hkust-gz.edu.cn/api/tHkustgzTermInfo/term/listPublicMarketTermInfo'){
      assert.equal(init.body, '{}');
      return Response.json({ code: '0', data: { defaultTermId: termId } });
    }
    assert.match(url, /^https:\/\/(sisn|klms)-service\.hkust-gz\.edu\.cn\/api\/course\/pageCourseSupermarkeView$/);
    assert.deepEqual(JSON.parse(init.body), { termId, pageIndex: 1, pageSize: 1000 });
    return Response.json({ code: 0, data: url.includes('sisn') ? sisn : klms, totalSize: 1 });
  });
  assert.deepEqual(await publicSchedule(await defaultTerm()), { sisn, klms });
  await assert.rejects(publicSchedule('invalid'), /academic term/);
  assert.equal(requests.mock.callCount(), 3);
});

test('KLMS can publish zero courses or fail independently', async t => {
  let result = { code: 0, data: null, totalSize: 0 };
  t.mock.method(globalThis, 'fetch', async url => Response.json(url.includes('sisn') ? { code: 0, data: sisn } : result));
  assert.deepEqual(await publicSchedule(termId), { sisn, klms: [] });
  result = { code: 0, data: klms, nextPage: true };
  assert.deepEqual(await publicSchedule(termId), { sisn, klms: null });
});

test('a bad default, partial, empty or wrong-term response cannot replace the timetable', async t => {
  let result = { data: { defaultTermId: 'N/A' } };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: '0', ...result }));
  await assert.rejects(defaultTerm(), /published term/);
  for (result of [
    { code: 1 }, { data: [] }, { data: [{}] }, { data: sisn, totalSize: 2 },
    { data: [{ courseInfo, classSections: [{ ...section, termId: '2610' }] }] }
  ]) await assert.rejects(publicSchedule(termId), /unavailable|No SISN|Incomplete/);
});
