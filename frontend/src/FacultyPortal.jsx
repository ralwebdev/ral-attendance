import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIcon,
  BellIcon,
  CalendarIcon,
  FileDownIcon,
  LogOutIcon,
  RefreshIcon
} from './student/Icons.jsx';
import { formatIstDateTime, humanizeToken } from './student/formatters.js';
import StudentReportsTab from './student/StudentReportsTab.jsx';
import FacultyClassesTab from './faculty/FacultyClassesTab.jsx';
import FacultyMonitorTab from './faculty/FacultyMonitorTab.jsx';
import FacultyAlertsTab from './faculty/FacultyAlertsTab.jsx';
import AttendanceInstructions from './AttendanceInstructions.jsx';
import Practice from './Practice.jsx';

const TABS = [
  { id: 'classes', label: 'Classes', Icon: CalendarIcon },
  { id: 'monitor', label: 'Monitor', Icon: ActivityIcon },
  { id: 'practice', label: 'Seat Booking', Icon: CalendarIcon },
  { id: 'alerts', label: 'Issues', Icon: BellIcon },
  { id: 'reports', label: 'Reports', Icon: FileDownIcon }
];

export default function FacultyPortal({ user, api, download, onLogout, loggingOut }) {
  const [tab, setTab] = useState('classes');
  const [alertsSubTab, setAlertsSubTab] = useState('issues');
  const [issueSessionId, setIssueSessionId] = useState('');

  const [sessions, setSessions] = useState(null);
  const [upcoming, setUpcoming] = useState(null);
  const [holidays, setHolidays] = useState([]);
  const [events, setEvents] = useState([]);
  const [upcomingError, setUpcomingError] = useState('');
  const [sessionsCursor, setSessionsCursor] = useState(null);
  const [liveRows, setLiveRows] = useState([]);
  const [issues, setIssues] = useState([]);
  const [issuesCursor, setIssuesCursor] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [notificationsCursor, setNotificationsCursor] = useState(null);

  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [records, setRecords] = useState([]);
  const [recordCursor, setRecordCursor] = useState(null);
  const [rosterLoading, setRosterLoading] = useState(false);

  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [now, setNow] = useState(() => new Date());

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyActionKey, setBusyActionKey] = useState('');
  const [busyIssue, setBusyIssue] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [sessRes, liveRes, issueRes, notifRes, timeRes, upcomingRes] = await Promise.all([
          api('sessions/today?limit=50'),
          api('sessions/live?limit=50').catch(() => ({ data: { rows: [] } })),
          api('issues?limit=50'),
          api('notifications/me?limit=50'),
          api('system/time').catch(() => null),
          api('sessions/upcoming').catch(() => null)
        ]);
        setUpcoming(upcomingRes ? upcomingRes.data : null);
        setHolidays(upcomingRes?.meta?.holidays || []);
        setEvents(upcomingRes?.meta?.events || []);
        setUpcomingError(upcomingRes ? '' : 'Unable to load upcoming classes. Refresh to try again.');
        setSessions(Array.isArray(sessRes?.data) ? sessRes.data : []);
        setSessionsCursor(sessRes?.meta?.nextCursor ?? null);
        setLiveRows(Array.isArray(liveRes?.data?.rows) ? liveRes.data.rows : []);
        setIssues(Array.isArray(issueRes?.data) ? issueRes.data : []);
        setIssuesCursor(issueRes?.meta?.nextCursor ?? null);
        setNotifications(Array.isArray(notifRes?.data) ? notifRes.data : []);
        setNotificationsCursor(notifRes?.meta?.nextCursor ?? null);
        if (timeRes?.data?.serverIsoTime) {
          const offset = new Date(timeRes.data.serverIsoTime).getTime() - Date.now();
          if (Number.isFinite(offset)) setClockOffsetMs(offset);
        }
        setError('');
      } catch (e) {
        setError(e.message || 'Unable to load your faculty portal.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api]
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const update = () => setNow(new Date(Date.now() + clockOffsetMs));
    update();
    const timer = setInterval(update, 15000);
    return () => clearInterval(timer);
  }, [clockOffsetMs]);

  const liveById = useMemo(
    () => new Map((Array.isArray(liveRows) ? liveRows : []).map(row => [row._id, row])),
    [liveRows]
  );

  const unreadCount = useMemo(
    () => notifications.filter(n => !n.readAt).length,
    [notifications]
  );

  const openIssueCount = useMemo(
    () => issues.filter(i => i.status === 'OPEN').length,
    [issues]
  );

  const alertBadgeCount = unreadCount + openIssueCount;

  const loadRoster = useCallback(
    async (sessionId, next) => {
      if (!sessionId) return;
      setRosterLoading(true);
      try {
        const res = await api(
          `sessions/${sessionId}/attendance?limit=50${next ? `&cursor=${encodeURIComponent(next)}` : ''}`
        );
        setRecords(prev => (next ? [...prev, ...res.data] : res.data));
        setRecordCursor(res.meta.nextCursor);
      } catch (e) {
        setError(e.message || 'Unable to load session roster.');
      } finally {
        setRosterLoading(false);
      }
    },
    [api]
  );

  function handleSelectSession(sessionId) {
    setSelectedSessionId(sessionId);
    setRecords([]);
    setRecordCursor(null);
    if (sessionId) loadRoster(sessionId);
  }

  async function handleAttendanceAction(path, body, label) {
    setBusyActionKey(path);
    setError('');
    setMessage('');
    const slot = `ral-attendance-request:${user.id}:${path}:${JSON.stringify(body)}`;
    let key;
    try {
      key = sessionStorage.getItem(slot) || crypto.randomUUID();
      sessionStorage.setItem(slot, key);
    } catch {
      setBusyActionKey('');
      setError('Unable to preserve a retry key in this browser. Attendance was not submitted.');
      return false;
    }

    try {
      const response = await api(path, 'POST', body, key);
      sessionStorage.removeItem(slot);
      const data = response.data;
      if (typeof data.marked === 'number') {
        const skipNote = data.skipped ? `, ${data.skipped} skipped` : '';
        setMessage(`${label} confirmed: ${data.marked} marked${skipNote}.`);
      } else {
        const ts = data.clockInAt || data.clockOutAt || data.markedAt;
        const healthNote =
          data.clockHealth && data.clockHealth !== 'SYNCHRONIZED'
            ? ' Server clock health could not be verified; review is required.'
            : '';
        setMessage(`${label} confirmed${ts ? `: ${formatIstDateTime(ts)}` : ''}.${healthNote}`);
      }
      await loadAll({ silent: true });
      if (selectedSessionId) await loadRoster(selectedSessionId);
      return true;
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 401) sessionStorage.removeItem(slot);
      setError(
        e.status
          ? e.message
          : 'The result is unconfirmed. Retry the same action to check safely.'
      );
      if (e.status === 409) {
        await loadAll({ silent: true });
        if (selectedSessionId) await loadRoster(selectedSessionId).catch(() => {});
      }
      return false;
    } finally {
      setBusyActionKey('');
    }
  }

  async function issueMutation(path, method, data, successText) {
    setError('');
    setMessage('');
    setBusyIssue(true);
    const slot = `ral-issue-request:${user.id}:${method}:${path}:${JSON.stringify(data)}`;
    let key;
    try {
      key = sessionStorage.getItem(slot) || crypto.randomUUID();
      sessionStorage.setItem(slot, key);
    } catch {
      setBusyIssue(false);
      setError('Unable to preserve a retry key. Nothing was submitted.');
      return false;
    }

    try {
      const result = await api(path, method, data, key);
      sessionStorage.removeItem(slot);
      const extra = result.data.alert
        ? ` Alert: ${humanizeToken(result.data.alert)}.`
        : result.data.internalAlert
          ? ` Internal alert: ${humanizeToken(result.data.internalAlert)}.`
          : '';
      setMessage(`${successText}${extra}`);
      await loadAll({ silent: true });
      return true;
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 401) sessionStorage.removeItem(slot);
      setError(
        e.status
          ? e.message
          : 'The result is unconfirmed. Retry the same action safely.'
      );
      return false;
    } finally {
      setBusyIssue(false);
    }
  }

  function handleSubmitIssue({ sessionId, type, note, studentId }) {
    const body = {
      type,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(type === 'STUDENT_ABSENT' && studentId ? { studentId } : {})
    };
    return issueMutation(`sessions/${sessionId}/issues`, 'POST', body, 'Issue submitted for review.');
  }

  function handleSubmitReview({ id, decision, resolution }) {
    return issueMutation(
      `issues/${id}/review`,
      'PATCH',
      { decision, resolution },
      'Review recorded.'
    );
  }

  async function handleMarkRead(notice) {
    setBusyIssue(true);
    setError('');
    try {
      await api(`notifications/${notice._id}/read`, 'PATCH', {});
      await loadAll({ silent: true });
    } catch (e) {
      setError(e.message || 'Could not update notification.');
    } finally {
      setBusyIssue(false);
    }
  }

  async function loadMoreSessions() {
    if (!sessionsCursor) return;
    try {
      const res = await api(`sessions/today?limit=50&cursor=${encodeURIComponent(sessionsCursor)}`);
      setSessions(prev => [...(prev || []), ...res.data]);
      setSessionsCursor(res.meta.nextCursor);
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadMoreIssues() {
    if (!issuesCursor) return;
    try {
      const res = await api(`issues?limit=50&cursor=${encodeURIComponent(issuesCursor)}`);
      setIssues(prev => [...prev, ...res.data]);
      setIssuesCursor(res.meta.nextCursor);
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadMoreNotifications() {
    if (!notificationsCursor) return;
    try {
      const res = await api(
        `notifications/me?limit=50&cursor=${encodeURIComponent(notificationsCursor)}`
      );
      setNotifications(prev => [...prev, ...res.data]);
      setNotificationsCursor(res.meta.nextCursor);
    } catch (e) {
      setError(e.message);
    }
  }

  function openIssueForSession(sessionId) {
    setIssueSessionId(sessionId);
    setAlertsSubTab('issues');
    setTab('alerts');
  }

  function openNotifications() {
    setAlertsSubTab('notifications');
    setTab('alerts');
  }

  return (
    <div className="sp-shell">
      <header className="sp-header">
        <div className="sp-header-inner">
          <div className="sp-brand">
            <div className="sp-logo" aria-hidden="true">
              RAL
            </div>
            <div className="sp-brand-text">
              <p className="sp-brand-title">RAL Faculty</p>
              <p className="sp-brand-sub">
                {user.name} · {user.role}
              </p>
            </div>
          </div>

          <div className="sp-header-actions">
            <button
              type="button"
              className="sp-icon-btn"
              onClick={openNotifications}
              aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
            >
              <BellIcon width={18} height={18} />
              {unreadCount > 0 && <span className="sp-badge-dot">{unreadCount}</span>}
            </button>

            <button
              type="button"
              className="sp-icon-btn"
              disabled={refreshing}
              onClick={() => {
                loadAll({ silent: true });
                if (selectedSessionId) loadRoster(selectedSessionId);
              }}
              aria-label="Refresh faculty data"
              title="Refresh"
            >
              <RefreshIcon width={18} height={18} />
            </button>

            <button
              type="button"
              className="sp-signout-btn"
              disabled={loggingOut}
              onClick={onLogout}
              aria-label="Sign out"
            >
              <LogOutIcon width={17} height={17} />
              <span className="sp-signout-label">{loggingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="sp-main">
        <nav className="sp-desktop-nav" aria-label="Faculty portal navigation">
          {TABS.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                className={`sp-nav-item${active ? ' is-active' : ''}`}
                onClick={() => setTab(id)}
              >
                <Icon width={18} height={18} />
                <span>{label}</span>
                {id === 'alerts' && alertBadgeCount > 0 && (
                  <span className="sp-nav-pill-count">{alertBadgeCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sp-toast-stack">
        {error && (
          <div className="sp-banner is-error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="sp-banner-close"
              onClick={() => setError('')}
              aria-label="Dismiss error"
            >
              Dismiss
            </button>
          </div>
        )}

        {message && (
          <div className="sp-banner is-success" role="status">
            <span>{message}</span>
            <button
              type="button"
              className="sp-banner-close"
              onClick={() => setMessage('')}
              aria-label="Dismiss status message"
            >
              Dismiss
            </button>
          </div>
        )}

        </div>
        {tab === 'classes' && (
          <>
          <AttendanceInstructions api={api} role="FACULTY" />
          <FacultyClassesTab
            user={user}
            sessions={sessions}
            upcoming={upcoming}
            holidays={holidays}
            events={events}
            upcomingError={upcomingError}
            sessionsCursor={sessionsCursor}
            liveById={liveById}
            loading={loading}
            now={now}
            busyActionKey={busyActionKey}
            selectedSessionId={selectedSessionId}
            records={records}
            recordCursor={recordCursor}
            rosterLoading={rosterLoading}
            onSelectSession={handleSelectSession}
            onLoadMoreSessions={loadMoreSessions}
            onLoadMoreRecords={() => loadRoster(selectedSessionId, recordCursor)}
            onAction={handleAttendanceAction}
            onReportIssueForSession={openIssueForSession}
          />
          </>
        )}

        {tab === 'monitor' && <FacultyMonitorTab api={api} />}
        {tab === 'practice' && <Practice api={api} role="FACULTY" />}

        {tab === 'alerts' && (
          <FacultyAlertsTab
            api={api}
            sessions={sessions || []}
            liveById={liveById}
            issues={issues}
            issuesCursor={issuesCursor}
            notifications={notifications}
            notificationsCursor={notificationsCursor}
            preselectedSessionId={issueSessionId}
            initialSubTab={alertsSubTab}
            busy={busyIssue}
            onSubmitIssue={handleSubmitIssue}
            onSubmitReview={handleSubmitReview}
            onMarkRead={handleMarkRead}
            onLoadMoreIssues={loadMoreIssues}
            onLoadMoreNotifications={loadMoreNotifications}
          />
        )}

        {tab === 'reports' && (
          <StudentReportsTab
            download={download}
            description="All dates use Asia/Kolkata (IST). Exports cover your authorized classes and student attendance records."
          />
        )}
      </main>

      <nav className="sp-bottom-nav" aria-label="Mobile faculty navigation" style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}>
        {TABS.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? 'page' : undefined}
              className={`sp-nav-item${active ? ' is-active' : ''}`}
              onClick={() => setTab(id)}
            >
              <span className="sp-nav-icon-wrap">
                <Icon width={20} height={20} />
                {id === 'alerts' && alertBadgeCount > 0 && (
                  <span className="sp-nav-pill-count">{alertBadgeCount}</span>
                )}
              </span>
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
