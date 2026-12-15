import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIcon,
  BellIcon,
  CalendarIcon,
  ClockIcon,
  FileDownIcon,
  FolderIcon,
  LogOutIcon,
  RefreshIcon,
  ShieldCheckIcon,
  UsersIcon
} from './student/Icons.jsx';
import {
  formatIstDateTime,
  formatIstFullDate,
  formatIstLiveClock,
  humanizeToken
} from './student/formatters.js';
import StudentReportsTab from './student/StudentReportsTab.jsx';
import AdminMonitorTab from './admin/AdminMonitorTab.jsx';
import AdminTodayTab from './admin/AdminTodayTab.jsx';
import AdminDirectoryTab from './admin/AdminDirectoryTab.jsx';
import AdminSchedulingTab from './admin/AdminSchedulingTab.jsx';
import AdminIssuesTab from './admin/AdminIssuesTab.jsx';
import AdminAuditTab from './admin/AdminAuditTab.jsx';
import Practice from './Practice.jsx';

const NAV_ITEMS = [
  { id: 'monitor', label: 'Live Monitor', Icon: ActivityIcon },
  { id: 'today', label: 'Today & Rosters', Icon: UsersIcon },
  { id: 'directory', label: 'Directory', Icon: FolderIcon },
  { id: 'scheduling', label: 'Scheduling', Icon: CalendarIcon },
  { id: 'practice', label: 'Seat Booking', Icon: CalendarIcon },
  { id: 'issues', label: 'Issues & Queue', Icon: BellIcon },
  { id: 'reports', label: 'Reports', Icon: FileDownIcon },
  { id: 'audit', label: 'Audit Trail', Icon: ShieldCheckIcon }
];

