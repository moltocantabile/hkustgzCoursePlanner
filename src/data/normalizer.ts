import { cleanField, cleanTeacher, normCode, toDec } from '../utils';
import type { Course, Meeting } from '../types';
import { buildCatalog } from './catalog';

export function prepareCourses(raw: { sisn: any[], data: any[], klms: any[] }){
  for (const key of ['sisn', 'data', 'klms'] as const){
    if (!Array.isArray(raw[key])) throw new Error(key + ' must be a JSON array');
  }
  const catalogMap = buildCatalog(raw.data);
  const courses = mergeCourses(normalizeCourses(raw.sisn, catalogMap), normalizeKlmsCourses(raw.klms, catalogMap));
  if (!courses.length) throw new Error('no courses could be parsed');
  return { courses, catalogMap };
}

function normalizeMeetings(list: any[], source: 'sisn' | 'klms'): Meeting[] {
  const meetings: Meeting[] = [];
  const klms = source === 'klms';
  for (const m of list || []){
    const days = String(m.weekDay || '').split(',').map(x => parseInt(x, 10)).filter(x => x >= 1 && x <= 5);
    const start = toDec(m.meetingStartTime), end = toDec(m.meetingEndTime);
    if (!days.length || !isFinite(start) || !isFinite(end) || end <= start) continue;
    const instructors = [];
    const seen = new Set<string>();
    const teachers = klms && !m.instructorList?.length && m.instructorName ? [m] : m.instructorList || [];
    for (const raw of teachers){
      const last = cleanTeacher(raw.lastName), first = cleanTeacher(raw.firstName);
      const name = cleanTeacher(raw.instructorName) || (klms ? last || first : [last, first].filter(Boolean).join(' '));
      if (!name) continue;
      const email = cleanField(raw.email), account = cleanField(raw.userAccount);
      const key = name + '|' + email + '|' + account;
      if (seen.has(key)) continue;
      seen.add(key);
      instructors.push({
        name, email, account,
        role: klms ? cleanField(raw.instructorRole) : cleanField(raw.instructorRoleIndEnDesc) || cleanField(raw.instructorRoleIndDesc),
        firstName: cleanField(raw.firstName),
        lastName: cleanField(raw.lastName)
      });
    }
    const teacher = instructors.map(x => x.name).join('; ');
    const room = cleanField(m.facilityName || (klms && m.location));
    const startDate = cleanField(m.startDate), endDate = cleanField(m.endDate);
    for (const day of days) meetings.push({ day, start, end, room, teacher, instructors, startDate, endDate });
  }
  return meetings.sort((a, b) => a.day - b.day || a.start - b.start);
}

/* ================= normalizer (courses.json -> app model) ================= */
export function normalizeCourse(c: any, catalogMap: Record<string, any>): Course {
  const ci = c.courseInfo || {};
  const code = normCode(ci.crseCode);
  const cat = catalogMap[code] || {};
  // The public course feed carries its own catalog, including explicitly empty prerequisites.
  const publicRow = ci.courseInfoPopUp !== undefined || ci.crseLongDesc !== undefined;
  const detail = ci.courseInfoPopUp || {};
  const name = (publicRow && cleanField(ci.crseShortDesc)) || ci.crseName || '';
  const sections = (c.classSections || []).map(s => {
    const assoc = Number(s.associatedClass);
    return {
      id: s.classId || (code + '-' + s.classSection),
      classNbr: cleanField(s.classNbr) || cleanField(s.classCode),
      label: s.classSection || s.classCode || '',
      type: s.ssrComponent || s.crseComponentName || '',
      component: s.ssrComponent || 'OTH',
      componentName: s.ssrComponentName || s.crseComponentName || s.ssrComponent || 'Section',
      associatedClass: isFinite(assoc) ? assoc : 0,
      optional: s.optionalComponent === 'Y',
      primary: (s.isPrimaryComponent ?? s.primaryComponent) === 'Y',
      capacity: s.enrollmentCapacity || 0,
      enrolled: s.enrollmentNbr || 0,
      meetings: normalizeMeetings(s.meetingInfoList, 'sisn'),
      crseWid: cleanField(s.crseWid) || cleanField(s.modularCrseWid) || '',
      crseComponentId: cleanField(s.crseComponentId),
      termId: cleanField(s.termId),
      acadCareer: cleanField(s.acadCareer) || cleanField(ci.academicCareer)
    };
  });
  sections.sort((a, b) => a.component.localeCompare(b.component) || a.label.localeCompare(b.label, undefined, {numeric: true}));
  return {
    code: code,
    name,
    credits: ci.totalCredits || 0,
    shortDesc: cleanField(publicRow ? ci.crseName : ci.crseShortDesc),
    desc: publicRow ? cleanField(ci.crseLongDesc) : cleanField(cat.crseDescr) || cleanField(ci.crseShortDesc),
    sections: sections,
    isMulti: ci.isMultiComponent == null ? sections.some(s => s.component !== sections[0].component) : ci.isMultiComponent === 'Y',
    associateMsg: cleanField(ci.associateMsg),
    subject: cleanField(ci.subject) || cleanField(ci.subjectArea) || (code.match(/^[A-Z]+/) || [''])[0],
    career: cleanField(c.classSections?.[0]?.acadCareer) || cleanField(ci.academicCareer) || cleanField(c.classSections?.[0]?.careerId),
    prereq: cleanField(publicRow ? detail.preRequisite : cat.crsePrerequisite),
    coreq: cleanField(publicRow ? detail.coRequisite : cat.crseCorequisite),
    equiv: cleanField(publicRow ? detail.ceqvCrseGrpDesc : cat.equivCourseCode),
    title: publicRow ? name : cleanField(cat.crseTitle)
  };
}
export function normalizeCourses(raw: any, catalogMap: Record<string, any>): Course[] {
  return (Array.isArray(raw) ? raw : []).map(c => normalizeCourse(c, catalogMap)).filter(c => c.code);
}

