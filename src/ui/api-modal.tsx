import { academicTermOptions, saveApiCfg } from '../state';
import { groupCart } from './cart';
import { CloseIcon } from './icons';

const portals = { sisn: 'https://sisn.hkust-gz.edu.cn', klms: 'https://klms.hkust-gz.edu.cn' };
const sources = { sisn: 'SISN', klms: 'KLMS', data: 'Catalog' };

export function courseMarketUrl(termId?: string){
  const url = new URL('/course-market', portals.sisn);
  if (/^\d{4}$/.test(termId)) url.searchParams.set('termId', termId);
  return url.href;
}

export function ApiModal({ cfg, loadedTerm, busy, labels, missing, schedule, coursesById, profile, authError, onSignOut, onCfg, onLoad, onClose }){
  const dialog = React.useRef(null);
  const [notice, setNotice] = React.useState(authError ? { text: authError, error: true } : null);
  const groups = groupCart(schedule, coursesById);
  async function copyNumber(number: string){
    try{
      await navigator.clipboard.writeText(number);
      setNotice({ text: 'Copied class number ' + number + '.' });
    }catch{
      setNotice({ error: true, text: 'Clipboard unavailable. Drag the number or enter ' + number + ' in SISN.' });
    }
  }
  const terms = React.useMemo(academicTermOptions, []);
  React.useEffect(() => { dialog.current.showModal(); }, []);
  const set = key => e => {
    onCfg({ ...cfg, [key]: e.target.value });
    setNotice(null);
  };
  async function load(key, file?: File){
    setNotice(null);
    try{ setNotice({ text: await onLoad(key, file) }); }
    catch(ex){ setNotice({ error: true, text: ex.message }); }
  }
  function forget(){
    const next = { ...cfg, token: '', studentId: '' };
    onCfg(next);
    saveApiCfg(next);
    setNotice({ text: 'Cleared the manual token and student ID.' });
  }
  return (
    <dialog className="api-modal" ref={dialog} aria-labelledby="data-title"
      onCancel={e => busy ? e.preventDefault() : onClose()}
      onClick={e => { if (!busy && e.target === dialog.current) onClose(); }}>
      <div className="api-body">
        <div className="api-head">
          <h3 id="data-title">Course data &amp; school SSO</h3>
          <button className="cart-close" onClick={onClose} disabled={!!busy} aria-label="Close"><CloseIcon /></button>
        </div>
        <p className="api-note">Load the public <a target="_blank" rel="noreferrer" href="https://sisn.hkust-gz.edu.cn/cq">Class Schedule &amp; Quota ↗</a> without signing in.</p>
        <div className="term-row">
          <label className="api-field">
            <span>Academic term</span>
            <select value={cfg.termId} onChange={set('termId')} disabled={!!busy}>
              {terms.map(o => <option key={o.id} value={o.id}>{o.label} ({o.id})</option>)}
              {!terms.some(o => o.id === cfg.termId) && <option value={cfg.termId}>{cfg.termId}</option>}
            </select>
          </label>
          <button className="hbtn primary" disabled={!!busy} onClick={() => load('public')}>
            {busy === 'public' ? 'Loading…' : 'Load schedule'}
          </button>
        </div>
        <div className="setup">
          <b>School carts{loadedTerm && ' · ' + (terms.find(t => t.id === loadedTerm)?.label || loadedTerm)}</b>
          <p>Open Course Market in the browser where you signed in to SISN. Drag a number to <b>Class Nbr</b> or click to copy it. Search, select the matching sections and choose <b>Add to Cart</b> in SISN.</p>
          {Object.entries(portals).map(([key, url]) => {
            const courses = groups.filter(g => g.system === key);
            return <div key={key} className="school-system">
              <div className="portal">
                <div><b>{sources[key]}</b></div>
                {key === 'sisn' && <a href={courseMarketUrl(loadedTerm)} target="_blank" rel="noreferrer">Course Market ↗</a>}
                <a aria-label={'Sign in to ' + sources[key]} href={url + '/auth-sign'} target="_blank" rel="noreferrer">Sign in ↗</a>
                <a aria-label={'Review ' + sources[key] + ' cart'} href={url + '/student/student-my-cart'} target="_blank" rel="noreferrer">Review cart ↗</a>
              </div>
              {!courses.length && <small>No sections selected</small>}
              {courses.map(g => <div className="school-course" key={g.code}>
                <b>{g.code}</b>
                {g.entries.map(en => key === 'sisn' && /^\d+$/.test(en.classNbr) ?
                  <button key={en.section} type="button" draggable
                    aria-label={'Copy class number ' + en.classNbr + ' for ' + g.code + ' ' + en.label}
                    onDragStart={e => {
                      e.dataTransfer.effectAllowed = 'copy';
                      e.dataTransfer.setData('text/plain', en.classNbr);
                    }}
                    onClick={() => copyNumber(en.classNbr)}>{en.label} · {en.classNbr}</button>
                  : <span key={en.section}>{en.label}{en.classNbr && ' · ' + en.classNbr}</span>
                )}
              </div>)}
            </div>;
          })}
          {HKUST_SSO_CLIENT_ID && location.protocol === 'https:' && <div className="portal">
            {profile ? <>
              <b>{profile.name}</b>
              <button className="hbtn" onClick={onSignOut}>Sign out of CourseHelper</button>
            </> : <button className="hbtn" disabled={!!busy} onClick={async () => {
              try{ await (await import('../data/sso')).startSignIn(); }
              catch(ex){ setNotice({ error: true, text: ex.message }); }
            }}>Sign in to CourseHelper with HKUST(GZ)</button>}
          </div>}
        </div>
        {notice && <p className={'load-note' + (notice.error ? ' bad' : '')} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
        {missing.length > 0 && <div className="warn">Saved sections unavailable in the current data · {missing.map(en => en.course + ' ' + (en.label || '')).join(', ')}. Load their term to restore them.</div>}
        <details>
          <summary>Load JSON files</summary>
          {Object.entries(sources).map(([key, name]) => (
            <label className="file-row" key={key}>
              <span>{name}<small>{labels[key] || 'Not loaded'}</small></span>
              <input type="file" disabled={!!busy} accept=".json,application/json" onChange={e => {
                const file = e.target.files[0];
                e.target.value = '';
                if (file) load(key, file);
              }} />
            </label>
          ))}
        </details>
        <details>
          <summary>Manual Worker API</summary>
          <p className="api-note">Use only trusted URLs. Workers receive your manual token in the URL, where it may be logged. A successful load keeps your token and student ID in this tab.</p>
          {[['url', 'Course API URL'], ['cartUrl', 'Cart API URL'], ['enrollUrl', 'Enrollment API URL'], ['token', 'API token'], ['studentId', 'Student ID for enrollment']].map(([key, title]) => (
            <label className="api-field" key={key}>
              <span>{title}</span>
              <input value={cfg[key]} onChange={set(key)} type={key === 'token' ? 'password' : 'text'} disabled={!!busy} autoComplete="off" spellCheck={false} />
            </label>
          ))}
          <div className="api-actions">
            {Object.entries(sources).map(([key, name]) => <button className="hbtn" key={key} disabled={!!busy} onClick={() => load(key)}>
              {busy === key ? 'Loading…' : 'Load ' + name}
            </button>)}
          </div>
          <button className="hbtn danger" disabled={!!busy} onClick={forget}>Forget token and ID</button>
        </details>
      </div>
    </dialog>
  );
}
