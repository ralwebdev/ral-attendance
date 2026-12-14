import React, { useEffect, useState } from 'react';
import { AlertTriangleIcon, BellIcon, CheckCircleIcon } from '../student/Icons.jsx';
import { formatIstDateTime, formatIstTime, humanizeToken, statusTone } from '../student/formatters.js';

const ISSUE_OPTIONS = [
  { value: 'DELAYED', title: 'Class Delayed', hint: 'Starting late' },
  { value: 'POSTPONED', title: 'Postponed', hint: 'Moved to later' },
  { value: 'EARLY_COMPLETION', title: 'Ended Early', hint: 'Finished ahead' },
  { value: 'STUDENT_ABSENT', title: 'Student Absent', hint: 'Mark student absence' },
  { value: 'TEACHER_ABSENT', title: 'Faculty Absent', hint: 'Instructor absence' }
];

export default function FacultyAlertsTab({
  api,
  sessions,
  liveById,
  issues,
  issuesCursor,
  notifications,
  notificationsCursor,
  preselectedSessionId,
  initialSubTab,
  busy,
  onSubmitIssue,
  onSubmitReview,
  onMarkRead,
  onLoadMoreIssues,
  onLoadMoreNotifications
}) {
  const [subTab, setSubTab] = useState(initialSubTab || 'issues');
  const [form, setForm] = useState({
    sessionId: preselectedSessionId || '',
    type: 'DELAYED',
    note: '',
    studentId: ''
  });
  const [students, setStudents] = useState([]);
  const [studentLoadError, setStudentLoadError] = useState('');
  const [review, setReview] = useState({ id: '', decision: 'CONFIRMED', resolution: '' });

  useEffect(() => {
    if (preselectedSessionId) {
      setForm(prev => ({ ...prev, sessionId: preselectedSessionId, studentId: '' }));
      setSubTab('issues');
    }
  }, [preselectedSessionId]);

  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    let cancelled = false;
    async function loadRosterStudents() {
      setStudents([]);
      setStudentLoadError('');
      if (!form.sessionId || form.type !== 'STUDENT_ABSENT') return;
      try {
        const res = await api(`sessions/${form.sessionId}/attendance?limit=100`);
        if (!cancelled) {
          setStudents(res.data.filter(record => record.role === 'STUDENT'));
        }
      } catch (e) {
        if (!cancelled) setStudentLoadError(e.message || 'Unable to load students.');
      }
    }
    loadRosterStudents();
    return () => {
      cancelled = true;
    };
  }, [api, form.sessionId, form.type]);

  const unreadCount = notifications.filter(n => !n.readAt).length;
  const sessionMap = new Map(sessions.map(s => [s._id, s]));

  async function handleIssueSubmit(event) {
    event.preventDefault();
    if (!form.sessionId) return;
    const ok = await onSubmitIssue({
      sessionId: form.sessionId,
      type: form.type,
      note: form.note,
      ...(form.type === 'STUDENT_ABSENT' ? { studentId: form.studentId } : {})
    });
    if (ok) setForm(prev => ({ ...prev, note: '', studentId: '' }));
  }

  async function handleReviewSubmit(event) {
    event.preventDefault();
    if (!review.id) return;
    const ok = await onSubmitReview(review);
    if (ok) setReview({ id: '', decision: 'CONFIRMED', resolution: '' });
  }

  return (
    <>
      <div className="sp-subtabs" role="tablist" aria-label="Faculty alerts sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'issues'}
          className={`sp-subtab${subTab === 'issues' ? ' is-active' : ''}`}
          onClick={() => setSubTab('issues')}
        >
          <AlertTriangleIcon width={16} height={16} />
          Class Issues ({issues.length})
        </button>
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
              <p>Class issue reports and review updates will appear here.</p>
            </div>
          ) : (
            <div className="sp-class-grid">
              {notifications.map(notice => {
                const isUnread = !notice.readAt;
                return (
                  <article key={notice._id} className={`sp-card${isUnread ? ' is-live' : ''}`}>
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
          <div className="sp-section-head">
            <div>
              <h3>Issue reports &amp; reviews</h3>
              <p className="sp-section-sub">Confirm, reject, or resolve reported class issues</p>
            </div>
          </div>

          {issues.length === 0 ? (
            <div className="sp-empty">
              <div className="sp-empty-icon">
                <AlertTriangleIcon width={24} height={24} />
              </div>
              <h4>No issue reports found</h4>
              <p>Issues reported on your classes will appear here for review.</p>
            </div>
          ) : (
            <div className="sp-class-grid">
              {issues.map(issue => {
                const matchedSession = sessionMap.get(issue.sessionId);
                const live = liveById.get(issue.sessionId);
                const isReviewing = review.id === issue._id;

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
                            {live?.batchCode ? `${live.batchCode} · ` : ''}
                            {humanizeToken(matchedSession.mode)} ·{' '}
                            {formatIstTime(matchedSession.scheduledStartAt)}
                          </span>
                        </div>
                      </div>
                    )}

                    <p style={{ margin: 0, fontSize: '0.85rem', color: '#334155' }}>
                      {issue.note || 'No note provided.'}
                    </p>

                    {issue.resolution && (
                      <p className="sp-remarks">Resolution: {issue.resolution}</p>
                    )}

                    <div className="sp-pill-group">
                      {issue.status === 'OPEN' && (
                        <>
                          {issue.type !== 'TEACHER_ABSENT' && (
                            <button
                              type="button"
                              className="fp-mark-btn is-present"
                              onClick={() =>
                                setReview({
                                  id: issue._id,
                                  decision: 'CONFIRMED',
                                  resolution: ''
                                })
                              }
                            >
                              Confirm
                            </button>
                          )}
                          <button
                            type="button"
                            className="fp-mark-btn is-absent"
                            onClick={() =>
                              setReview({
                                id: issue._id,
                                decision: 'REJECTED',
                                resolution: ''
                              })
                            }
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {['CONFIRMED', 'REJECTED'].includes(issue.status) && (
                        <button
                          type="button"
                          className="sp-btn-sm"
                          onClick={() =>
                            setReview({ id: issue._id, decision: 'RESOLVED', resolution: '' })
                          }
                        >
                          Resolve
                        </button>
                      )}
                    </div>

                    {isReviewing && (
                      <form onSubmit={handleReviewSubmit} className="fp-inline-review">
                        <label>
                          {humanizeToken(review.decision)} reason
                          <input
                            required
                            maxLength={500}
                            placeholder="Enter concise review reason"
                            value={review.resolution}
                            onChange={e =>
                              setReview(prev => ({ ...prev, resolution: e.target.value }))
                            }
                          />
                        </label>
                        <div className="sp-pill-group">
                          <button type="submit" className="sp-btn-sm is-join" disabled={busy}>
                            {busy ? 'Saving…' : 'Save review'}
                          </button>
                          <button
                            type="button"
                            className="sp-btn-sm"
                            onClick={() =>
                              setReview({ id: '', decision: 'CONFIRMED', resolution: '' })
                            }
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="sp-char-row">
                      <span>Reported {formatIstDateTime(issue.createdAt)}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {issuesCursor && (
            <button type="button" className="sp-load-more" onClick={onLoadMoreIssues}>
              Load more issues
            </button>
          )}

          <section className="sp-card" aria-labelledby="faculty-issue-form-title">
            <div>
              <h3 id="faculty-issue-form-title" style={{ margin: 0, fontSize: '1.02rem' }}>
                Report a class issue
              </h3>
              <p className="sp-section-sub">
                A report is unverified until an authorized reviewer confirms it.
              </p>
            </div>

            <form onSubmit={handleIssueSubmit} style={{ marginTop: 0 }}>
              <label>
                Today&apos;s class
                <select
                  required
                  value={form.sessionId}
                  onChange={e =>
                    setForm(prev => ({ ...prev, sessionId: e.target.value, studentId: '' }))
                  }
                >
                  <option value="">Select a class</option>
                  {sessions.map(s => {
                    const live = liveById.get(s._id);
                    return (
                      <option key={s._id} value={s._id}>
                        {live?.batchCode ? `${live.batchCode} · ` : ''}
                        {humanizeToken(s.mode)} · {formatIstTime(s.scheduledStartAt)} IST
                      </option>
                    );
                  })}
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
                        onClick={() =>
                          setForm(prev => ({ ...prev, type: option.value, studentId: '' }))
                        }
                      >
                        <strong>{option.title}</strong>
                        <span>{option.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {form.type === 'STUDENT_ABSENT' && (
                <label>
                  Affected student
                  <select
                    required
                    value={form.studentId}
                    onChange={e => setForm(prev => ({ ...prev, studentId: e.target.value }))}
                  >
                    <option value="">
                      {form.sessionId ? 'Select student' : 'Select a class first'}
                    </option>
                    {students.map(record => (
                      <option key={record._id} value={record.userId}>
                        {record.identity?.name || record.identity?.userId || record.userId}
                      </option>
                    ))}
                  </select>
                  {studentLoadError && <small style={{ color: '#b91c1c' }}>{studentLoadError}</small>}
                </label>
              )}

              <label>
                Note (optional)
                <textarea
                  rows={2}
                  maxLength={500}
                  placeholder="Brief context (avoid private details)"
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
        </>
      )}
    </>
  );
}