export default function AdminPortal({ user, api, download, onLogout, loggingOut }) {
  const [tab, setTab] = useState('monitor');
  const [issuesSubTab, setIssuesSubTab] = useState('issues');

  const [sessions, setSessions] = useState(null);
  const [sessionsCursor, setSessionsCursor] = useState(null);
  const [liveRows, setLiveRows] = useState([]);
  const [issues, setIssues] = useState([]);
  const [issuesCursor, setIssuesCursor] = useState(null);
  const [alerts, setAlerts] = useState([]);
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
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [sessRes, liveRes, issueRes, alertRes, notifRes, timeRes] = await Promise.all([
          api('sessions/today?limit=50'),
          api('sessions/live?limit=50').catch(() => ({ data: { rows: [] } })),
          api('issues?limit=50'),
          api('alerts/logs?limit=50'),
          api('notifications/me?limit=50'),
          api('system/time').catch(() => null)
        ]);
        setSessions(Array.isArray(sessRes?.data) ? sessRes.data : []);
        setSessionsCursor(sessRes?.meta?.nextCursor ?? null);
        setLiveRows(Array.isArray(liveRes?.data?.rows) ? liveRes.data.rows : []);
        setIssues(Array.isArray(issueRes?.data) ? issueRes.data : []);
        setIssuesCursor(issueRes?.meta?.nextCursor ?? null);
        setAlerts(Array.isArray(alertRes?.data) ? alertRes.data : []);
        setNotifications(Array.isArray(notifRes?.data) ? notifRes.data : []);
        setNotificationsCursor(notifRes?.meta?.nextCursor ?? null);
        if (timeRes?.data?.serverIsoTime) {
          const offset = new Date(timeRes.data.serverIsoTime).getTime() - Date.now();
          if (Number.isFinite(offset)) setClockOffsetMs(offset);
        }
        setError('');
      } catch (e) {
        setError(e.message || 'Unable to load admin workspace.');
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
  const reviewAlertCount = useMemo(
    () => alerts.filter(a => a.state === 'REVIEW_REQUIRED').length,
    [alerts]
  );
  const attentionBadge = unreadCount + openIssueCount + reviewAlertCount;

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

  function inspectSessionFromMonitor(sessionId) {
    setTab('today');
    handleSelectSession(sessionId);
  }

  async function handleCorrectAttendance(recordId, body) {
    const path = `attendance/${recordId}/correction`;
    setBusyAction(true);
    setError('');
    setMessage('');
    const slot = `ral-attendance-request:${user.id}:${path}:${JSON.stringify(body)}`;
    let key;
    try {
      key = sessionStorage.getItem(slot) || crypto.randomUUID();
      sessionStorage.setItem(slot, key);
    } catch {
      setBusyAction(false);
      setError('Unable to preserve a retry key in this browser. Correction was not submitted.');
      return false;
    }

    try {
      const response = await api(path, 'POST', body, key);
      sessionStorage.removeItem(slot);
      const ts = response.data?.correctedAt;
      setMessage(`Correction confirmed${ts ? `: ${formatIstDateTime(ts)}` : ''}.`);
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
      setBusyAction(false);
    }
  }

  async function issueMutation(path, method, data, successText) {
    setError('');
    setMessage('');
    setBusyAction(true);
    const slot = `ral-issue-request:${user.id}:${method}:${path}:${JSON.stringify(data)}`;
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
      const result = await api(path, method, data, key);
      sessionStorage.removeItem(slot);
      const extra = result.data?.alert
        ? ` Alert: ${humanizeToken(result.data.alert)}.`
        : result.data?.internalAlert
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
      setBusyAction(false);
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

  function handleAlertAction(path, successText) {
    return issueMutation(path, 'POST', {}, successText);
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

  return (
    <div className="ap-shell">
      {/* Desktop Sidebar */}
      <aside className="ap-sidebar" aria-label="Admin workspace navigation">
        <div className="ap-sidebar-brand">
          <div className="sp-logo" aria-hidden="true">
            RAL
          </div>
          <div>
            <p className="sp-brand-title" style={{ color: '#fff' }}>
              RAL Admin Console
            </p>
            <p className="sp-brand-sub" style={{ color: '#94a3b8' }}>
              Red Apple Learning
            </p>
          </div>
        </div>

        <nav className="ap-sidebar-nav">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                className={`ap-sidebar-item${active ? ' is-active' : ''}`}
                onClick={() => setTab(id)}
              >
                <Icon width={18} height={18} />
                <span>{label}</span>
                {id === 'issues' && attentionBadge > 0 && (
                  <span className="ap-sidebar-badge">{attentionBadge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="ap-sidebar-footer">
          <div className="ap-user-box">
            <strong>{user.name}</strong>
            <small>
              {user.userId} · {user.role}
            </small>
          </div>
          <button
            type="button"
            className="ap-sidebar-signout"
            disabled={loggingOut}
            onClick={onLogout}
          >
            <LogOutIcon width={16} height={16} />
            <span>{loggingOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="ap-body">
        <header className="ap-topbar">
          <div className="ap-topbar-left">
            <div className="ap-mobile-brand">
              <div className="sp-logo" aria-hidden="true">
                RAL
              </div>
              <div>
                <p className="sp-brand-title">RAL Admin</p>
                <p className="sp-brand-sub">{user.name}</p>
              </div>
            </div>
            <div className="ap-desktop-crumbs">
              <strong>{NAV_ITEMS.find(i => i.id === tab)?.label}</strong>
              <span>{formatIstFullDate(now)}</span>
            </div>
          </div>

          <div className="sp-header-actions">
            <span className="ap-clock-pill">
              <ClockIcon width={14} height={14} />
              {formatIstLiveClock(now)}
            </span>

            <button
              type="button"
              className="sp-icon-btn"
              onClick={() => {
                setIssuesSubTab('notifications');
                setTab('issues');
              }}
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
              aria-label="Refresh admin data"
              title="Refresh"
            >
              <RefreshIcon width={18} height={18} />
            </button>

            <button
              type="button"
              className="sp-signout-btn ap-mobile-signout"
              disabled={loggingOut}
              onClick={onLogout}
              aria-label="Sign out"
            >
              <LogOutIcon width={17} height={17} />
            </button>
          </div>
        </header>

        {/* Tablet/Mobile Horizontal Nav */}
        <nav className="ap-mobile-nav" aria-label="Admin sections">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                className={`sp-chip${active ? ' is-active' : ''}`}
                onClick={() => setTab(id)}
              >
                <Icon width={14} height={14} style={{ marginRight: '0.35rem', verticalAlign: '-2px' }} />
                {label}
                {id === 'issues' && attentionBadge > 0 ? ` (${attentionBadge})` : ''}
              </button>
            );
          })}
        </nav>

        <main className="ap-content">
          <div className="sp-toast-stack ap-toast-stack">
          {error && (
            <div className="sp-banner is-error" role="alert">
              <span>{error}</span>
              <button type="button" className="sp-banner-close" onClick={() => setError('')}>
                Dismiss
              </button>
            </div>
          )}

          {message && (
            <div className="sp-banner is-success" role="status">
              <span>{message}</span>
              <button type="button" className="sp-banner-close" onClick={() => setMessage('')}>
                Dismiss
              </button>
            </div>
          )}

          </div>
          {tab === 'monitor' && (
            <AdminMonitorTab api={api} onInspectSession={inspectSessionFromMonitor} />
          )}

          {tab === 'today' && (
            <AdminTodayTab
              sessions={sessions}
              sessionsCursor={sessionsCursor}
              liveById={liveById}
              loading={loading}
              selectedSessionId={selectedSessionId}
              records={records}
              recordCursor={recordCursor}
              rosterLoading={rosterLoading}
              busyAction={busyAction}
              onSelectSession={handleSelectSession}
              onLoadMoreSessions={loadMoreSessions}
              onLoadMoreRecords={() => loadRoster(selectedSessionId, recordCursor)}
              onCorrectAttendance={handleCorrectAttendance}
            />
          )}

          {tab === 'directory' && <AdminDirectoryTab api={api} />}

          {tab === 'scheduling' && <AdminSchedulingTab api={api} />}
          {tab === 'practice' && <Practice api={api} role="ADMIN" />}

          {tab === 'issues' && (
            <AdminIssuesTab
              api={api}
              sessions={sessions || []}
              liveById={liveById}
              issues={issues}
              issuesCursor={issuesCursor}
              alerts={alerts}
              notifications={notifications}
              notificationsCursor={notificationsCursor}
              initialSubTab={issuesSubTab}
              busy={busyAction}
              onSubmitIssue={handleSubmitIssue}
              onSubmitReview={handleSubmitReview}
              onMarkRead={handleMarkRead}
              onAlertAction={handleAlertAction}
              onLoadMoreIssues={loadMoreIssues}
              onLoadMoreNotifications={loadMoreNotifications}
            />
          )}

          {tab === 'reports' && (
            <StudentReportsTab
              download={download}
              includeAuditCsv
              description="All dates use Asia/Kolkata (IST). Exports cover all authorized classes, attendance records, and hash-chained audit logs."
            />
          )}

          {tab === 'audit' && <AdminAuditTab api={api} />}
        </main>
      </div>
    </div>
  );
}
