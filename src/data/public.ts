// The same anonymous schedule data published in Class Schedule & Quota.
const sisn = 'https://sisn-service.hkust-gz.edu.cn/api';
const klms = 'https://klms-service.hkust-gz.edu.cn/api';

async function query(url: string, params: object){
  const res = await fetch(url, {
    method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params),
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error('Schedule request failed (HTTP ' + res.status + ')');
  const body = await res.json();
  if (body?.code !== '0' && body?.code !== 0) throw new Error('School schedule unavailable');
  return body;
}

export async function defaultTerm(){
  const { data } = await query(sisn + '/tHkustgzTermInfo/term/listPublicMarketTermInfo', {});
  if (!/^\d{4}$/.test(data?.defaultTermId)) throw new Error('No published term');
  return String(data.defaultTermId);
}

async function offerings(base: string, termId: string){
  const body = await query(base + '/course/pageCourseSupermarkeView', { termId, pageIndex: 1, pageSize: 1000 });
  if (body.data == null && body.totalSize === 0) return [];
  const key = base === sisn ? 'classSections' : 'courseModuleInfos';
  if (!Array.isArray(body.data) || body.nextPage === true || Number(body.totalSize) > body.data.length ||
    body.data.some(c => !c?.courseInfo?.crseCode || !Array.isArray(c[key]) ||
      c[key].some(s => !s?.classId || String(s.termId) !== termId))){
    throw new Error('Incomplete schedule or unexpected term');
  }
  return body.data;
}

export async function publicSchedule(termId: string){
  if (!/^\d{4}$/.test(termId)) throw new Error('Select an academic term');
  const [courses, modules] = await Promise.all([offerings(sisn, termId), offerings(klms, termId).catch(() => null)]);
  if (!courses.length) throw new Error('No SISN courses published for this term');
  return { sisn: courses, klms: modules };
}
