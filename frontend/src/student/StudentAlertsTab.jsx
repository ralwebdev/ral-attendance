import React, { useEffect, useState } from 'react';
import { AlertTriangleIcon, BellIcon, CheckCircleIcon } from './Icons.jsx';
import { formatIstDateTime, formatIstTime, humanizeToken, statusTone } from './formatters.js';

const ISSUE_OPTIONS = [
  { value: 'DELAYED', title: 'Class Delayed', hint: 'Starting late' },
  { value: 'TEACHER_ABSENT', title: 'Faculty Absent', hint: 'Instructor missing' },
  { value: 'POSTPONED', title: 'Postponed', hint: 'Moved to later' },
  { value: 'EARLY_COMPLETION', title: 'Ended Early', hint: 'Finished ahead' },
  { value: 'STUDENT_ABSENT', title: 'My Absence', hint: 'Leave / unable to join' }
];

export default function StudentAlertsTab({
  sessions,
  issues,
  issuesCursor,
  notifications,
  notificationsCursor,
  preselectedSessionId,
  initialSubTab,
  busy,
  onSubmitIssue,
  onMarkRead,
  onLoadMoreIssues,
  onLoadMoreNotifications
}) {
  const [subTab, setSubTab] = useState(initialSubTab || 'notifications');
  const [form, setForm] = useState({
    sessionId: preselectedSessionId || '',
    type: 'DELAYED',
    note: ''
  });

  useEffect(() => {
    if (preselectedSessionId) {
      setForm(prev => ({ ...prev, sessionId: preselectedSessionId }));
      setSubTab('issues');
    }
  }, [preselectedSessionId]);

  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  const unreadCount = notifications.filter(n => !n.readAt).length;
  const sessionMap = new Map(sessions.map(s => [s._id, s]));

  async function handleSubmit(event) {
    event.preventDefault();
    if (!form.sessionId) return;
    const ok = await onSubmitIssue({
      sessionId: form.sessionId,
      type: form.type,
      note: form.note
    });
    if (ok) setForm(prev => ({ ...prev, note: '' }));
  }

  return (
    <>
      <div className="sp-subtabs" role="tablist" aria-label="Alerts sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'notifications'}
          className={`sp-subtab${subTab === 'notifications' ? ' is-active' : ''}`}
          onClick={() => setSubTab('notifications')}
        >
          <BellIcon width={16} height={16} />
          Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'issues'}
          className={`sp-subtab${subTab === 'issues' ? ' is-active' : ''}`}
          onClick={() => setSubTab('issues')}
        >
          <AlertTriangleIcon width={16} height={16} />
          Report &amp; Issues ({issues.length})
        </button>
      </div>

      {subTab === 'notifications' ? (
        <>
          <div className="sp-section-head">
            <div>
              <h3>Notifications</h3>
              <p className="sp-section-sub">
                {unreadCount > 0
                  ? `${unreadCount} unread update${unreadCount === 1 ? '' : 's'}`
                  : 'All notifications read'}
              </p>
            </div>
          </div>

          {notifications.length === 0 ? (
            <div className="sp-empty">
              <div className="sp-empty-icon">
                <BellIcon width={24} height={24} />
              </div>
              <h4>No notifications yet</h4>
              <p>Updates on your submitted class issue reports will appear here.</p>
            </div>
          ) : (
            <div className="sp-class-grid">
              {notifications.map(notice => {
                const isUnread = !notice.readAt;
                return (
                  <article
                    key={notice._id}
                    className={`sp-card${isUnread ? ' is-live' : ''}`}
                  >
                    <div className="sp-card-top">
                      <div className="sp-pill-group">
                        <span className={`sp-pill ${isUnread ? 'is-amber' : 'is-slate'}`}>
                          {isUnread ? 'Unread' : 'Read'}
                        </span>
                        <strong>{humanizeToken(notice.type)}</strong>
                      </div>
                      {isUnread && (
                        <button
                          type="button"
                          className="sp-btn-sm"
                          disabled={busy}
                          onClick={() => onMarkRead(notice)}
                        >
                          <CheckCircleIcon width={14} height={14} />
                          Mark read
                        </button>
                      )}
                    </div>
                    <div className="sp-char-row">
                      <span>Received {formatIstDateTime(notice.createdAt)}</span>
                      {notice.readAt && <span>Read {formatIstTime(notice.readAt)}</span>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {notificationsCursor && (
            <button type="button" className="sp-load-more" onClick={onLoadMoreNotifications}>
              Load more notifications
            </button>
          )}
        </>
      ) : (
        <>
          <section className="sp-card" aria-labelledby="student-issue-form-title">
            <div>
              <h3 id="student-issue-form-title" style={{ margin: 0, fontSize: '1.02rem' }}>
                Report a class issue
              </h3>
              <p className="sp-section-sub">
                Reports remain unverified until confirmed by an authorized reviewer.
              </p>
            </div>

            <form onSubmit={handleSubmit} style={{ marginTop: 0 }}>
              <label>
                Today&apos;s class
                <select
                  required
                  value={form.sessionId}
                  onChange={e => setForm(prev => ({ ...prev, sessionId: e.target.value }))}
                >
                  <option value="">Select a class</option>
                  {sessions.map(s => (
                    <option key={s._id} value={s._id}>
                      {humanizeToken(s.mode)} · {formatIstTime(s.scheduledStartAt)} –{' '}
                      {formatIstTime(s.scheduledEndAt)} IST
                    </option>
                  ))}
                </select>
              </label>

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
                  Issue type
                </span>
                <div className="sp-issue-types" role="radiogroup" aria-label="Issue type">
                  {ISSUE_OPTIONS.map(option => {
                    const active = form.type === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`sp-issue-type-btn${active ? ' is-active' : ''}`}
                        onClick={() => setForm(prev => ({ ...prev, type: option.value }))}
                      >
                        <strong>{option.title}</strong>
                        <span>{option.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label>
                Note (optional)
                <textarea
                  rows={2}
                  maxLength={500}
                  placeholder="Brief context (avoid personal or sensitive details)"
                  value={form.note}
                  onChange={e => setForm(prev => ({ ...prev, note: e.target.value }))}
                />
                <span className="sp-char-row">
                  <span>Keep notes concise and factual</span>
                  <span>{form.note.length}/500</span>
                </span>
              </label>

              <button type="submit" className="sp-btn-primary" disabled={busy || !sessions.length}>
                {busy ? 'Submitting…' : 'Submit issue report'}
              </button>
            </form>
          </section>

          <div className="sp-section-head">
            <div>
              <h3>My issue reports</h3>
              <p className="sp-section-sub">Track verification and resolution status</p>
            </div>
          </div>

          {issues.length === 0 ? (
            <div className="sp-empty">
              <div className="sp-empty-icon">
                <AlertTriangleIcon width={24} height={24} />
              </div>
              <h4>No issues reported</h4>
              <p>If a class starts late or needs attention, submit a report using the form above.</p>
            </div>
          ) : (
            <div className="sp-class-grid">
              {issues.map(issue => {
                const matchedSession = sessionMap.get(issue.sessionId);
                return (
                  <article key={issue._id} className="sp-card">
                    <div className="sp-card-top">
                      <strong>{humanizeToken(issue.type)}</strong>
                      <span className={`sp-pill ${statusTone(issue.status)}`}>
                        {humanizeToken(issue.status)}
                      </span>
                    </div>

                    {matchedSession && (
                      <div className="sp-location-box">
                        <div className="sp-location-text">
                          <span>
                            {humanizeToken(matchedSession.mode)} class ·{' '}
                            {formatIstTime(matchedSession.scheduledStartAt)}
                          </span>
                        </div>
                      </div>
                    )}

                    <p style={{ margin: 0, fontSize: '0.85rem', color: '#334155' }}>
                      {issue.note || 'No note provided.'}
                    </p>

                    {issue.resolution && (
                      <p className="sp-remarks">Reviewer resolution: {issue.resolution}</p>
                    )}

                    <div className="sp-char-row">
                      <span>Submitted {formatIstDateTime(issue.createdAt)}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {issuesCursor && (
            <button type="button" className="sp-load-more" onClick={onLoadMoreIssues}>
              Load more reports
            </button>
          )}
        </>
      )}
    </>
  );
}
