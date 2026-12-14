import React, { useState } from 'react';
import { FileDownIcon } from './Icons.jsx';
import { istDateString, istMonthStartString } from './formatters.js';

const MODE_OPTIONS = [
  { value: '', label: 'All modes' },
  { value: 'ONLINE', label: 'Online' },
  { value: 'OFFLINE', label: 'Offline' }
];

export default function StudentReportsTab({
  download,
  includeAuditCsv = false,
  description = 'All dates use Asia/Kolkata (IST). Exports include only your attendance records.'
}) {
  const [from, setFrom] = useState(() => istDateString(-6));
  const [to, setTo] = useState(() => istDateString(0));
  const [mode, setMode] = useState('');
  const [busyKind, setBusyKind] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const presets = [
    { label: 'Today', from: istDateString(0), to: istDateString(0) },
    { label: 'Last 7 days', from: istDateString(-6), to: istDateString(0) },
    { label: 'This month', from: istMonthStartString(), to: istDateString(0) },
    { label: 'Last 30 days', from: istDateString(-29), to: istDateString(0) }
  ];

  async function getReport(kind) {
    if (!from || !to || from > to) {
      setError('Choose a valid start and end date.');
      return;
    }
    setBusyKind(kind);
    setError('');
    setNotice('');
    try {
      const params = new URLSearchParams({ from, to });
      if (mode && kind !== 'audit-csv') params.set('mode', mode);
      const filename = kind.endsWith('pdf')
        ? 'attendance.pdf'
        : kind === 'audit-csv'
          ? 'audit.csv'
          : 'attendance.csv';
      await download(`reports/${kind}?${params}`, filename);
      setNotice(`${filename} downloaded (${from} to ${to}).`);
    } catch (e) {
      setError(e.message || 'Unable to download report.');
    } finally {
      setBusyKind('');
    }
  }

  return (
    <>
      <section className="sp-card" aria-labelledby="student-reports-title">
        <div>
          <h3 id="student-reports-title" style={{ margin: 0, fontSize: '1.05rem' }}>
            Export attendance reports
          </h3>
          <p className="sp-section-sub">{description}</p>
        </div>

        <div>
          <span
            style={{
              display: 'block',
              fontSize: '0.825rem',
              fontWeight: 600,
              color: '#334155',
              marginBottom: '0.45rem'
            }}
          >
            Quick date range
          </span>
          <div className="sp-presets">
            {presets.map(preset => {
              const active = from === preset.from && to === preset.to;
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={`sp-chip${active ? ' is-active' : ''}`}
                  onClick={() => {
                    setFrom(preset.from);
                    setTo(preset.to);
                    setError('');
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="sp-date-grid">
          <label>
            From date
            <input
              type="date"
              value={from}
              onChange={e => {
                setFrom(e.target.value);
                setError('');
              }}
            />
          </label>
          <label>
            To date
            <input
              type="date"
              value={to}
              onChange={e => {
                setTo(e.target.value);
                setError('');
              }}
            />
          </label>
        </div>

        <div>
          <span
            style={{
              display: 'block',
              fontSize: '0.825rem',
              fontWeight: 600,
              color: '#334155',
              marginBottom: '0.45rem'
            }}
          >
            Class mode
          </span>
          <div className="sp-chips" role="radiogroup" aria-label="Filter export by class mode">
            {MODE_OPTIONS.map(option => (
              <button
                key={option.label}
                type="button"
                role="radio"
                aria-checked={mode === option.value}
                className={`sp-chip${mode === option.value ? ' is-active' : ''}`}
                onClick={() => setMode(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="sp-banner is-error" role="alert">
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="sp-banner is-success" role="status">
            <span>{notice}</span>
          </div>
        )}

        <div className="sp-export-grid">
          <button
            type="button"
            className="sp-export-btn is-primary"
            disabled={Boolean(busyKind)}
            onClick={() => getReport('attendance-pdf')}
          >
            <span className="sp-export-meta">
              <span className="sp-export-icon">
                <FileDownIcon width={20} height={20} />
              </span>
              <span>
                <strong>{busyKind === 'attendance-pdf' ? 'Preparing PDF…' : 'Attendance PDF'}</strong>
                <span>Formatted summary for sharing or printing</span>
              </span>
            </span>
          </button>

          <button
            type="button"
            className="sp-export-btn"
            disabled={Boolean(busyKind)}
            onClick={() => getReport('attendance-csv')}
          >
            <span className="sp-export-meta">
              <span className="sp-export-icon">
                <FileDownIcon width={20} height={20} />
              </span>
              <span>
                <strong>{busyKind === 'attendance-csv' ? 'Preparing CSV…' : 'Attendance CSV'}</strong>
                <span>Spreadsheet format with audit hashes</span>
              </span>
            </span>
          </button>

          {includeAuditCsv && (
            <button
              type="button"
              className="sp-export-btn"
              disabled={Boolean(busyKind)}
              onClick={() => getReport('audit-csv')}
            >
              <span className="sp-export-meta">
                <span className="sp-export-icon">
                  <FileDownIcon width={20} height={20} />
                </span>
                <span>
                  <strong>{busyKind === 'audit-csv' ? 'Preparing Audit CSV…' : 'Audit CSV'}</strong>
                  <span>Hash-chained audit log export (mode filter ignored)</span>
                </span>
              </span>
            </button>
          )}
        </div>
      </section>
    </>
  );
}
