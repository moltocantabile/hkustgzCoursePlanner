import test from 'node:test';
import assert from 'node:assert/strict';
import { addToSystemCart, enrollSections, fetchApiPayload } from '../src/data/api.ts';

const cfg = {
  url: 'https://worker.invalid/data', cartUrl: 'https://worker.invalid/cart/',
  enrollUrl: 'https://worker.invalid/enroll', token: ' test+/& ', termId: '2610', studentId: '123'
};
const courses = {
  A: { sections: [{ id: 'a', crseWid: 'abc', termId: '2610' }] },
  B: { cartSystem: 'klms', klms: false, sections: [{ id: 'b' }] }
};
const schedule = [{ course: 'A', section: 'a' }, { course: 'A', section: 'a' }, { course: 'B', section: 'b' }];

test('cart deduplicates and isolates a failure to its own system', async t => {
  const submitted = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const type = url.searchParams.get('TYPE');
    submitted.push([type, JSON.parse(opts.body).classIds]);
    if (type === 'sisn') throw new Error('Sign in');
    return Response.json({ code: 0, data: null });
  });
  const result = await addToSystemCart(cfg, schedule, courses);
  assert.deepEqual(result, { added: 1, failed: [], errors: ['SISN: Sign in'] });
  assert.deepEqual(submitted, [['sisn', ['a']], ['klms', ['b']]]);
});

test('unknown IDs or a mismatched term stop the entire submission before any writes', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected Worker call'));
  for (const submit of [addToSystemCart, enrollSections]){
    await assert.rejects(submit(cfg, [...schedule, { course: 'A', section: 'b' }], courses), /Unknown section/);
    await assert.rejects(submit({ ...cfg, termId: '2630' }, [...schedule].reverse(), courses), /term 2610/);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('legacy requests preserve query and payload shapes and reject insecure endpoints', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname === '/data/') return Response.json({ records: [1] });
    if (url.pathname === '/cart/') return Response.json({ code: '0', data: { failedIds: ['a'], successCount: 0 } });
    return Response.json({ code: 0, data: url.searchParams.get('TYPE') === 'sisn' ? true : false });
  });
  await assert.rejects(fetchApiPayload({ ...cfg, url: 'http://localhost.example' }, 'sisn'), /HTTPS/);
  assert.deepEqual(await fetchApiPayload(cfg, 'sisn'), [1]);
  assert.deepEqual(await addToSystemCart(cfg, schedule.slice(0, 1), courses), { added: 0, failed: ['a'], errors: [] });
  const enrolled = await enrollSections(cfg, schedule, courses);
  assert.equal(enrolled.added, 1);
  assert.deepEqual(enrolled.failed.map(f => f.classId), ['b']);
  const calls = fetch.mock.calls.map(call => call.arguments);
  assert.equal(calls.length, 4);
  for (const [url, opts] of calls) {
    assert.equal(url.searchParams.get('TOKEN'), cfg.token.trim());
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.cache, 'no-store');
    assert.equal(opts.credentials, 'omit');
  }
  assert.equal(calls[0][0].searchParams.get('TERM_ID'), '2610');
  assert.deepEqual(JSON.parse(calls[1][1].body), { classIds: ['a'] });
  assert.deepEqual(JSON.parse(calls[2][1].body), {
    classId: 'a', crseWid: 'abc', termId: '2610', studentId: '123', enrollType: 'NORMAL'
  });
});

test('missing and malformed confirmations never count as a successful write', async t => {
  let reply;
  t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
  for (reply of [{}, null, { code: '401' }, { code: 0, _decryptError: 'failed' },
    { code: 0, data: 'unexpected' }, { code: 0, data: { successCount: true } }, { code: 0, data: { successCount: 2 } }]) {
    const cart = await addToSystemCart(cfg, schedule, courses);
    assert.equal(cart.added, 0);
    assert.equal(cart.errors.length, 2);
    assert.equal((await enrollSections(cfg, schedule, courses)).added, 0);
  }
});
