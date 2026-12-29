import type { ApiConfig, Course, Entry, Section } from '../types';

type System = 'sisn' | 'klms';

// Only the legacy Workers accept a manually supplied token as a query parameter.
async function worker(base: string, cfg: ApiConfig, type: string, payload?: object){
  const url = new URL(base);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('API URL must use HTTPS');
  url.pathname = url.pathname.replace(/\/+$/, '') + '/';
  url.search = '';
  url.searchParams.set('TYPE', type);
  if (!payload && cfg.termId?.trim()) url.searchParams.set('TERM_ID', cfg.termId.trim());
  if (cfg.token?.trim()) url.searchParams.set('TOKEN', cfg.token.trim());
  const res = await fetch(url, {
    redirect: 'error', cache: 'no-store', credentials: 'omit',
    ...(payload && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  });
  const body = await res.json().catch(() => { throw new Error('API returned non-JSON (HTTP ' + res.status + ')'); });
  if (!res.ok || body?.error) throw new Error(body?.error || 'HTTP ' + res.status);
  if (body?._decryptError || (body?.isDataEncode === 'Y' && typeof body.data === 'string')){
    throw new Error('API response decryption failed');
  }
  if ((payload || body?.code != null) && body?.code !== 0 && body?.code !== '0'){
    throw new Error(body?.message || (body?.code == null ? 'Missing API confirmation' : 'Upstream error ' + body.code));
  }
  if (body?.success === false || body?.data === false || body?.data?.success === false){
    throw new Error(body.message || 'Request rejected');
  }
  return body;
}

export async function fetchApiPayload(cfg: ApiConfig, type: string){
  const body = await worker(cfg.url, cfg, type);
  const rows = [body, body?.data, body?.records].find(Array.isArray);
  if (!rows) throw new Error('API response has no data array');
  return rows;
}

function selectedSections(schedule: Entry[], coursesById: Record<string, Course>, termId: string){
  if (!schedule?.length) throw new Error('empty-schedule');
  const seen = new Set<string>();
  const items: { type: System; section: Section }[] = [];
  for (const en of schedule){
    const course = coursesById[en.course];
    const section = course?.sections?.find(s => s.id === en.section);
    if (!section || typeof section.id !== 'string' || !section.id.trim()) throw new Error('Unknown section: ' + en.section);
    if (termId && section.termId && section.termId !== termId){
      throw new Error(en.course + ' is from term ' + section.termId + '. Load term ' + termId + ' before submitting.');
    }
    const type = course.cartSystem || (course.klms ? 'klms' : 'sisn');
    const key = type + ':' + section.id;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ type, section });
  }
  return items;
}

// A successful school response can carry no details, or per-section results.
function cartResult(data: any, ids: string[]): {added: number; failedIds: string[]} {
  if (data == null || data === true) return { added: ids.length, failedIds: [] };
  if (!Array.isArray(data.failedIds ?? []) || (data.failedIds == null && data.successCount == null) || data.success === false){
    throw new Error('Invalid cart response');
  }
  const failedIds: string[] = (data.failedIds ?? []).map(String);
  const possible = ids.length - failedIds.length;
  const count = data.successCount ?? possible;
  const added = typeof count === 'string' && /^\d+$/.test(count) ? Number(count) : count;
  if (!Number.isInteger(added) || added < 0 || added > possible ||
      new Set(failedIds).size !== failedIds.length || failedIds.some(id => !ids.includes(id))){
    throw new Error('Inconsistent cart response');
  }
  return { added, failedIds };
}

export async function addToSystemCart(cfg: ApiConfig, schedule: Entry[], coursesById: Record<string, Course>){
  if (!cfg.token?.trim()) throw new Error('missing-token');
  if (!cfg.cartUrl?.trim()) throw new Error('empty-cart-url');
  const items = selectedSections(schedule, coursesById, cfg.termId?.trim());
  let added = 0;
  const failed: string[] = [], errors: string[] = [];
  for (const type of ['sisn', 'klms'] as const){
    const ids = items.filter(item => item.type === type).map(item => item.section.id);
    if (!ids.length) continue;
    try{
      const { data } = await worker(cfg.cartUrl, cfg, type, { classIds: ids });
      const result = cartResult(data, ids);
      added += result.added;
      failed.push(...result.failedIds);
    }catch(ex){
      errors.push(type.toUpperCase() + ': ' + (ex?.message || String(ex)));
    }
  }
  return { added, failed, errors };
}

export async function enrollSections(cfg: ApiConfig, schedule: Entry[], coursesById: Record<string, Course>){
  if (!cfg.token?.trim()) throw new Error('missing-token');
  if (!cfg.enrollUrl?.trim()) throw new Error('empty-enroll-url');
  const items = selectedSections(schedule, coursesById, cfg.termId?.trim());
  const results = await Promise.all(items.map(async ({type, section}) => {
    try{
      const { data } = await worker(cfg.enrollUrl, cfg, type, {
        classId: section.id,
        crseWid: section.crseWid?.trim() || undefined,
        termId: section.termId?.trim() || undefined,
        crseComponentId: section.crseComponentId?.trim() || undefined,
        acadCareer: section.acadCareer?.trim() || undefined,
        studentId: cfg.studentId?.trim() || undefined,
        enrollType: 'NORMAL'
      });
      if (data != null && data !== true && (typeof data !== 'object' || Array.isArray(data))){
        throw new Error('Invalid enrollment response');
      }
      if (data?.failedIds?.length) throw new Error('Upstream failed: ' + data.failedIds.join(', '));
      if (data?.successCount != null && ![1, '1'].includes(data.successCount)) throw new Error('Enrollment not confirmed');
    }catch(ex){
      return { classId: section.id, error: ex?.message || String(ex) };
    }
  }));
  const failed = results.filter(Boolean);
  return { added: items.length - failed.length, failed };
}
