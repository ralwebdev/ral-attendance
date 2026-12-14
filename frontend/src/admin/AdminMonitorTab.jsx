import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIcon, RefreshIcon, UsersIcon } from '../student/Icons.jsx';
import { formatIstTime, humanizeToken, statusTone } from '../student/formatters.js';

const STATUS_OPTIONS = [
  'SCHEDULED',
  'ON_TIME',
  'DELAYED',
  'POSTPONED',
  'EARLY_COMPLETION',
  'TEACHER_ABSENT'
];

export default function AdminMonitorTab({ api, onInspectSession }) {
  const [filters, setFilters] = useState({
    date: '',
    mode: '',
    status: '',
    search: '',
    batch: '',
    faculty: ''
  });
  const [data, setData] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const requestVersion = useRef(0);

  const load = useCallback(
    async next => {
      const version = ++requestVersion.current;
      try {
        const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
        if (next) params.set('cursor', next);
        const response = await api(`sessions/live?${params}`);
        if (version !== requestVersion.current) return;
        setData(previous =>
          next && previous
            ? { ...response.data, rows: [...previous.rows, ...response.data.rows] }
            : response.data
        );
        setCursor(response.meta.nextCursor);
        setError('');
      } catch (e) {
        if (version === requestVersion.current) {
          setError(`Dashboard refresh failed: ${e.message}`);
        }
      } finally {
        if (version === requestVersion.current) setLoading(false);
      }
    },
    [api, filters]
  );

  useEffect(() => {
    setLoading(true);
    setData(null);
    setCursor(null);
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 15000);
    const resume = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      requestVersion.current++;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [load]);

  const activeFilters = Object.values(filters).filter(Boolean).length;
  const summary = data?.summary;

  return (
    <>
      <div className="sp-section-head">
        <div>
          <h3>Live class monitor</h3>
          <p className="sp-section-sub">
            Auto-refreshes every 15s while visible · Showing {data?.date ? `${data.date} IST` : 'today IST'}
          </p>
        </div>

        <div className="sp-pill-group">
          {activeFilters > 0 && (
            <button
              type="button"
              className="sp-btn-sm"
              onClick={() =>
                setFilters({ date: '', mode: '', status: '', search: '', batch: '', faculty: '' })
              }
            >
              Clear filters ({activeFilters})
            </button>
          )}
          <button type="button" className="sp-btn-sm" onClick={() => load()}>
            <RefreshIcon width={14} height={14} />
            Refresh
          </button>
        </div>
      </div>

      <section className="sp-card" aria-label="Monitor filters">
        <div className="ap-filter-grid">
          <label>
            Class date
            <input
              type="date"
              value={filters.date}
              onChange={e => setFilters({ ...filters, date: e.target.value })}
            />
          </label>
          <label>
            Mode
            <select
              value={filters.mode}
              onChange={e => setFilters({ ...filters, mode: e.target.value })}
            >
              <option value="">All modes</option>
              <option value="ONLINE">Online</option>
              <option value="OFFLINE">Offline</option>
            </select>
          </label>
          <label>
            Status
            <select
              value={filters.status}
              onChange={e => setFilters({ ...filters, status: e.target.value })}
            >
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map(value => (
                <option key={value} value={value}>
                  {humanizeToken(value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Batch
            <input
              type="search"
              maxLength={80}
              placeholder="Batch code"
              value={filters.batch}
              onChange={e => setFilters({ ...filters, batch: e.target.value })}
            />
          </label>
          <label>
            Faculty
            <input
              type="search"
              maxLength={80}
              placeholder="Faculty name"
              value={filters.faculty}
              onChange={e => setFilters({ ...filters, faculty: e.target.value })}
            />
          </label>
          <label>
            Search all
            <input
              type="search"
              maxLength={80}
              placeholder="Batch, course, or faculty…"
              value={filters.search}
              onChange={e => setFilters({ ...filters, search: e.target.value })}
            />
          </label>
        </div>
      </section>

      {error && (
        <div className="sp-banner is-error" role="alert">
          <span>{error} Previously displayed data may be stale.</span>
        </div>
      )}

      {loading && !data ? (
        <div className="sp-class-grid" aria-busy="true">
          <div className="sp-skeleton" />
          <div className="sp-skeleton" />
        </div>
      ) : data ? (
        <>
          <div className="fp-kpi-grid">
            <div className="sp-stat-tile is-slate">
              <span>Sessions</span>
              <strong>{summary.scheduled}</strong>
            </div>
            <div className="sp-stat-tile is-emerald">
              <span>On time</span>
              <strong>{summary.onTime}</strong>
            </div>
            <div className="sp-stat-tile is-amber">
              <span>Delayed / Postponed</span>
              <strong>{summary.delayedPostponed}</strong>
            </div>
            <div className="sp-stat-tile is-red">
              <span>Absences</span>
              <strong>{summary.absences}</strong>
            </div>
            <div className="sp-stat-tile is-slate">
              <span>Punches</span>
              <strong>{summary.punches}</strong>
            </div>
          </div>

          {data.rows.length === 0 ? (
            <div className="sp-empty">
              <div className="sp-empty-icon">
                <ActivityIcon width={24} height={24} />
              </div>
              <h4>No sessions match these filters</h4>
              <p>Counts cover all matching sessions, including pages not shown.</p>
            </div>
          ) : (
            <div className="ap-table-card">
              <div className="table-wrap" style={{ margin: 0 }}>
                <table className="ap-table">
                  <thead>
                    <tr>
                      <th scope="col">Batch / Course</th>
                      <th scope="col">Mode</th>
                      <th scope="col">Faculty</th>
                      <th scope="col">Scheduled IST</th>
                      <th scope="col">Actual IST</th>
                      <th scope="col">Class status</th>
                      <th scope="col">Absences</th>
                      <th scope="col">Punches</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map(row => (
                      <tr key={row._id}>
                        <td>
                          <strong>{row.batchCode || '—'}</strong>
                          <br />
                          <small>{row.courseName || '—'}</small>
                        </td>
                        <td>
                          <span
                            className={`sp-pill ${row.mode === 'ONLINE' ? 'is-online' : 'is-offline'}`}
                          >
                            {humanizeToken(row.mode)}
                          </span>
                        </td>
                        <td>{row.facultyName || '—'}</td>
                        <td className="ap-tabular">
                          {formatIstTime(row.scheduledStartAt)} – {formatIstTime(row.scheduledEndAt)}
                        </td>
                        <td className="ap-tabular">
                          {row.actualStartAt
                            ? `${formatIstTime(row.actualStartAt)} – ${formatIstTime(row.actualEndAt)}`
                            : '—'}
                        </td>
                        <td>
                          <span className={`sp-pill ${statusTone(row.classStatus)}`}>
                            {humanizeToken(row.classStatus)}
                          </span>
                        </td>
                        <td className="ap-tabular">{row.absences}</td>
                        <td className="ap-tabular">{row.punches}</td>
                        <td>
                          <button
                            type="button"
                            className="sp-btn-sm"
                            onClick={() => onInspectSession(row._id)}
                          >
                            <UsersIcon width={13} height={13} />
                            Roster
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {cursor && (
            <button type="button" className="sp-load-more" onClick={() => load(cursor)}>
              Load more sessions
            </button>
          )}
        </>
      ) : null}
    </>
  );
}
