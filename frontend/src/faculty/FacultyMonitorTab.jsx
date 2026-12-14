import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIcon, FilterIcon, RefreshIcon } from '../student/Icons.jsx';
import { formatIstTime, humanizeToken, statusTone } from '../student/formatters.js';

const STATUS_OPTIONS = [
  'SCHEDULED',
  'ON_TIME',
  'DELAYED',
  'POSTPONED',
  'EARLY_COMPLETION',
  'TEACHER_ABSENT'
];

export default function FacultyMonitorTab({ api }) {
  const [filters, setFilters] = useState({
    date: '',
    mode: '',
    status: '',
    search: '',
    batch: ''
  });
  const [showFilters, setShowFilters] = useState(false);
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
          setError(`Monitor refresh failed: ${e.message}`);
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

  const activeFilterCount = Object.values(filters).filter(Boolean).length;
  const summary = data?.summary;

  return (
    <>
      <div className="sp-section-head">
        <div>
          <h3>Live class monitor</h3>
          <p className="sp-section-sub">
            Auto-refreshes every 15s while active · {data?.date ? `${data.date} IST` : 'IST'}
          </p>
        </div>

        <div className="sp-pill-group">
          <button
            type="button"
            className="sp-btn-sm"
            onClick={() => setShowFilters(prev => !prev)}
            aria-expanded={showFilters}
          >
            <FilterIcon width={14} height={14} />
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
          <button
            type="button"
            className="sp-btn-sm"
            onClick={() => load()}
            aria-label="Refresh monitor"
          >
            <RefreshIcon width={14} height={14} />
            Refresh
          </button>
        </div>
      </div>

      {showFilters && (
        <section className="sp-card" aria-label="Monitor filters">
          <div className="sp-date-grid">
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
          </div>
          <label>
            Search batch or course
            <input
              type="search"
              maxLength={80}
              placeholder="Search…"
              value={filters.search}
              onChange={e => setFilters({ ...filters, search: e.target.value })}
            />
          </label>
          {activeFilterCount > 0 && (
            <button
              type="button"
              className="sp-btn-sm"
              onClick={() =>
                setFilters({ date: '', mode: '', status: '', search: '', batch: '' })
              }
            >
              Clear all filters
            </button>
          )}
        </section>
      )}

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
              <h4>No matching sessions</h4>
              <p>Try adjusting your date, mode, or status filters above.</p>
            </div>
          ) : (
            <div className="sp-class-grid">
              {data.rows.map(row => (
                <article key={row._id} className="sp-card">
                  <div className="sp-card-top">
                    <div className="sp-pill-group">
                      <span
                        className={`sp-pill ${row.mode === 'ONLINE' ? 'is-online' : 'is-offline'}`}
                      >
                        {humanizeToken(row.mode)}
                      </span>
                      <span className={`sp-pill ${statusTone(row.classStatus)}`}>
                        {humanizeToken(row.classStatus)}
                      </span>
                    </div>
                    <span className="sp-pill is-slate">
                      {row.punches} punches · {row.absences} absent
                    </span>
                  </div>

                  <div>
                    <strong style={{ display: 'block', fontSize: '0.98rem' }}>
                      {row.batchCode || 'Batch'}
                    </strong>
                    <small>{row.courseName || 'Course'}</small>
                  </div>

                  <div className="sp-location-box">
                    <div className="sp-location-text">
                      <span>
                        Scheduled:{' '}
                        <strong>
                          {formatIstTime(row.scheduledStartAt)} – {formatIstTime(row.scheduledEndAt)}
                        </strong>
                      </span>
                    </div>
                    {row.actualStartAt && (
                      <span className="sp-duration">
                        Actual: {formatIstTime(row.actualStartAt)}
                        {row.actualEndAt ? ` – ${formatIstTime(row.actualEndAt)}` : ''}
                      </span>
                    )}
                  </div>
                </article>
              ))}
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
