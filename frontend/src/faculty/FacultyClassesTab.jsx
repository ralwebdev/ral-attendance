import React, { useMemo, useState } from 'react';
import UpcomingCalendar from './UpcomingCalendar.jsx';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CalendarIcon,
  CheckCircleIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  MapPinIcon,
  PlayIcon,
  StopCircleIcon,
  UsersIcon,
  VideoIcon
} from '../student/Icons.jsx';
import {
  computeAttendanceStats,
  formatDuration,
  formatIstDateTime,
  formatIstFullDate,
  formatIstLiveClock,
  formatIstTime,
  humanizeToken,
  isHttpUrl,
  istGreeting,
  lifecycleLabel,
  statusTone
} from '../student/formatters.js';

const ROSTER_FILTERS = ['ALL', 'PENDING', 'PRESENT', 'LATE', 'ABSENT', 'CONFLICT'];

export default function FacultyClassesTab({
  user,
  sessions,
  upcoming,
  holidays,
  events,
  upcomingError,
  sessionsCursor,
  liveById,
  loading,
  now,
  busyActionKey,
  selectedSessionId,
  records,
  recordCursor,
  rosterLoading,
  onSelectSession,
  onLoadMoreSessions,
  onLoadMoreRecords,
  onAction,
  onReportIssueForSession
}) {
  const [copiedId, setCopiedId] = useState(null);
  const [checked, setChecked] = useState([]);
  const [bulkStatus, setBulkStatus] = useState('PRESENT');
  const [rosterFilter, setRosterFilter] = useState('ALL');
  const [rosterSearch, setRosterSearch] = useState('');

  const sortedSessions = useMemo(
    () =>
      sessions
        ? [...sessions].sort(
            (a, b) => new Date(a.scheduledStartAt).getTime() - new Date(b.scheduledStartAt).getTime()
          )
        : [],
    [sessions]
  );

  const activeSession = sortedSessions.find(s => s._id === selectedSessionId) || null;
  const activeLive = activeSession ? liveById.get(activeSession._id) : null;

  const liveCount = sortedSessions.filter(s => s.lifecycleStatus === 'IN_PROGRESS').length;
  const completedCount = sortedSessions.filter(s => s.lifecycleStatus === 'COMPLETED').length;
  const firstName = (user?.name || 'Faculty').trim().split(/\s+/)[0];

  const facultyRecord = records.find(r => r.role === 'FACULTY') || null;
  const studentRecords = useMemo(() => records.filter(r => r.role === 'STUDENT'), [records]);
  const rosterStats = useMemo(() => computeAttendanceStats(studentRecords), [studentRecords]);
  const pendingMarkableIds = useMemo(() => {
    if (activeSession?.lifecycleStatus !== 'IN_PROGRESS') return [];
    return studentRecords
      .filter(r => r.status === 'PENDING' && !r.clockInAt && !r.markedAt)
      .map(r => r.userId);
  }, [activeSession, studentRecords]);

  const conflictCount = useMemo(
    () =>
      studentRecords.filter(
        r => r.selfStatus && r.facultyStatus && r.selfStatus !== r.facultyStatus
      ).length,
    [studentRecords]
  );

  const filteredStudents = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return studentRecords.filter(r => {
      if (rosterFilter === 'CONFLICT') {
        if (!(r.selfStatus && r.facultyStatus && r.selfStatus !== r.facultyStatus)) return false;
      } else if (rosterFilter !== 'ALL' && r.status !== rosterFilter) {
        return false;
      }
      if (!q) return true;
      const name = (r.identity?.name || '').toLowerCase();
      const uid = (r.identity?.userId || '').toLowerCase();
      return name.includes(q) || uid.includes(q);
    });
  }, [studentRecords, rosterFilter, rosterSearch]);

  async function copyLocation(id, value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(current => (current === id ? null : current)), 1800);
    } catch {
      // Ignore clipboard unavailability.
    }
  }

  function openRoster(sessionId) {
    setChecked([]);
    setRosterFilter('ALL');
    setRosterSearch('');
    onSelectSession(sessionId);
  }

  function toggleChecked(studentId, isChecked) {
    setChecked(prev =>
      isChecked ? [...prev, studentId] : prev.filter(id => id !== studentId)
    );
  }

  function toggleSelectAllPending() {
    if (checked.length === pendingMarkableIds.length && pendingMarkableIds.length > 0) {
      setChecked([]);
    } else {
      setChecked(pendingMarkableIds);
    }
  }

  async function handleBulkMark() {
    if (!activeSession || checked.length === 0) return;
    const ok = await onAction(
      `sessions/${activeSession._id}/attendance/bulk`,
      { studentIds: checked, status: bulkStatus },
      'Bulk mark'
    );
    if (ok) setChecked([]);
  }

  if (activeSession) {
    const isLive = activeSession.lifecycleStatus === 'IN_PROGRESS';
    return (
      <>
        <div className="fp-roster-topbar">
          <button
            type="button"
            className="sp-btn-sm"
            onClick={() => openRoster('')}
          >
            <ArrowLeftIcon width={15} height={15} />
            All classes
          </button>

          <div className="sp-pill-group">
            <span className={`sp-pill ${statusTone(activeSession.lifecycleStatus)}`}>
              {isLive && <span className="sp-live-dot" />}
              {lifecycleLabel(activeSession.lifecycleStatus)}
            </span>
            {isLive && (
              <button
                type="button"
                className="sp-btn-sm is-danger"
                disabled={Boolean(busyActionKey)}
                onClick={() =>
                  onAction(`sessions/${activeSession._id}/teacher/clock-out`, {}, 'Clock-out')
                }
              >
                <StopCircleIcon width={14} height={14} />
                {busyActionKey === `sessions/${activeSession._id}/teacher/clock-out`
                  ? 'Clocking out…'
                  : 'Clock out'}
              </button>
            )}
          </div>
        </div>

        <section className="sp-card">
          <div className="sp-card-top">
            <div>
              <h3 style={{ margin: 0, fontSize: '1.08rem' }}>
                {activeLive?.batchCode ? `${activeLive.batchCode} · ` : ''}
                {activeLive?.courseName || `${humanizeToken(activeSession.mode)} Class`}
              </h3>
              <p className="sp-section-sub">
                {formatIstTime(activeSession.scheduledStartAt)} –{' '}
                {formatIstTime(activeSession.scheduledEndAt)} IST
              </p>
            </div>
            <span
              className={`sp-pill ${activeSession.mode === 'ONLINE' ? 'is-online' : 'is-offline'}`}
            >
              {humanizeToken(activeSession.mode)}
            </span>
          </div>

          {facultyRecord && (
            <div className={`sp-status-strip ${statusTone(facultyRecord.status)}`}>
              <span>
                Your clock-in: <strong>{formatIstDateTime(facultyRecord.clockInAt)}</strong>
                {facultyRecord.clockOutAt
                  ? ` · Out: ${formatIstTime(facultyRecord.clockOutAt)}`
                  : ''}
              </span>
              <span className={`sp-pill ${statusTone(facultyRecord.status)}`}>
                {humanizeToken(facultyRecord.status)}
              </span>
            </div>
          )}

          <div className="sp-stat-grid">
            <div className="sp-stat-tile is-emerald">
              <span>Present</span>
              <strong>{rosterStats.PRESENT}</strong>
            </div>
            <div className="sp-stat-tile is-amber">
              <span>Late</span>
              <strong>{rosterStats.LATE}</strong>
            </div>
            <div className="sp-stat-tile is-red">
              <span>Absent</span>
              <strong>{rosterStats.ABSENT}</strong>
            </div>
            <div className="sp-stat-tile is-slate">
              <span>Pending</span>
              <strong>{rosterStats.PENDING}</strong>
            </div>
          </div>
        </section>

        <div className="fp-roster-controls">
          <input
            type="search"
            placeholder="Search student name or ID…"
            value={rosterSearch}
            onChange={e => setRosterSearch(e.target.value)}
            aria-label="Search student roster"
          />
          <div className="sp-chips" role="tablist" aria-label="Filter roster">
            {ROSTER_FILTERS.map(item => {
              const count =
                item === 'ALL'
                  ? studentRecords.length
                  : item === 'CONFLICT'
                    ? conflictCount
                    : rosterStats[item];
              if (item === 'CONFLICT' && count === 0) return null;
              return (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={rosterFilter === item}
                  className={`sp-chip${rosterFilter === item ? ' is-active' : ''}`}
                  onClick={() => setRosterFilter(item)}
                >
                  {item === 'ALL'
                    ? `All (${count})`
                    : item === 'CONFLICT'
                      ? `Conflicts (${count})`
                      : `${humanizeToken(item)} (${count})`}
                </button>
              );
            })}
          </div>
        </div>

        {isLive && pendingMarkableIds.length > 0 && (
          <div className="fp-bulk-card">
            <div className="fp-bulk-top">
              <span>
                <strong>{checked.length}</strong> of {pendingMarkableIds.length} pending selected
              </span>
              <button
                type="button"
                className="sp-btn-sm"
                onClick={toggleSelectAllPending}
              >
                {checked.length === pendingMarkableIds.length
                  ? 'Clear selection'
                  : 'Select all pending'}
              </button>
            </div>

            {checked.length > 0 && (
              <div className="fp-bulk-actions">
                <div className="sp-pill-group" role="radiogroup" aria-label="Bulk mark status">
                  {['PRESENT', 'LATE', 'ABSENT'].map(status => (
                    <button
                      key={status}
                      type="button"
                      role="radio"
                      aria-checked={bulkStatus === status}
                      className={`sp-chip${bulkStatus === status ? ' is-active' : ''}`}
                      onClick={() => setBulkStatus(status)}
                    >
                      {humanizeToken(status)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="sp-btn-primary"
                  disabled={Boolean(busyActionKey)}
                  onClick={handleBulkMark}
                >
                  {busyActionKey === `sessions/${activeSession._id}/attendance/bulk`
                    ? 'Marking…'
                    : `Mark ${checked.length} ${humanizeToken(bulkStatus)}`}
                </button>
              </div>
            )}
          </div>
        )}

        {rosterLoading && records.length === 0 ? (
          <div className="sp-class-grid" aria-busy="true">
            <div className="sp-skeleton" />
            <div className="sp-skeleton" />
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="sp-empty">
            <div className="sp-empty-icon">
              <UsersIcon width={24} height={24} />
            </div>
            <h4>No matching students</h4>
            <p>
              {studentRecords.length === 0
                ? 'No student attendance records were found for this session.'
                : 'Try adjusting your search or filter.'}
            </p>
          </div>
        ) : (
          <div className="sp-class-grid">
            {filteredStudents.map(record => {
              const canMark = isLive && record.status === 'PENDING' && !record.clockInAt && !record.markedAt;
              const isSelected = checked.includes(record.userId);
              const hasConflict =
                record.selfStatus &&
                record.facultyStatus &&
                record.selfStatus !== record.facultyStatus;

              return (
                <article
                  key={record._id}
                  className={`sp-card${isSelected ? ' fp-selected-card' : ''}`}
                >
                  <div className="sp-card-top">
                    <div className="fp-student-id">
                      {canMark && (
                        <input
                          type="checkbox"
                          className="fp-checkbox"
                          checked={isSelected}
                          aria-label={`Select ${record.identity?.name || record.userId} for bulk mark`}
                          onChange={e => toggleChecked(record.userId, e.target.checked)}
                        />
                      )}
                      <div>
                        <strong style={{ display: 'block', fontSize: '0.95rem' }}>
                          {record.identity?.name || 'Student'}
                        </strong>
                        <small>{record.identity?.userId || String(record.userId)}</small>
                      </div>
                    </div>

                    <span className={`sp-pill ${statusTone(record.status)}`}>
                      {humanizeToken(record.status)}
                    </span>
                  </div>

                  <div className="sp-location-box">
                    <div className="sp-location-text">
                      <span>
                        Self check-in:{' '}
                        <strong>
                          {record.clockInAt ? formatIstTime(record.clockInAt) : 'Not recorded'}
                        </strong>
                        {record.selfStatus ? ` (${humanizeToken(record.selfStatus)})` : ''}
                      </span>
                    </div>
                  </div>

                  {record.facultyStatus && (
                    <div className="sp-location-box">
                      <div className="sp-location-text">
                        <span>
                          Faculty mark: <strong>{humanizeToken(record.facultyStatus)}</strong> ·{' '}
                          {formatIstTime(record.markedAt)}
                        </span>
                      </div>
                    </div>
                  )}

                  {hasConflict && (
                    <p className="sp-remarks">Conflicting evidence requires review.</p>
                  )}

                  {canMark && (
                    <div className="fp-mark-row">
                      {[
                        { status: 'PRESENT', cls: 'is-present' },
                        { status: 'LATE', cls: 'is-late' },
                        { status: 'ABSENT', cls: 'is-absent' }
                      ].map(({ status, cls }) => (
                        <button
                          key={status}
                          type="button"
                          className={`fp-mark-btn ${cls}`}
                          disabled={Boolean(busyActionKey)}
                          onClick={() =>
                            onAction(
                              `sessions/${activeSession._id}/attendance/mark`,
                              { studentId: record.userId, status },
                              'Faculty mark'
                            )
                          }
                        >
                          {humanizeToken(status)}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {recordCursor && (
          <button type="button" className="sp-load-more" onClick={onLoadMoreRecords}>
            Load more students
          </button>
        )}
      </>
    );
  }

  return (
    <>
      <section className="sp-hero" aria-label="Faculty today overview">
        <div className="sp-hero-top">
          <span className="sp-id-chip">Faculty ID · {user.userId}</span>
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
            <span>Live</span>
            <strong>{sessions === null ? '—' : liveCount}</strong>
          </div>
          <div className="sp-hero-stat">
            <span>Completed</span>
            <strong>{sessions === null ? '—' : completedCount}</strong>
          </div>
        </div>
      </section>

      <div className="sp-section-head">
        <div>
          <h3>Today&apos;s classes</h3>
          <p className="sp-section-sub">Clock in to start class, manage rosters, and clock out (IST)</p>
        </div>
      </div>

      {loading && sessions === null ? (
        <div className="sp-class-grid" aria-busy="true">
          <div className="sp-skeleton" />
          <div className="sp-skeleton" />
        </div>
      ) : sortedSessions.length === 0 ? (
        <div className="sp-empty">
          <div className="sp-empty-icon">
            <CalendarIcon width={24} height={24} />
          </div>
          <h4>No classes scheduled today</h4>
          <p>Your assigned sessions for today will appear here automatically.</p>
        </div>
      ) : (
        <div className="sp-class-grid">
          {sortedSessions.map(row => {
            const live = liveById.get(row._id);
            const isOnline = row.mode === 'ONLINE';
            const isScheduled = row.lifecycleStatus === 'SCHEDULED';
            const isLive = row.lifecycleStatus === 'IN_PROGRESS';
            const isUrl = isHttpUrl(row.locationOrLink);
            const duration = formatDuration(row.scheduledStartAt, row.scheduledEndAt);
            const showClassAlert =
              row.classStatus && !['SCHEDULED', 'ON_TIME'].includes(row.classStatus);

            return (
              <article
                key={row._id}
                className={`sp-class-card${isLive ? ' is-live' : ''}`}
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

                  {live && (
                    <span className="sp-pill is-slate">
                      {live.punches} punches · {live.absences} absent
                    </span>
                  )}
                </div>

                {(live?.batchCode || live?.courseName) && (
                  <div>
                    <strong style={{ display: 'block', fontSize: '1rem' }}>
                      {live.batchCode || 'Batch'}
                      {live.courseName ? ` · ${live.courseName}` : ''}
                    </strong>
                  </div>
                )}

                <div className="sp-time-block">
                  <span className="sp-time-range">
                    {formatIstTime(row.scheduledStartAt)} – {formatIstTime(row.scheduledEndAt)}
                  </span>
                  {duration && <span className="sp-duration">{duration}</span>}
                </div>

                {row.actualStartAt && (
                  <div className="sp-status-strip is-emerald">
                    <span>
                      <CheckCircleIcon
                        width={14}
                        height={14}
                        style={{ verticalAlign: '-2px', marginRight: '0.35rem' }}
                      />
                      Clocked in at <strong>{formatIstTime(row.actualStartAt)}</strong>
                      {row.actualEndAt ? ` · Out at ${formatIstTime(row.actualEndAt)}` : ''}
                    </span>
                  </div>
                )}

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
                        Start/Join
                        <ExternalLinkIcon width={13} height={13} />
                      </a>
                    )}
                  </div>
                </div>

                {row.remarks && <p className="sp-remarks">Note: {row.remarks}</p>}

                <div className="fp-actions-grid">
                  {isScheduled && (
                    <button
                      type="button"
                      className="sp-btn-primary"
                      disabled={Boolean(busyActionKey)}
                      onClick={() =>
                        onAction(`sessions/${row._id}/teacher/clock-in`, {}, 'Clock-in')
                      }
                    >
                      <PlayIcon width={16} height={16} />
                      {busyActionKey === `sessions/${row._id}/teacher/clock-in`
                        ? 'Clocking in…'
                        : 'Clock in'}
                    </button>
                  )}

                  {isLive && (
                    <button
                      type="button"
                      className="sp-btn-primary fp-btn-dark"
                      disabled={Boolean(busyActionKey)}
                      onClick={() =>
                        onAction(`sessions/${row._id}/teacher/clock-out`, {}, 'Clock-out')
                      }
                    >
                      <StopCircleIcon width={16} height={16} />
                      {busyActionKey === `sessions/${row._id}/teacher/clock-out`
                        ? 'Clocking out…'
                        : 'Clock out'}
                    </button>
                  )}

                  <button
                    type="button"
                    className={isLive ? 'sp-btn-primary' : 'sp-btn-secondary'}
                    onClick={() => openRoster(row._id)}
                  >
                    <UsersIcon width={16} height={16} />
                    {isLive ? 'Manage roster' : 'View roster'}
                  </button>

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
        <button type="button" className="sp-load-more" onClick={onLoadMoreSessions}>
          Load more classes
        </button>
      )}

      <div className="sp-section-head">
        <div>
          <h3>Upcoming classes</h3>
          <p className="sp-section-sub">Scheduled dates for the next 30 days (IST). Recurring classes may change.</p>
        </div>
      </div>
      {upcomingError ? (
        <div className="sp-banner is-error" role="alert">
          <span>{upcomingError}</span>
        </div>
      ) : !upcoming ? (
        <div className="sp-skeleton" aria-busy="true" aria-label="Loading upcoming classes" />
      ) : (
        <UpcomingCalendar upcoming={upcoming} holidays={holidays} events={events} now={now} />
      )}
    </>
  );
}
