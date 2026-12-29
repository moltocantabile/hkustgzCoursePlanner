export function LoadScreen({ error, onRetry, onOpen }){
  return (
    <div className="screen"><div className="screen-card">
      {error ? <>
        <h2>Couldn't load the school schedule</h2>
        <p role="alert">{error}</p>
        <button className="hbtn primary" onClick={onRetry}>Retry</button>{' '}
        <button className="hbtn" onClick={onOpen}>School SSO &amp; data</button>
      </> : <>
        <div className="spinner"></div>
        <h2>Loading course data…</h2>
      </>}
    </div></div>
  );
}
