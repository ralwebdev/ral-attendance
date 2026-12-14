import React, { useState } from 'react';
import { HistoryIcon } from './Icons.jsx';
import {
  computeAttendanceStats,
  formatIstDateTime,
  humanizeToken,
  sourceLabel,
  statusTone
} from './formatters.js';

const FILTERS = ['ALL', 'PRESENT', 'LATE', 'ABSENT', 'PENDING'];

export default function StudentHistoryTab({
  history,
  historyCursor,
  loading,
  onLoadMore
}) {
  const [filter, setFilter] = useState('ALL');

  const records = history || [];
  const stats = computeAttendanceStats(records);
  const sorted = [...records].sort(
    (a, b) => new Date(b.createdAt || b.clockInAt || 0).getTime() - new Date(a.createdAt || a.clockInAt || 0).getTime()
  );
  const filtered = filter === 'ALL' ? sorted : sorted.filter(r => r.status === filter);

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const pct = stats.rate ?? 0;
  const dashOffset = circumference - (pct / 100) * circumference;

  return (
    <>
      <section className="sp-analytics-card" aria-label="Attendance summary">
        <div className="sp-ring-row">
          <div className="sp-ring-wrap" aria-hidden="true">
            <svg viewBox="0 0 84 84">
              <circle cx="42" cy="42" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="8" />
              <circle
                cx="42"
                cy="42"
                r={radius}
                fill="none"
                stroke={pct >= 75 ? '#059669' : pct >= 50 ? '#d97706' : '#dc2626'}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={stats.rate === null ? circumference : dashOffset}
              />
            </svg>
            <div className="sp-ring-center">{stats.rate === null ? '—' : `${stats.rate}%`}</div>
          </div>

          <div className="sp-ring-info">
            <h3>Attendance rate</h3>
            <p>
              {stats.decided > 0
                ? `${stats.attended} of ${stats.decided} finalized classes attended`
                : 'No finalized attendance records yet'}
              {historyCursor ? ' (based on loaded records)' : ''}
            </p>
          </div>
        </div>

        <div className="sp-stat-grid">
          <div className="sp-stat-tile is-emerald">
            <span>Present</span>
            <strong>{stats.PRESENT}</strong>
          </div>
          <div className="sp-stat-tile is-amber">
            <span>Late</span>
            <strong>{stats.LATE}</strong>
          </div>
          <div className="sp-stat-tile is-red">
            <span>Absent</span>
            <strong>{stats.ABSENT}</strong>
          </div>
          <div className="sp-stat-tile is-slate">
            <span>Pending</span>
            <strong>{stats.PENDING}</strong>
          </div>
        </div>
      </section>

      <div className="sp-section-head">
        <div>
          <h3>Attendance timeline</h3>
          <p className="sp-section-sub">Filter by your effective attendance status</p>
        </div>
      </div>

      <div className="sp-chips" role="tablist" aria-label="Filter attendance history">
        {FILTERS.map(item => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={filter === item}
            className={`sp-chip${filter === item ? ' is-active' : ''}`}
            onClick={() => setFilter(item)}
          >
            {item === 'ALL' ? `All (${records.length})` : `${humanizeToken(item)} (${stats[item]})`}
          </button>
        ))}
      </div>

      {loading && history === null ? (
        <div className="sp-class-grid" aria-busy="true">
          <div className="sp-skeleton" />
          <div className="sp-skeleton" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="sp-empty">
          <div className="sp-empty-icon">
            <HistoryIcon width={24} height={24} />
          </div>
          <h4>No matching attendance records</h4>
          <p>
            {filter === 'ALL'
              ? 'Your check-ins and faculty marks will appear here once classes begin.'
              : `You have no records marked as ${humanizeToken(filter).toLowerCase()}.`}
          </p>
        </div>
      ) : (
        <div className="sp-class-grid">
          {filtered.map(record => (
            <article key={record._id} className="sp-card">
              <div className="sp-card-top">
                <span className={`sp-pill ${statusTone(record.status)}`}>
                  {humanizeToken(record.status)}
                </span>
                <span className="sp-pill is-slate">{sourceLabel(record.source)}</span>
              </div>

              <div className="sp-location-box">
                <div className="sp-location-text">
                  <span>
                    Self check-in: <strong>{formatIstDateTime(record.clockInAt)}</strong>
                    {record.selfStatus ? ` (${humanizeToken(record.selfStatus)})` : ''}
                  </span>
                </div>
              </div>

              {record.facultyStatus && (
                <div className="sp-location-box">
                  <div className="sp-location-text">
                    <span>
                      Faculty mark: <strong>{humanizeToken(record.facultyStatus)}</strong> ·{' '}
                      {formatIstDateTime(record.markedAt)}
                    </span>
                  </div>
                </div>
              )}

              {record.selfStatus && record.facultyStatus && record.selfStatus !== record.facultyStatus && (
                <p className="sp-remarks">
                  Self check-in and faculty mark differ; final effective status is {humanizeToken(record.status)}.
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      {historyCursor && (
        <button type="button" className="sp-load-more" onClick={onLoadMore}>
          Load more history
        </button>
      )}
    </>
  );
}