export const COMP_MAP_KLMS = { 'Lecture': 'LEC', 'Laboratory': 'LAB', 'Tutorial': 'TUT', 'Seminar': 'SEM', 'Other': 'OTH' };
export function normalizeKlmsCourses(raw: any, catalogMap: Record<string, any>): Course[] {
  const out = [];
  for (const item of (Array.isArray(raw) ? raw : [])){
    const ci = item.courseInfo || {};
    const code = normCode(ci.crseCode);
    if (!code) continue;
    const cat = (catalogMap && catalogMap[code]) || {};
    const sections = [];
    const seenIds = new Set();
    for (const m of (item.courseModuleInfos || [])){
      const id = String(m.classId || '');
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      const componentName = cleanField(m.crseComponentName) || 'Other';
      const rawLabel = cleanField(m.classSection) || cleanField(m.classCode) || 'Section';
      const classCode = cleanField(m.classCode);
      sections.push({
        id: id,
        classNbr: classCode,
        label: rawLabel,
        type: componentName,
        component: COMP_MAP_KLMS[componentName] || 'OTH',
        componentName: componentName,
        associatedClass: 0,
        optional: false,
        primary: false,
        capacity: Number(m.enrollmentCapacity) || 0,
        enrolled: Number(m.enrollmentNbr) || 0,
        _rawLabel: rawLabel,
        _classCode: classCode,
        meetings: normalizeMeetings(m.meetingInfoList, 'klms'),
        // KLMS data has no 32-hex crseWid; the API accepts the numeric course
        // id in its place, so fall back to the module / course ids.
        crseWid: cleanField(m.crseWid) || cleanField(m.modularCrseId) || cleanField(m.crseId) || cleanField(m.parCrseId) || '',
        crseComponentId: cleanField(m.crseComponentId),
        termId: cleanField(m.termId),
        acadCareer: cleanField(ci.academicCareer)
      });
    }
    const labelCount = {};
    sections.forEach(s => labelCount[s._rawLabel] = (labelCount[s._rawLabel] || 0) + 1);
    sections.forEach(s => {
      s.label = (labelCount[s._rawLabel] > 1 && s._classCode) ? s._rawLabel + ' (' + s._classCode + ')' : s._rawLabel;
      delete s._rawLabel;
      delete s._classCode;
    });
    sections.sort((a, b) => a.component.localeCompare(b.component) || a.label.localeCompare(b.label, undefined, { numeric: true }));
    if (!sections.length) continue;
    out.push({
      code: code,
      name: ci.crseName || '',
      credits: Number(ci.totalCredits) || 0,
      klms: true,
      shortDesc: cleanField(ci.crseShortDesc),
      desc: cleanField(cat.crseDescr) || cleanField(ci.crseShortDesc),
      sections: sections,
      isMulti: false,
      associateMsg: '',
      subject: cleanField(ci.subjectArea) || (code.match(/^[A-Z]+/) || [''])[0],
      career: cleanField(ci.academicCareer) || 'UGRD',
      prereq: cleanField(cat.crsePrerequisite),
      coreq: cleanField(cat.crseCorequisite),
      equiv: cleanField(cat.equivCourseCode),
      title: cleanField(cat.crseTitle)
    });
  }
  return out;
}
export function mergeCourses(sisCourses: Course[], klmsCourses: Course[]): Course[] {
  const sis = sisCourses || [];
  const klms = klmsCourses || [];
  const out = sis.slice();
  const idxByCode = {};
  out.forEach((c, i) => { idxByCode[c.code] = i; });
  for (const k of klms){
    const idx = idxByCode[k.code];
    if (idx != null){
      // Same course in both systems: count it as SIS, but keep the KLMS course
      // data (real sections with class times); its classIds live in KLMS.
      out[idx] = Object.assign({}, k, { klms: false, cartSystem: 'klms' }) as Course;
    } else {
      out.push(k);
    }
  }
  return out;
}
