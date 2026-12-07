import React, { useCallback, useEffect, useRef, useState } from 'react';

const statusOptions = ['SCHEDULED', 'ON_TIME', 'DELAYED', 'POSTPONED', 'EARLY_COMPLETION', 'TEACHER_ABSENT'];
const time = value => value ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value)) : '—';
export default function Dashboard({ api }) {
  const [filters, setFilters] = useState({ date: '', mode: '', status: '', search: '', batch: '', faculty: '' });
  const [data, setData] = useState(null); const [cursor, setCursor] = useState(null); const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const requestVersion = useRef(0);
  const load = useCallback(async (next) => {
    const version = ++requestVersion.current;
    try {
      const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)); if (next) params.set('cursor', next);
      const response = await api(`sessions/live?${params}`);
      if (version !== requestVersion.current) return;
      setData(previous => next && previous ? { ...response.data, rows: [...previous.rows, ...response.data.rows] } : response.data); setCursor(response.meta.nextCursor); setError('');
    } catch (e) { if (version === requestVersion.current) setError(`Dashboard refresh failed: ${e.message}`); } finally { if (version === requestVersion.current) setLoading(false); }
  }, [api, filters]);
  useEffect(() => { setLoading(true); setData(null); setCursor(null); load(); const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 15000); const resume = () => { if (document.visibilityState === 'visible') load(); }; document.addEventListener('visibilitychange', resume); window.addEventListener('online', resume); return () => { requestVersion.current++; clearInterval(timer); document.removeEventListener('visibilitychange', resume); window.removeEventListener('online', resume); }; }, [load]);
  const summary = data?.summary;
  return <section aria-labelledby="dashboard-title"><h2 id="dashboard-title">Live class monitor</h2><p>Data refreshes every 15 seconds while this page is visible. Times shown are IST.</p>
    <div className="dashboard-filters"><label>Class date<input type="date" value={filters.date} onChange={e => setFilters({ ...filters, date: e.target.value })} /></label><label>Mode<select value={filters.mode} onChange={e => setFilters({ ...filters, mode: e.target.value })}><option value="">All modes</option><option value="ONLINE">Online</option><option value="OFFLINE">Offline</option></select></label><label>Status<select value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value })}><option value="">All statuses</option>{statusOptions.map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label><label>Batch<input type="search" maxLength="80" value={filters.batch} onChange={e => setFilters({ ...filters, batch: e.target.value })} /></label><label>Faculty<input type="search" maxLength="80" value={filters.faculty} onChange={e => setFilters({ ...filters, faculty: e.target.value })} /></label><label>Search batch, course or faculty<input type="search" maxLength="80" value={filters.search} onChange={e => setFilters({ ...filters, search: e.target.value })} /></label><button type="button" className="tab" onClick={() => load()}>Refresh</button></div>
    {error && <p role="alert" className="notice">{error} Previously displayed data may be stale.</p>}{loading && !data ? <p>Loading dashboard…</p> : data && <><p>Showing {data.date} IST. Counts cover all matching sessions, including pages not shown.</p><div className="kpis">{[['Sessions', summary.scheduled], ['On time', summary.onTime], ['Delayed / postponed', summary.delayedPostponed], ['Absence records', summary.absences], ['Recorded punches', summary.punches]].map(([title, value]) => <div className="kpi" key={title}><span>{title}</span><strong>{value}</strong></div>)}</div>
      {data.rows.length === 0 ? <p>No sessions match these filters.</p> : <div className="table-wrap"><table><thead><tr>{['Batch / course', 'Mode', 'Faculty', 'Scheduled IST', 'Actual IST', 'Class status', 'Absences', 'Punches'].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead><tbody>{data.rows.map(row => <tr key={row._id}><td>{row.batchCode || '—'}<br /><small>{row.courseName || '—'}</small></td><td>{row.mode}</td><td>{row.facultyName || '—'}</td><td>{time(row.scheduledStartAt)}–{time(row.scheduledEndAt)}</td><td>{time(row.actualStartAt)}–{time(row.actualEndAt)}</td><td>{row.classStatus.replaceAll('_', ' ')}</td><td>{row.absences}</td><td>{row.punches}</td></tr>)}</tbody></table></div>}{cursor && <button className="tab" type="button" onClick={() => load(cursor)}>Load more</button>}</>}
  </section>;
}
