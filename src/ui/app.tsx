import { LS_KEY, DAY_NAMES } from '../constants';
import { addToSystemCart, enrollSections, fetchApiPayload } from '../data/api';
import { prepareCourses } from '../data/normalizer';
import { defaultTerm, publicSchedule } from '../data/public';
import { findConflicts, meetingInRanges } from '../schedule/conflict';
import { courseDragTargets, pickTarget, pointerOverCalendar } from '../schedule/drag';
import { companionSections, makeEntry, upsertSectionChoice } from '../schedule/sections';
import { academicTermOptions, hydrateSchedule, loadApiCfg, loadSnapshot, plannerForSave, sanitizePlanner, sanitizeRanges, saveApiCfg } from '../state';
import { fmtDec, normCode, uid } from '../utils';
import { ApiModal } from './api-modal';
import { CartFab, Toasts } from './cart';
import { DepsTab } from './deps-tab';
import { LoadScreen } from './load';
import { SchedulerTab } from './scheduler-tab';
import { applyFilters, CourseCard, CourseDetail, EMPTY_FILTERS, FilterBar, filtersActive, searchCourses } from './search';
import { Timetable } from './timetable';

export function App(){
  const [loadError, setLoadError] = React.useState('');
  const [saved] = React.useState(loadSnapshot);
  const [dataset, setDataset] = React.useState(null);
  const { courses = [], catalogMap = {}, raw = { sisn: [], klms: [], data: [] }, labels = {} } = dataset || {};
  const [query, setQuery] = React.useState('');
  const [filters, setFilters] = React.useState(EMPTY_FILTERS);
  const [selected, setSelected] = React.useState(null);
  const [schedule, setSchedule] = React.useState([]);
  const [tab, setTab] = React.useState('sched');
  const [deps, setDeps] = React.useState({ key: 0, code: '' });
  const [drag, setDrag] = React.useState(null);
  const [hover, setHover] = React.useState(null);
  const [toasts, setToasts] = React.useState([]);
  const [leftOpen, setLeftOpen] = React.useState(true);
  const [rightOpen, setRightOpen] = React.useState(true);
  const [missing, setMissing] = React.useState([]);
  const [planner, setPlanner] = React.useState(() => sanitizePlanner(saved.planner));
  const [crossDrag, setCrossDrag] = React.useState(saved.crossDrag === true);
  const [cartOpen, setCartOpen] = React.useState(false);
  const [apiCfg, setApiCfg] = React.useState(loadApiCfg);
  const [apiOpen, setApiOpen] = React.useState(false);
  const [profile, setProfile] = React.useState(null);
  const [authError, setAuthError] = React.useState('');
  const [busy, setBusy] = React.useState('');
  const [blockedPeriods, setBlockedPeriods] = React.useState(() => sanitizeRanges(saved.blocked));
  const [containsSlots, setContainsSlots] = React.useState(() => sanitizeRanges(saved.contains));
  const gridRef = React.useRef(null);

  const coursesById = React.useMemo(() => { const m = {}; courses.forEach(c => m[c.code] = c); return m; }, [courses]);
  const names = React.useMemo(() => {
    const m = {};
    courses.forEach(c => m[c.code] = c.name);
    Object.keys(catalogMap).forEach(k => { if (!m[k]) m[k] = catalogMap[k].crseTitle || ''; });
    return m;
  }, [courses, catalogMap]);
  const selectedCourse = selected && coursesById[selected] ? coursesById[selected] : null;
  const scheduledIds = React.useMemo(() => new Set(schedule.map(en => en.section)), [schedule]);
  const conflictSections = React.useMemo(() => {
    const s = new Set();
    schedule.forEach((en, i) => { if (findConflicts(en.meetings, schedule.filter((e, j) => j !== i)).length) s.add(en.section); });
    return s;
  }, [schedule]);

  function toast(msg){
    const id = uid();
    setToasts(t => t.concat([{ id: id, msg: msg }]));
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2600);
  }

  function restore(entries, list){
    const next = hydrateSchedule(entries, list);
    setSchedule(next.schedule);
    setMissing(next.missing);
  }

  function loadData(raw, labels, source){
    const prepared = prepareCourses(raw);
    const terms = new Set<string>();
    for (const c of prepared.courses) for (const section of c.sections) if (section.termId) terms.add(section.termId);
    if (terms.size > 1) throw new Error('These sections belong to different terms. Load a full term instead.');
    const [termId] = terms;
    const entries = dataset ? schedule.concat(missing) : (Array.isArray(saved.schedule) ? saved.schedule : []);
    restore(entries, prepared.courses);
    setDataset({ raw, labels, source, termId, ...prepared });
    if (termId) setApiCfg(prev => ({ ...prev, termId }));
    setSelected(null);
  }

  async function loadPublic(termId){
    const { sisn, klms } = await publicSchedule(termId);
    loadData({ sisn, klms: klms || [], data: raw.data },
      { sisn: 'SISN · ' + termId, klms: klms ? 'KLMS · ' + termId : 'Unavailable', data: labels.data },
      klms ? 'Public schedule' : 'SISN only');
    return klms ? 'Loaded ' + sisn.length + ' SISN and ' + klms.length + ' KLMS courses.' : 'SISN loaded. KLMS unavailable. Try refreshing later.';
  }

  async function start(){
    setLoadError('');
    try{
      const term = saved.termId || (saved.schedule?.length ? apiCfg.termId : await defaultTerm());
      setApiCfg(prev => ({ ...prev, termId: term }));
      await loadPublic(term);
    }catch{
      setLoadError('Check your connection, choose another term or load your own course files.');
    }
  }

  async function replaceSource(type, file?: File){
    setBusy(type);
    try{
      const { termId } = apiCfg;
      if (type === 'public') return await loadPublic(termId);
      if (type === 'data' && !dataset) throw new Error('Load SISN or KLMS courses before adding the catalog.');
      const rows = file ? JSON.parse(await file.text()) : await fetchApiPayload(apiCfg, type);
      const label = file ? file.name : type.toUpperCase() + ' · ' + termId;
      const next = { ...raw, [type]: rows };
      const nextLabels = { ...labels, [type]: label };
      if (type !== 'data' && Array.isArray(rows)){
        const other = type === 'sisn' ? 'klms' : 'sisn';
        const first = rows[0]?.classSections?.[0] || rows[0]?.courseModuleInfos?.[0];
        if (first?.termId && String(first.termId) !== dataset?.termId){
          next[other] = [];
          nextLabels[other] = 'Not loaded for this term';
        }
      }
      loadData(next, nextLabels, file ? 'Custom files' : 'Worker API');
      if (!file) saveApiCfg(apiCfg);
      return 'Loaded ' + rows.length + ' records from ' + label;
    }finally{
      setBusy('');
    }
  }

  async function submit(action: 'cart' | 'enroll'){
    if (!apiCfg.token.trim()) return setApiOpen(true);
    if (!schedule.length) return toast('Your timetable is empty.');
    const enrolling = action === 'enroll';
    const summary = schedule.map(en => en.course + ' ' + en.label).join(', ');
    const question = enrolling ? 'Submit enrollment for these sections?' : 'Add these sections to your school cart?';
    if (!window.confirm(question + '\nTerm ' + dataset.termId + '\n\n' + summary)) return;
    setBusy(action);
    try{
      if (enrolling){
        const r = await enrollSections(apiCfg, schedule, coursesById);
        const errors = r.failed.map(f => f.classId + ' (' + f.error + ')');
        toast(['Enrolled ' + r.added + ' section(s)', ...errors].join(' · '));
      }else{
        const r = await addToSystemCart(apiCfg, schedule, coursesById);
        const failed = r.failed.length ? ' · failed: ' + r.failed.join(', ') : '';
        toast(['Added ' + r.added + ' section(s) to cart' + failed, ...r.errors].join(' · '));
      }
    }catch(ex){
      toast('Request failed · ' + ex.message);
    }finally{
      setBusy('');
    }
  }

  React.useEffect(() => {
    if (HKUST_SSO_CLIENT_ID){
      import('../data/sso').then(m => m.finishSignIn()).then(account => {
        if (account){ setProfile(account); setApiOpen(true); }
      }).catch(() => { setAuthError('Sign-in did not complete. Please try again.'); setApiOpen(true); });
    }
  }, []);
  React.useEffect(() => {
    if (!profile) return;
    const id = setTimeout(() => setProfile(null), Math.max(0, profile.expiresAt - Date.now()));
    return () => clearTimeout(id);
  }, [profile]);

  React.useEffect(() => { start(); }, []);

  function currentSnapshot(){
    return {
      termId: dataset.termId,
      schedule: schedule.concat(missing).map(en => ({ course: en.course, section: en.section, label: en.label })),
      planner: plannerForSave(planner),
      crossDrag: !!crossDrag,
      blocked: blockedPeriods.map(b => ({ day: b.day, start: b.start, end: b.end })),
      contains: containsSlots.map(c => ({ day: c.day, start: c.start, end: c.end })),
      savedAt: new Date().toISOString()
    };
  }
  function writeLocal(){
    try{
      localStorage.setItem(LS_KEY, JSON.stringify(currentSnapshot()));
      return true;
    }catch{ return false; }
  }
  function saveLocal(){
    toast(writeLocal() ? 'Saved in this browser' : 'Cannot save locally. Use Export to keep a copy.');
  }
  function exportSave(){
    const blob = new Blob([JSON.stringify(currentSnapshot(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'hkust-planner-save.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Exported planner save file');
  }
  async function onPickSave(e){
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try{
      const plan = JSON.parse(await file.text());
      if (!Array.isArray(plan?.schedule) && !Array.isArray(plan?.planner?.items)) throw new Error('Expected a planner save');
      if (plan.schedule !== undefined){
        if (!Array.isArray(plan.schedule) || plan.schedule.some(e => !e || typeof e.section !== 'string' || !e.section.trim() ||
          typeof e.course !== 'string' || !e.course.trim())) throw new Error('Invalid saved sections');
        restore(plan.schedule, courses);
      }
      if (plan.planner) setPlanner(sanitizePlanner(plan.planner));
      if (typeof plan.crossDrag === 'boolean') setCrossDrag(plan.crossDrag);
      if (Array.isArray(plan.blocked)) setBlockedPeriods(sanitizeRanges(plan.blocked));
      if (Array.isArray(plan.contains)) setContainsSlots(sanitizeRanges(plan.contains));
      toast('Loaded ' + file.name);
    }catch(ex){
      toast('Could not import save · ' + ex.message);
    }
  }

  React.useEffect(() => {
    if (dataset) writeLocal();
  }, [schedule, missing, planner, blockedPeriods, containsSlots, crossDrag, dataset]);

  React.useEffect(() => {
    const clear = () => { setDrag(null); setHover(null); };
    window.addEventListener('dragend', clear);
    return () => window.removeEventListener('dragend', clear);
  }, []);

  function addSection(course, section){
    const extras = companionSections(course, section).map(x => x.label);
    setSchedule(prev => upsertSectionChoice(prev, course, section));
    toast('Added ' + course.code + ' ' + section.label + (extras.length ? ' + ' + extras.join(', ') : ''));
  }
  function removeSection(sectionId){
    setSchedule(prev => {
      const hit = prev.find(en => en.section === sectionId);
      if (!hit) return prev;
      const course = coursesById[hit.course];
      const section = course && course.sections.find(sec => sec.id === sectionId);
      const bundle = section ? [section].concat(companionSections(course, section)) : [];
      const ids = {};
      ids[sectionId] = true;
      bundle.forEach(sec => { if (sec && sec.id) ids[sec.id] = true; });
      return prev.filter(en => !ids[en.section]);
    });
  }
  function addBlockedRanges(ranges){
    const clean = sanitizeRanges(ranges);
    if (!clean.length) return;
    setBlockedPeriods(prev => prev.concat(clean));
    toast('Blocked ' + clean.map(r => DAY_NAMES[r.day] + ' ' + fmtDec(r.start) + '–' + fmtDec(r.end)).join(', '));
  }
  function removeBlocked(id){
    setBlockedPeriods(prev => prev.filter(b => b.id !== id));
  }
  function setContainsRanges(ranges){
    const clean = sanitizeRanges(ranges);
    setContainsSlots(clean);
    if (clean.length) toast('Plan filter: only plans with classes ' + clean.map(r => DAY_NAMES[r.day] + ' ' + fmtDec(r.start) + '–' + fmtDec(r.end)).join(', '));
  }
  function removeContains(id){
    setContainsSlots(prev => prev.filter(c => c.id !== id));
  }
  function switchSection(courseCode, section){
    const course = coursesById[courseCode];
    if (!course) return;
    const extras = companionSections(course, section).map(x => x.label);
    setSchedule(prev => upsertSectionChoice(prev, course, section));
    toast('Switched ' + courseCode + ' to ' + section.label + (extras.length ? ' + ' + extras.join(', ') : ''));
  }
  function beginCrossDrag(e, course, origin){
    e.dataTransfer.setData('text/plain', course.code);
    e.dataTransfer.effectAllowed = 'copy';
    const targets = courseDragTargets(course, schedule);
    const originLabel = origin && origin.label ? origin.label : course.code;
    setDrag({ mode: 'cross', course: course.code, section: origin && origin.id, label: originLabel, targets: targets, raw: origin || null });
    setHover({ meetings: [], conflicts: [], active: null });
  }
  function startPoolDrag(e, course, section){
    if (crossDrag){
      beginCrossDrag(e, course, section);
      return;
    }
    e.dataTransfer.setData('text/plain', section.id);
    e.dataTransfer.effectAllowed = 'copy';
    const extras = companionSections(course, section);
    const meetings = section.meetings.concat(...extras.map(x => x.meetings));
    const label = [section.label].concat(extras.map(x => x.label)).join('+');
    setDrag({ mode: 'section', course: course.code, section: section.id, label: label, meetings: meetings, raw: section });
    setHover(null);
  }
  function startCourseDrag(e, course){
    if (!crossDrag) return;
    const first = (course.sections || []).find(sec => sec.meetings && sec.meetings.length);
    beginCrossDrag(e, course, first || null);
  }
  function startBlockDrag(e, en){
    if (!crossDrag) return;
    const course = coursesById[en.course];
    if (!course) return;
    const section = course.sections.find(sec => sec.id === en.section) || { id: en.section, label: en.label, meetings: en.meetings };
    beginCrossDrag(e, course, section);
  }
  function handleDragOver(e){
    if (!drag) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    const el = gridRef.current;
    if (!el || !pointerOverCalendar(e, el)){
      setHover(null);
      return;
    }
    if (drag.mode === 'cross'){
      const active = pickTarget(drag.targets, e, el);
      const conflicts = active ? active.conflicts.slice() : [];
      if (active && (active.meetings || []).some(m => meetingInRanges(m, blockedPeriods))) conflicts.push({ type: 'blocked' });
      setHover({ meetings: active ? active.meetings : [], conflicts: conflicts, active: active });
      return;
    }
    const others = schedule.filter(en => en.course !== drag.course || (drag.raw && en.component !== drag.raw.component));
    const conflicts = findConflicts(drag.meetings, others);
    if (schedule.some(en => en.section === drag.section)) conflicts.push({ type: 'duplicate' });
    if ((drag.meetings || []).some(m => meetingInRanges(m, blockedPeriods))) conflicts.push({ type: 'blocked' });
    setHover({ meetings: drag.meetings, conflicts: conflicts });
  }
  function handleDragLeave(e){
    const to = e.relatedTarget;
    if (!to || (gridRef.current && !gridRef.current.contains(to))) setHover(null);
  }
  function handleDrop(e){
    e.preventDefault();
    if (!drag || !hover) { setDrag(null); setHover(null); return; }
    const course = coursesById[drag.course];
    if (drag.mode === 'cross'){
      if (course && hover.active && hover.active.bundle){
        setSchedule(prev => {
          let next = prev.filter(en => en.course !== course.code);
          hover.active.bundle.forEach(entry => {
            const sec = course.sections.find(sec => sec.id === entry.section);
            if (sec && sec.meetings && sec.meetings.length) next.push(makeEntry(course.code, sec));
          });
          return next;
        });
        toast((schedule.some(en => en.course === course.code) ? 'Moved ' : 'Added ') + course.code + ' ' + hover.active.label);
      }
      setDrag(null);
      setHover(null);
      return;
    }
    if (course && drag.raw){
      setSchedule(prev => upsertSectionChoice(prev, course, drag.raw));
      toast('Added ' + drag.course + ' ' + drag.label);
    }
    setDrag(null);
    setHover(null);
  }
  function applySolution(sol, requestCodes){
    const { schedule: entries, missing } = hydrateSchedule(sol.entries || sol, courses);
    if (missing.length || !entries.length) return toast('Please generate a new plan for this term.');
    const codes = new Set(requestCodes.map(normCode));
    for (const entry of entries) codes.add(entry.course);
    setSchedule(prev => prev.filter(en => !codes.has(en.course)).concat(entries));
    toast('Applied ' + entries.length + ' section(s) to the timetable');
  }
  function openDeps(code){
    setDeps(d => ({ key: d.key + 1, code: code || '' }));
    setTab('deps');
    setRightOpen(true);
  }
  function jumpTo(code){
    const c = normCode(code);
    setDeps(d => ({ key: d.key + 1, code: c }));
    setTab('deps');
    setRightOpen(true);
    if (coursesById[c]){ setQuery(c); setSelected(c); setLeftOpen(true); }
  }
  function clearSchedule(){
    const count = schedule.length + missing.length;
    if (!count) return;
    const hidden = missing.length ? ', including ' + missing.length + ' unavailable in this term' : '';
    if (window.confirm('Remove all ' + count + ' saved section(s)' + hidden + '?')){
      setSchedule([]);
      setMissing([]);
      toast('Schedule cleared');
    }
  }

  const modal = apiOpen && <ApiModal cfg={apiCfg} loadedTerm={dataset?.termId} busy={busy} labels={labels} missing={missing}
    schedule={schedule} coursesById={coursesById} profile={profile} authError={authError} onSignOut={() => setProfile(null)}
    onCfg={setApiCfg} onLoad={replaceSource} onClose={() => {
      setApiOpen(false);
      setAuthError('');
      if (dataset?.termId) setApiCfg(prev => ({ ...prev, termId: dataset.termId }));
    }} />;
  if (!dataset) return <>
    <LoadScreen error={loadError} onRetry={start} onOpen={() => setApiOpen(true)} />
    {loadError && modal}
  </>;

  const term = academicTermOptions().find(o => o.id === dataset.termId);
  const results = applyFilters(searchCourses(courses, query), filters, schedule);
  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">CourseHelper<small>HKUST(GZ) · Course planner</small></div>
        <button className="hbtn primary" onClick={() => setApiOpen(true)} disabled={!!busy}>School SSO &amp; data</button>
        <div className="header-status">
          <span className={'status-pill' + (dataset.source === 'Public schedule' ? ' ok' : '')}>
            {term?.label || dataset.termId} · {dataset.source}
          </span>
          <span className="status-pill" title={dataset.labels.sisn}>SISN · {dataset.raw.sisn.length}</span>
          <span className="status-pill" title={dataset.labels.klms}>KLMS · {dataset.raw.klms.length}</span>
          {missing.length > 0 && <button className="status-pill bad" onClick={() => setApiOpen(true)}
            title="Load the corresponding term to restore these saved sections">{missing.length} unavailable</button>}
        </div>
        <div className="spacer"></div>
        <div className="save-group">
          <button className="hbtn" title="Save timetable and auto-schedule list in this browser" onClick={saveLocal}>Save</button>
          <button className="hbtn" title="Download a JSON backup" onClick={exportSave}>Export</button>
          <label className="hbtn file" title="Import a previously exported save file">
            Import
            <input className="hfile" type="file" accept=".json,application/json" onChange={onPickSave} />
          </label>
        </div>
        {apiCfg.token.trim() && <>
          <button className="hbtn" onClick={() => submit('cart')} disabled={!!busy}>{busy === 'cart' ? 'Adding…' : 'Add to system cart'}</button>
          <button className="hbtn" onClick={() => submit('enroll')} disabled={!!busy}>{busy === 'enroll' ? 'Enrolling…' : 'Enroll'}</button>
        </>}
        <button className="hbtn danger" onClick={clearSchedule}>Clear timetable</button>
      </header>
      <main className={'app-main' + (leftOpen ? '' : ' left-collapsed') + (rightOpen ? '' : ' right-collapsed')}>
        <aside className={'left' + (leftOpen ? '' : ' collapsed')}>
          {leftOpen ? (
          <React.Fragment>
          <div className="pane-head">
            <span className="pane-title">Search</span>
            <div className="spacer"></div>
            <button className="pane-toggle" title="Collapse search" onClick={() => setLeftOpen(false)}>‹</button>
          </div>
          <div className="search-box">
            <input value={query} placeholder="Search code / name / description…  e.g. AI, AIAA2205, Introduction"
              onChange={(e) => setQuery(e.target.value)} />
            {query ? <button className="search-clear" onClick={() => setQuery('')}>✕</button> : null}
          </div>
          <FilterBar courses={courses} filters={filters} setFilters={setFilters} />
          <div className="left-scroll">
            {selectedCourse ? (
              <CourseDetail course={selectedCourse} scheduledIds={scheduledIds} conflictSections={conflictSections}
                onAdd={addSection} onRemove={removeSection} onOpenDeps={openDeps}
                onBack={() => setSelected(null)} onDragStartSec={startPoolDrag}
                filters={filters} schedule={schedule} />
            ) : (
              <div>
                <div className="list-hint">{results.length} course{results.length === 1 ? '' : 's'}{(query || filtersActive(filters)) ? ' matched' : ''}{query ? ' · "' + query + '"' : ''} — click to inspect</div>
                {results.map(c => <CourseCard key={c.code} c={c} onClick={() => setSelected(c.code)} crossDrag={crossDrag} onDragCourse={startCourseDrag} />)}
                {!results.length ? <div className="no-sections">No courses match the current search / filters.</div> : null}
              </div>
            )}
          </div>
          </React.Fragment>
          ) : (
            <button className="pane-rail" title="Expand search" onClick={() => setLeftOpen(true)}>Search</button>
          )}
        </aside>
        <section className="center">
          <Timetable schedule={schedule} coursesById={coursesById} drag={drag} hover={hover} gridRef={gridRef}
            onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
            onRemoveEntry={removeSection} crossDrag={crossDrag} onToggleCrossDrag={setCrossDrag}
            onDragBlock={startBlockDrag} blockedPeriods={blockedPeriods} onAddBlocked={addBlockedRanges}
            onRemoveBlocked={removeBlocked} containsSlots={containsSlots} onRemoveContains={removeContains}
            onSetContains={setContainsRanges} onSwitchSection={switchSection} />
        </section>
        <aside className={'right' + (rightOpen ? '' : ' collapsed')}>
          {rightOpen ? (
          <React.Fragment>
          <div className="tabs">
            <button className={'tab' + (tab === 'sched' ? ' active' : '')} onClick={() => setTab('sched')}>Auto Scheduler</button>
            <button className={'tab' + (tab === 'deps' ? ' active' : '')} onClick={() => setTab('deps')}>Dependencies</button>
            <div className="spacer"></div>
            <button className="pane-toggle" title="Collapse planner" onClick={() => setRightOpen(false)}>›</button>
          </div>
          <div className="tab-body">
            {tab === 'sched'
              ? <SchedulerTab courses={courses} coursesById={coursesById} onApply={applySolution} planner={planner} onPlannerChange={setPlanner} lockedSchedule={schedule} blockedPeriods={blockedPeriods} containsSlots={containsSlots} onContainsChange={setContainsSlots} />
              : <DepsTab key={'deps' + deps.key} initialCode={deps.code} courses={courses} coursesById={coursesById}
                  catalogMap={catalogMap} names={names} onJump={jumpTo} />}
          </div>
          </React.Fragment>
          ) : (
            <button className="pane-rail" title="Expand planner" onClick={() => setRightOpen(true)}>Planner</button>
          )}
        </aside>
      </main>
      <CartFab
        schedule={schedule}
        coursesById={coursesById}
        open={cartOpen}
        onToggle={() => setCartOpen(v => !v)}
        onClose={() => setCartOpen(false)}
        onSchoolCart={() => { setCartOpen(false); setApiOpen(true); }}
        onOpenCourse={(code) => { setSelected(code); setLeftOpen(true); setCartOpen(false); }}
        onRemoveSection={removeSection}
        onRemoveCourse={(code) => { setSchedule(prev => prev.filter(en => en.course !== code)); toast('Removed ' + code); }}
      />
      {modal}
      <Toasts items={toasts} />
    </div>
  );
}
