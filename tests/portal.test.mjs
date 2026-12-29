import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

const { outputFiles } = buildSync({
  stdin: { contents: "export { groupCart } from './cart'; export { courseMarketUrl } from './api-modal';", resolveDir: 'src/ui' },
  define: { HKUST_SSO_CLIENT_ID: '""' }, bundle: true, format: 'esm', write: false
});
const { groupCart, courseMarketUrl } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

test('Course Market opens with only the loaded term on the SISN site', () => {
  const market = 'https://sisn.hkust-gz.edu.cn/course-market';
  assert.equal(courseMarketUrl('2630'), market + '?termId=2630');
  assert.equal(courseMarketUrl(), market);
  assert.equal(courseMarketUrl('2630&extra=1'), market);
});

test('hand-off groups matching sections, keeps KLMS routing and never substitutes an internal ID for a number', () => {
  const courses = {
    A: { sections: [{ id: 'lecture', classNbr: '6123' }, { id: 'lab', classNbr: '6124' }] },
    B: { klms: false, cartSystem: 'klms', sections: [{ id: 'module' }] }
  };
  const schedule = [{ course: 'A', section: 'lab' }, { course: 'B', section: 'module' }, { course: 'A', section: 'lecture' }];
  const [a, b] = groupCart(schedule, courses);
  assert.equal(a.system, 'sisn');
  assert.deepEqual(a.entries.map(e => e.classNbr), ['6124', '6123']);
  assert.equal(b.system, 'klms');
  assert.equal(b.entries[0].classNbr, undefined);
});
