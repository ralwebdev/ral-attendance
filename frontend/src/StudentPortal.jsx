import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellIcon,
  CalendarIcon,
  FileDownIcon,
  HistoryIcon,
  LogOutIcon,
  RefreshIcon
} from './student/Icons.jsx';
import { formatIstDateTime, humanizeToken } from './student/formatters.js';
import StudentTodayTab from './student/StudentTodayTab.jsx';
import StudentHistoryTab from './student/StudentHistoryTab.jsx';
import StudentAlertsTab from './student/StudentAlertsTab.jsx';
import StudentReportsTab from './student/StudentReportsTab.jsx';
import AttendanceInstructions from './AttendanceInstructions.jsx';
import UpcomingCalendar from './faculty/UpcomingCalendar.jsx';
import Practice from './Practice.jsx';

const TABS = [
  { id: 'today', label: 'Today', Icon: CalendarIcon },
  { id: 'calendar', label: 'Calendar', Icon: CalendarIcon },
  { id: 'practice', label: 'Seat Booking', Icon: CalendarIcon },
  { id: 'history', label: 'History', Icon: HistoryIcon },
  { id: 'alerts', label: 'Alerts', Icon: BellIcon },
  { id: 'reports', label: 'Reports', Icon: FileDownIcon }
];

export default function StudentPortal({ user, api, download, onLogout, loggingOut }) {
  const [tab, setTab] = useState('today');
  const [alertsSubTab, setAlertsSubTab] = useState('notifications');
  const [issueSessionId, setIssueSessionId] = useState('');

  const [sessions, setSessions] = useState(null);
  const [upcoming, setUpcoming] = useState(null);
  const [upcomingError, setUpcomingError] = useState('');
  const [sessionsCursor, setSessionsCursor] = useState(null);
  const [history, setHistory] = useState(null);
  const [historyCursor, setHistoryCursor] = useState(null);
  const [issues, setIssues] = useState([]);
  const [issuesCursor, setIssuesCursor] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [notificationsCursor, setNotificationsCursor] = useState(null);

  const [recentCheckIns, setRecentCheckIns] = useState({});
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [now, setNow] = useState(() => new Date());

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busySessionId, setBusySessionId] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [sessRes, histRes, issueRes, notifRes, timeRes, upcomingRes] = await Promise.all([
          api('sessions/today?limit=50'),
          api('attendance/me?limit=100'),
          api('issues?limit=50'),
          api('notifications/me?limit=50'),
          api('system/time').catch(() => null),
          api('sessions/upcoming').catch(() => null)
        ]);
        setSessions(sessRes.data);
        setUpcoming(upcomingRes);
        setUpcomingError(upcomingRes ? '' : 'Unable to load the calendar. Refresh to try again.');
        setSessionsCursor(sessRes.meta.nextCursor);
        setHistory(histRes.data);
        setHistoryCursor(histRes.meta.nextCursor);
        setIssues(issueRes.data);
        setIssuesCursor(issueRes.meta.nextCursor);
        setNotifications(notifRes.data);
        setNotificationsCursor(notifRes.meta.nextCursor);
        if (timeRes?.data?.serverIsoTime) {
          const offset = new Date(timeRes.data.serverIsoTime).getTime() - Date.now();
          if (Number.isFinite(offset)) setClockOffsetMs(offset);
        }
        setError('');
      } catch (e) {
        setError(e.message || 'Unable to load your student portal data.');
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

  const attendanceBySession = useMemo(() => {
    const map = new Map();
    if (history) {
      for (const rec of history) {
        map.set(rec.sessionId, rec);
      }
    }
    for (const [sessionId, rec] of Object.entries(recentCheckIns)) {
      const existing = map.get(sessionId);
      map.set(sessionId, existing ? { ...existing, ...rec } : rec);
    }
    return map;
  }, [history, recentCheckIns]);

  const unreadCount = useMemo(
    () => notifications.filter(n => !n.readAt).length,
    [notifications]
  );

  async function handleCheckIn(sessionId) {
    setBusySessionId(sessionId);
    setError('');
    setMessage('');
    const path = `sessions/${sessionId}/student/clock-in`;
    const body = {};
    const slot = `ral-attendance-request:${user.id}:${path}:${JSON.stringify(body)}`;
    let key;
    try {
      key = sessionStorage.getItem(slot) || crypto.randomUUID();
      sessionStorage.setItem(slot, key);
    } catch {
      setBusySessionId('');
      setError('Unable to preserve a retry key in this browser. Attendance was not submitted.');
      return;
    }

    try {
      const response = await api(path, 'POST', body, key);
      sessionStorage.removeItem(slot);
      const data = response.data;
      setRecentCheckIns(prev => ({
        ...prev,
        [sessionId]: {
          _id: data.recordId,
          sessionId,
          status: data.status,
          selfStatus: data.selfStatus,
          clockInAt: data.clockInAt,
          source: data.source
        }
      }));
      const healthNote =
        data.clockHealth && data.clockHealth !== 'SYNCHRONIZED'
          ? ' Server clock health could not be verified; review is required.'
          : '';
      setMessage(`Check-in confirmed: ${formatIstDateTime(data.clockInAt)}.${healthNote}`);
      await loadAll({ silent: true });
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 401) sessionStorage.removeItem(slot);
      setError(
        e.status
          ? e.message
          : 'The result is unconfirmed. Retry the same action to check safely.'
      );
      if (e.status === 409) await loadAll({ silent: true });
    } finally {
      setBusySessionId('');
    }
  }

  async function handleSubmitIssue({ sessionId, type, note }) {
    setBusyAction(true);
    setError('');
    setMessage('');
    const path = `sessions/${sessionId}/issues`;
    const body = { type, ...(note.trim() ? { note: note.trim() } : {}) };
    const slot = `ral-issue-request:${user.id}:POST:${path}:${JSON.stringify(body)}`;
    let key;
    try {
      key = sessionStorage.getItem(slot) || crypto.randomUUID();
      sessionStorage.setItem(slot, key);
    } catch {
      setBusyAction(false);
      setError('Unable to preserve a retry key. Nothing was submitted.');
      return false;
    }

    try {
      const result = await api(path, 'POST', body, key);
      sessionStorage.removeItem(slot);
      const alertInfo = result.data.internalAlert
        ? ` Internal alert: ${humanizeToken(result.data.internalAlert)}.`
        : '';
      setMessage(`Issue submitted for review.${alertInfo}`);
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
      setBusyAction(false);
    }
  }

  async function handleMarkRead(notice) {
    setBusyAction(true);
    setError('');
    try {
      await api(`notifications/${notice._id}/read`, 'PATCH', {});
      await loadAll({ silent: true });
    } catch (e) {
      setError(e.message || 'Could not update notification.');
    } finally {
      setBusyAction(false);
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

  async function loadMoreHistory() {
    if (!historyCursor) return;
    try {
      const res = await api(`attendance/me?limit=100&cursor=${encodeURIComponent(historyCursor)}`);
      setHistory(prev => [...(prev || []), ...res.data]);
      setHistoryCursor(res.meta.nextCursor);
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
              <p className="sp-brand-title">RAL Attendance</p>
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
              onClick={() => loadAll({ silent: true })}
              aria-label="Refresh student data"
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
        <nav className="sp-desktop-nav" aria-label="Student portal navigation">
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
                {id === 'alerts' && unreadCount > 0 && (
                  <span className="sp-nav-pill-count">{unreadCount}</span>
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
        {tab === 'today' && (
          <>
          <AttendanceInstructions api={api} role="STUDENT" />
          <StudentTodayTab
            user={user}
            sessions={sessions}
            sessionsCursor={sessionsCursor}
            loading={loading}
            attendanceBySession={attendanceBySession}
            now={now}
            onCheckIn={handleCheckIn}
            busySessionId={busySessionId}
            onLoadMore={loadMoreSessions}
            onReportIssueForSession={openIssueForSession}
          />
          </>
        )}

        {tab === 'history' && (
          <StudentHistoryTab
            history={history}
            historyCursor={historyCursor}
            loading={loading}
            onLoadMore={loadMoreHistory}
          />
        )}

        {tab === 'calendar' && (
          <section aria-labelledby="student-calendar-title">
            <div className="sp-section-head"><div><h3 id="student-calendar-title">Upcoming classes and events</h3><p className="sp-section-sub">Next 30 days · all times IST</p></div></div>
            {upcomingError ? <p className="sp-banner is-error" role="alert">{upcomingError}</p> : !upcoming ? <div className="sp-skeleton" aria-busy="true" aria-label="Loading calendar" /> : <UpcomingCalendar upcoming={upcoming.data} holidays={upcoming.meta?.holidays || []} events={upcoming.meta?.events || []} now={now} showStudents={false} />}
          </section>
        )}
        {tab === 'practice' && <Practice api={api} role="STUDENT" />}

        {tab === 'alerts' && (
          <StudentAlertsTab
            sessions={sessions || []}
            issues={issues}
            issuesCursor={issuesCursor}
            notifications={notifications}
            notificationsCursor={notificationsCursor}
            preselectedSessionId={issueSessionId}
            initialSubTab={alertsSubTab}
            busy={busyAction}
            onSubmitIssue={handleSubmitIssue}
            onMarkRead={handleMarkRead}
            onLoadMoreIssues={loadMoreIssues}
            onLoadMoreNotifications={loadMoreNotifications}
          />
        )}

        {tab === 'reports' && <StudentReportsTab download={download} />}
      </main>

      <nav className="sp-bottom-nav" aria-label="Mobile student navigation" style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}>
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
                {id === 'alerts' && unreadCount > 0 && (
                  <span className="sp-nav-pill-count">{unreadCount}</span>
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
