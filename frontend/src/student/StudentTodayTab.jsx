import React, { useState } from 'react';
import {
  CalendarIcon,
  CheckCircleIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  MapPinIcon,
  AlertTriangleIcon,
  VideoIcon
} from './Icons.jsx';
import {
  formatDuration,
  formatIstFullDate,
  formatIstLiveClock,
  formatIstTime,
  humanizeToken,
  isHttpUrl,
  istGreeting,
  lifecycleLabel,
  sourceLabel,
  statusTone
} from './formatters.js';

export default function StudentTodayTab({
  user,
  sessions,
  sessionsCursor,
  loading,
  attendanceBySession,
  now,
  onCheckIn,
  busySessionId,
  onLoadMore,
  onReportIssueForSession
}) {
  const [copiedId, setCopiedId] = useState(null);

  const sortedSessions = sessions
    ? [...sessions].sort(
        (a, b) => new Date(a.scheduledStartAt).getTime() - new Date(b.scheduledStartAt).getTime()
      )
    : [];

  const checkedInCount = sortedSessions.filter(s => {
    const rec = attendanceBySession.get(s._id);
    return Boolean(rec?.clockInAt || (rec && rec.status !== 'PENDING'));
  }).length;
  const pendingCount = Math.max(0, sortedSessions.length - checkedInCount);
  const firstName = (user?.name || 'Student').trim().split(/\s+/)[0];

  async function copyLocation(id, value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(current => (current === id ? null : current)), 1800);
    } catch {
      // Clipboard API may be unavailable in insecure contexts; ignore silently.
    }
  }

  return (
    <>
      <section className="sp-hero" aria-label="Today overview">
        <div className="sp-hero-top">
          <span className="sp-id-chip">Student ID · {user.userId}</span>
          <span className="sp-clock-chip">
            <ClockIcon width={14} height={14} />
            {formatIstLiveClock(now)}
          </span>
        </div>

        <div>
          <h2>
            {istGreeting(now)}, {firstName}
          </h2>
          <p className="sp-hero-date">{formatIstFullDate(now)}</p>
        </div>

        <div className="sp-hero-stats">
          <div className="sp-hero-stat">
            <span>Classes</span>
            <strong>{sessions === null ? '—' : sortedSessions.length}</strong>
          </div>
          <div className="sp-hero-stat">
            <span>Recorded</span>
            <strong>{sessions === null ? '—' : checkedInCount}</strong>
          </div>
          <div className="sp-hero-stat">
            <span>Remaining</span>
            <strong>{sessions === null ? '—' : pendingCount}</strong>
          </div>
        </div>
      </section>

      <div className="sp-section-head">
        <div>
          <h3>Today&apos;s schedule</h3>
          <p className="sp-section-sub">Check in once your class window opens (all times IST)</p>
        </div>
      </div>

      {loading && sessions === null ? (
        <div className="sp-class-grid" aria-busy="true" aria-label="Loading classes">
          <div className="sp-skeleton" />
          <div className="sp-skeleton" />
        </div>
      ) : sortedSessions.length === 0 ? (
        <div className="sp-empty">
          <div className="sp-empty-icon">
            <CalendarIcon width={24} height={24} />
          </div>
          <h4>No classes scheduled today</h4>
          <p>Enjoy your day! Your upcoming sessions and check-in buttons will appear here automatically.</p>
        </div>
      ) : (
        <div className="sp-class-grid">
          {sortedSessions.map(row => {
            const record = attendanceBySession.get(row._id);
            const isOnline = row.mode === 'ONLINE';
            const isLive = row.lifecycleStatus === 'IN_PROGRESS';
            const canCheckIn =
              ['SCHEDULED', 'IN_PROGRESS'].includes(row.lifecycleStatus) &&
              !record?.clockInAt &&
              (!record || record.status === 'PENDING');
            const isUrl = isHttpUrl(row.locationOrLink);
            const duration = formatDuration(row.scheduledStartAt, row.scheduledEndAt);
            const showClassAlert =
              row.classStatus && !['SCHEDULED', 'ON_TIME'].includes(row.classStatus);

            return (
              <article
                key={row._id}
                className={`sp-class-card${isLive ? ' is-live' : ''}`}
                aria-label={`${humanizeToken(row.mode)} class at ${formatIstTime(row.scheduledStartAt)}`}
              >
                <div className="sp-card-top">
                  <div className="sp-pill-group">
                    <span className={`sp-pill ${isOnline ? 'is-online' : 'is-offline'}`}>
                      {isOnline ? <VideoIcon width={13} height={13} /> : <MapPinIcon width={13} height={13} />}
                      {isOnline ? 'Online' : 'Offline'}
                    </span>

                    <span className={`sp-pill ${statusTone(row.lifecycleStatus)}`}>
                      {isLive && <span className="sp-live-dot" />}
                      {lifecycleLabel(row.lifecycleStatus)}
                    </span>

                    {showClassAlert && (
                      <span className={`sp-pill ${statusTone(row.classStatus)}`}>
                        {humanizeToken(row.classStatus)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="sp-time-block">
                  <span className="sp-time-range">
                    {formatIstTime(row.scheduledStartAt)} – {formatIstTime(row.scheduledEndAt)}
                  </span>
                  {duration && <span className="sp-duration">{duration}</span>}
                </div>

                <div className="sp-location-box">
                  <div className="sp-location-text">
                    {isOnline ? <VideoIcon width={15} height={15} /> : <MapPinIcon width={15} height={15} />}
                    {isUrl ? (
                      <a href={row.locationOrLink.trim()} target="_blank" rel="noopener noreferrer">
                        {row.locationOrLink}
                      </a>
                    ) : (
                      <span>{row.locationOrLink}</span>
                    )}
                  </div>

                  <div className="sp-location-actions">
                    <button
                      type="button"
                      className="sp-btn-sm"
                      onClick={() => copyLocation(row._id, row.locationOrLink)}
                      aria-label={isOnline ? 'Copy class link' : 'Copy location'}
                    >
                      <CopyIcon width={13} height={13} />
                      {copiedId === row._id ? 'Copied' : 'Copy'}
                    </button>
                    {isUrl && (
                      <a
                        className="sp-btn-sm is-join"
                        href={row.locationOrLink.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Join
                        <ExternalLinkIcon width={13} height={13} />
                      </a>
                    )}
                  </div>
                </div>

                {row.remarks && <p className="sp-remarks">Note: {row.remarks}</p>}

                {record?.clockInAt ? (
                  <div className={`sp-status-strip ${statusTone(record.status)}`}>
                    <div className="sp-pill-group">
                      <CheckCircleIcon width={16} height={16} />
                      <strong>Checked in at {formatIstTime(record.clockInAt)}</strong>
                    </div>
                    <span className={`sp-pill ${statusTone(record.status)}`}>
                      {humanizeToken(record.status)}
                    </span>
                  </div>
                ) : record && record.status !== 'PENDING' ? (
                  <div className={`sp-status-strip ${statusTone(record.status)}`}>
                    <span>
                      <strong>{humanizeToken(record.status)}</strong> · {sourceLabel(record.source)}
                    </span>
                    {record.markedAt && <span>{formatIstTime(record.markedAt)}</span>}
                  </div>
                ) : !canCheckIn ? (
                  <div className="sp-status-strip is-slate">
                    <span>
                      Status: <strong>{humanizeToken(record?.status || 'PENDING')}</strong>
                    </span>
                    <span>Check-in unavailable</span>
                  </div>
                ) : null}

                <div className="sp-card-actions">
                  {canCheckIn ? (
                    <button
                      type="button"
                      className="sp-btn-primary"
                      disabled={Boolean(busySessionId)}
                      onClick={() => onCheckIn(row._id)}
                    >
                      <CheckCircleIcon width={18} height={18} />
                      {busySessionId === row._id ? 'Checking in…' : 'Check in now'}
                    </button>
                  ) : (
                    <div />
                  )}

                  <button
                    type="button"
                    className="sp-btn-secondary"
                    onClick={() => onReportIssueForSession(row._id)}
                  >
                    <AlertTriangleIcon width={15} height={15} />
                    Report issue
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {sessionsCursor && (
        <button type="button" className="sp-load-more" onClick={onLoadMore}>
          Load more classes
        </button>
      )}
    </>
  );
}
