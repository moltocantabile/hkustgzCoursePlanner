import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSync } from 'esbuild';

const { outputFiles } = buildSync({ entryPoints: ['src/data/normalizer.ts'], bundle: true, format: 'esm', write: false });
const { prepareCourses } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

test('rejects non-array datasets and empty course lists', () => {
  const empty = { sisn: [], klms: [], data: [] };
  for (const key of Object.keys(empty)){
    assert.throws(() => prepareCourses({ ...empty, [key]: {} }), /JSON array/);
  }
  assert.throws(() => prepareCourses(empty), /no courses/);
});

test('course sources share meeting rules and retain their own instructor fields and cart routing', () => {
  const instructor = { firstName: 'Ada', lastName: 'Chan', instructorRoleIndEnDesc: 'SIS', instructorRole: 'KLMS' };
  const meeting = { weekDay: '5,2,7', meetingStartTime: '10:30', meetingEndTime: '12:00', location: 'A1', instructorList: [instructor, instructor] };
  const section = { classId: '1', classSection: 'L1', meetingInfoList: [meeting, { ...meeting, meetingEndTime: '09:00' }] };
  const sisn = ['A100', 'A200'].map(crseCode => ({ courseInfo: { crseCode }, classSections: [section] }));
  const klms = [{ courseInfo: { crseCode: 'A200' }, courseModuleInfos: [{ ...section, classId: '2' }] }];
  const { courses: [sis, shared] } = prepareCourses({ sisn, klms, data: [{ crseCode: 'A 200', crsePrerequisite: 'A100' }] });
  assert.equal(shared.prereq, 'A100');
  assert.equal(shared.klms, false);
  assert.equal(shared.cartSystem, 'klms');
  assert.equal(shared.sections[0].id, '2');
  for (const [course, name, role, room] of [[sis, 'Chan Ada', 'SIS', ''], [shared, 'Chan', 'KLMS', 'A1']]){
    const meetings = course.sections[0].meetings;
    assert.deepEqual(meetings.map(m => m.day), [2, 5]);
    assert.equal(meetings[0].teacher, name);
    assert.equal(meetings[0].instructors[0].role, role);
    assert.equal(meetings[0].room, room);
  }
});

test('public SIS courses use the selected term’s details and class numbers', () => {
  const courseInfo = {
    crseCode: 'COMP2000', subject: 'CS', crseName: 'Algo', crseShortDesc: 'Algorithms', crseLongDesc: 'Design and analysis',
    courseInfoPopUp: { preRequisite: 'COMP1000', coRequisite: '', ceqvCrseGrpDesc: 'MATH2000' }
  };
  const classSections = [
    { classNbr: 3123, acadCareer: 'UGRD', ssrComponent: 'LEC', ssrComponentName: 'Lecture', isPrimaryComponent: 'Y' },
    { classNbr: 3124, acadCareer: 'UGRD', ssrComponent: 'TUT', ssrComponentName: 'Tutorial', isPrimaryComponent: 'N' }
  ];
  const data = [{ crseCode: 'COMP2000', crseDescr: 'Old description', crseCorequisite: 'Old requirement' }];
  const { courses: [course] } = prepareCourses({ sisn: [{ courseInfo, classSections }], klms: [], data });
  assert.equal(course.name, 'Algorithms');
  assert.equal(course.desc, 'Design and analysis');
  assert.equal(course.subject, 'CS');
  assert.equal(course.career, 'UGRD');
  assert.equal(course.isMulti, true);
  assert.equal(course.prereq, 'COMP1000');
  assert.equal(course.coreq, '');
  assert.equal(course.equiv, 'MATH2000');
  assert.deepEqual(course.sections.map(s => [s.classNbr, s.componentName, s.primary]), [['3123', 'Lecture', true], ['3124', 'Tutorial', false]]);
});

test('public KLMS meetings can provide the instructor inline', () => {
  const meeting = { weekDay: '2', meetingStartTime: '10:00', meetingEndTime: '11:00', instructorName: 'Ada Chan', instructorRole: 'Teacher' };
  const klms = [{ courseInfo: { crseCode: 'PE100' }, courseModuleInfos: [{ classId: 'a', classCode: '017', meetingInfoList: [meeting] }] }];
  const { courses: [course] } = prepareCourses({ sisn: [], klms, data: [] });
  const [section] = course.sections;
  assert.equal(section.classNbr, '017');
  assert.equal(section.meetings[0].teacher, 'Ada Chan');
  assert.equal(section.meetings[0].instructors[0].role, 'Teacher');
});
