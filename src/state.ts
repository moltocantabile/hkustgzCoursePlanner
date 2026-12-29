import { LS_KEY } from './constants';
import { normCode, uid } from './utils';
import { makeEntry } from './schedule/sections';
import type { ApiConfig, Course, Entry, Planner, TimeRange } from './types';

export function sanitizePlanner(raw: any): Planner {
  const p = raw || {};
  const wasOnly = p.mode === 'only';
  const items = (Array.isArray(p.items) ? p.items : []).map(it => ({
    id: uid(),
    code: typeof it?.code === 'string' ? normCode(it.code) : '',
    all: wasOnly || !!(it && it.all),
    enabled: it && typeof it.enabled === 'boolean' ? it.enabled : true,
    times: (Array.isArray(it?.times) ? it.times : []).filter(t => t && t.day >= 1 && t.day <= 5 && isFinite(Number(t.time)))
      .map(t => ({ day: Number(t.day), time: Number(t.time),
        labels: Array.isArray(t.labels) ? t.labels.filter(label => typeof label === 'string') : null })),
    sections: (Array.isArray(it?.sections) ? it.sections : []).filter(s => typeof s === 'string' && s.trim()).map(s => s.trim())
  }));
  if (!items.length) items.push({ id: uid(), code: '', times: [], sections: [], all: false, enabled: true });
  return {
    mode: (p.mode === 'course' || wasOnly) ? 'course' : 'time',
    rank: p.rank === 'distance' ? 'distance' : 'even',
    items: items
  };
}
export function sanitizeRanges(arr: any): TimeRange[] {
  return (Array.isArray(arr) ? arr : []).map(b => ({
    id: uid(),
    day: Number(b && b.day),
    start: Number(b && b.start),
    end: Number(b && b.end)
  })).filter(b => b.day >= 1 && b.day <= 5 && isFinite(b.start) && isFinite(b.end) && b.end > b.start);
}
export function loadSnapshot(){
  try{
    return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {};
  }catch{ return {}; }
}

const API_LS_KEY = 'hkust-course-planner-api-v1';
const OLD_API_KEY = 'hkust-course-planner-proxy-v1';
export function defaultApiCfg(): ApiConfig {
  return { url: 'https://getclasslist.moltocantabile.workers.dev/', cartUrl: 'https://addtocart.moltocantabile.workers.dev/', enrollUrl: 'https://enroll.moltocantabile.workers.dev/', token: '', studentId: '', termId: '2610' };
}
function readApiCfg(raw: string): ApiConfig {
  const cfg = defaultApiCfg();
  const saved = JSON.parse(raw || '{}');
  for (const key of Object.keys(cfg)){
    if (typeof saved?.[key] === 'string') cfg[key] = saved[key];
  }
  return cfg;
}

export function loadApiCfg(): ApiConfig {
  // A tab's token must stay paired with the Worker URLs and student ID it was saved with.
  try{
    const session = sessionStorage.getItem(API_LS_KEY);
    if (session) return readApiCfg(session);
  }catch{ /* Use shared settings if session storage is unavailable. */ }
  try{
    const legacy = localStorage.getItem(OLD_API_KEY);
    const cfg = readApiCfg(localStorage.getItem(API_LS_KEY) || legacy);
    if (legacy || cfg.token || cfg.studentId) saveApiCfg(cfg);
    return cfg;
  }catch{ return defaultApiCfg(); }
}

export function saveApiCfg(cfg: ApiConfig){
  const { token, studentId, ...settings } = cfg;
  try{
    if (token || studentId) sessionStorage.setItem(API_LS_KEY, JSON.stringify(cfg));
    else sessionStorage.removeItem(API_LS_KEY);
  }catch{ /* Still remove any persistent legacy credentials. */ }
  try{
    localStorage.removeItem(OLD_API_KEY);
    localStorage.setItem(API_LS_KEY, JSON.stringify(settings));
  }catch{ /* storage blocked */ }
}

export function academicTermOptions(): { id: string; label: string }[] {
  const seasons = [['Fall', 10], ['Winter', 20], ['Spring', 30], ['Summer', 40]];
  const now = new Date().getFullYear();
  const out = [];
  for (let y = now - 4; y <= now + 2; y++){
    const yy = String(y).slice(-2);
    for (const [name, code] of seasons){
      out.push({ id: yy + code, label: y + '-' + String(y + 1).slice(-2) + ' ' + name });
    }
  }
  return out;
}
export function plannerForSave(planner: Planner){
  return {
    mode: planner.mode,
    rank: planner.rank,
    items: (planner.items || []).map(it => ({ code: it.code || '', times: it.times || [], sections: it.sections || [], all: !!it.all, enabled: it && typeof it.enabled === 'boolean' ? it.enabled : true }))
  };
}
// Preserve sections that are unavailable in the selected term.
export function hydrateSchedule(entries: Entry[], courses: Course[]){
  const sections = new Map(courses.map(c => [c.code, c.sections]));
  const seen = new Set<string>();
  const schedule: Entry[] = [], missing: Entry[] = [];
  for (const entry of entries){
    if (typeof entry?.section !== 'string' || typeof entry.course !== 'string') continue;
    const course = normCode(entry.course), section = entry.section.trim();
    const key = JSON.stringify([course, section]);
    if (!course || !section || seen.has(key)) continue;
    seen.add(key);
    const hit = sections.get(course)?.find(s => s.id === section);
    if (hit) schedule.push(makeEntry(course, hit));
    else missing.push({ course, section, label: typeof entry.label === 'string' ? entry.label : '', meetings: [], component: '' });
  }
  return { schedule, missing };
}
