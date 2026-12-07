import React, { useCallback, useEffect, useState } from 'react';

const types = ['DELAYED', 'POSTPONED', 'TEACHER_ABSENT', 'EARLY_COMPLETION', 'STUDENT_ABSENT'];
const label = value => value.replaceAll('_', ' ');

export default function Issues({ api, role, userId }) {
  const [sessions, setSessions] = useState([]); const [issues, setIssues] = useState([]); const [alerts, setAlerts] = useState([]); const [notifications, setNotifications] = useState([]);
  const [form, setForm] = useState({ sessionId: '', type: 'DELAYED', note: '', studentId: '' }); const [students, setStudents] = useState([]);
  const [review, setReview] = useState({ id: '', decision: 'CONFIRMED', resolution: '' });
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    const [sessionRows, issueRows, notices] = await Promise.all(['sessions/today', 'issues', 'notifications/me'].map(path => api(path)));
    setSessions(sessionRows.data); setIssues(issueRows.data); setNotifications(notices.data);
    if (['ADMIN', 'CEO'].includes(role)) setAlerts((await api('alerts/logs')).data);
  }, [api, role]);
  useEffect(() => { load().catch(e => setError(e.message)); }, [load]);
  async function changeSession(value) {
    setForm(previous => ({ ...previous, sessionId: value, studentId: '' })); setStudents([]);
    if (value && ['ADMIN', 'FACULTY'].includes(role)) try { const result = await api(`sessions/${value}/attendance`); setStudents(result.data.filter(record => record.role === 'STUDENT')); } catch (e) { setError(e.message); }
  }
  async function action(path, method, data, success) {
    setError(''); setMessage(''); setBusy(true);
    const slot = `ral-issue-request:${userId}:${method}:${path}:${JSON.stringify(data)}`; let key;
    try { key = sessionStorage.getItem(slot) || crypto.randomUUID(); sessionStorage.setItem(slot, key); }
    catch { setBusy(false); setError('Unable to preserve a retry key. Nothing was submitted.'); return false; }
    try {
      const result = await api(path, method, data, key); sessionStorage.removeItem(slot);
      setMessage(`${success}${result.data.alert ? ` Alert: ${label(result.data.alert)}.` : result.data.internalAlert ? ` Internal alert: ${label(result.data.internalAlert)}.` : ''}`);
      await load(); return true;
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 401) sessionStorage.removeItem(slot);
      setError(e.status ? e.message : 'The result is unconfirmed. Retry the same action safely.'); return false;
    } finally { setBusy(false); }
  }
  async function submitIssue(event) {
    event.preventDefault();
    const body = { type: form.type, ...(form.note.trim() ? { note: form.note.trim() } : {}), ...(form.type === 'STUDENT_ABSENT' && role !== 'STUDENT' ? { studentId: form.studentId } : {}) };
    if (await action(`sessions/${form.sessionId}/issues`, 'POST', body, 'Issue submitted for review.')) setForm(previous => ({ ...previous, note: '', studentId: '' }));
  }
  async function submitReview(event) { event.preventDefault(); if (await action(`issues/${review.id}/review`, 'PATCH', { decision: review.decision, resolution: review.resolution }, 'Review recorded.')) setReview({ id: '', decision: 'CONFIRMED', resolution: '' }); }
  async function markRead(notice) { try { await api(`notifications/${notice._id}/read`, 'PATCH', {}); await load(); } catch (e) { setError(e.message); } }
  return <section><h3>Issues &amp; notifications</h3>{error && <p className="notice" role="alert">{error}</p>}{message && <p className="notice" role="status">{message}</p>}
    {role !== 'CEO' && <form onSubmit={submitIssue}><h4>Report an issue</h4><label>Class<select required value={form.sessionId} onChange={e => changeSession(e.target.value)}><option value="">Select today's class</option>{sessions.map(s => <option key={s._id} value={s._id}>{s.mode} · {new Date(s.scheduledStartAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</option>)}</select></label><label>Issue<select value={form.type} onChange={e => setForm({ ...form, type: e.target.value, studentId: '' })}>{types.map(type => <option key={type} value={type}>{label(type)}</option>)}</select></label>{form.type === 'STUDENT_ABSENT' && role !== 'STUDENT' && <label>Affected student<select required value={form.studentId} onChange={e => setForm({ ...form, studentId: e.target.value })}><option value="">Select</option>{students.map(record => <option key={record._id} value={record.userId}>{record.identity?.name || record.identity?.userId || record.userId}</option>)}</select></label>}<label>Note (optional; avoid private details)<input maxLength="500" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></label><button disabled={busy}>Submit issue</button><p>A report is unverified until an authorized reviewer confirms it.</p></form>}
    <h4>Issue reports</h4>{issues.length ? <ul className="records">{issues.map(issue => <li key={issue._id}><strong>{label(issue.type)} · {issue.status}</strong><span>{issue.note || 'No note'}</span>{['ADMIN', 'FACULTY'].includes(role) && <div className="actions">{issue.status === 'OPEN' && <>{!(role === 'FACULTY' && issue.type === 'TEACHER_ABSENT') && <button className="tab" onClick={() => setReview({ id: issue._id, decision: 'CONFIRMED', resolution: '' })}>Confirm</button>}<button className="tab" onClick={() => setReview({ id: issue._id, decision: 'REJECTED', resolution: '' })}>Reject</button></>}{['CONFIRMED', 'REJECTED'].includes(issue.status) && <button className="tab" onClick={() => setReview({ id: issue._id, decision: 'RESOLVED', resolution: '' })}>Resolve</button>}</div>}</li>)}</ul> : <p>No issue reports found.</p>}
    {review.id && <form onSubmit={submitReview}><h4>{label(review.decision)} issue</h4><label>Review reason<input required maxLength="500" value={review.resolution} onChange={e => setReview({ ...review, resolution: e.target.value })} /></label><button disabled={busy}>Save review</button><button type="button" className="tab" onClick={() => setReview({ id: '', decision: 'CONFIRMED', resolution: '' })}>Cancel</button></form>}
    <h4>Notifications</h4>{notifications.length ? <ul className="records">{notifications.map(notice => <li key={notice._id}><span>{label(notice.type)} · {notice.readAt ? 'Read' : 'Unread'}</span>{!notice.readAt && <button type="button" className="tab" onClick={() => markRead(notice)}>Mark read</button>}</li>)}</ul> : <p>No notifications found.</p>}
    {['ADMIN', 'CEO'].includes(role) && <><h4>Email queue</h4>{alerts.length ? <ul className="records">{alerts.map(alert => <li key={alert.id}><strong>{label(alert.type)} · {label(alert.state)}</strong><span>{Object.entries(alert.counts).map(([state, count]) => `${state}: ${count}`).join(', ') || 'No recipients'}</span>{alert.missingContacts > 0 && <span>Missing required contacts: {alert.missingContacts}</span>}{alert.missingMetadata && <span>Class details are incomplete; operator review is required.</span>}{role === 'ADMIN' && alert.state === 'REVIEW_REQUIRED' && !alert.missingMetadata && <div className="actions">{alert.missingContacts > 0 ? <button disabled={busy} className="tab" onClick={() => action(`alerts/${alert.id}/reconcile-contacts`, 'POST', {}, 'Contacts reconciled.')}>Recheck contacts</button> : <button disabled={busy} className="tab" onClick={() => action(`alerts/${alert.id}/retry`, 'POST', {}, 'Eligible failures queued for retry.')}>Retry eligible failures</button>}</div>}</li>)}</ul> : <p>No alerts queued.</p>}</>}
    <p>Lists show the first page. SMTP acceptance does not confirm delivery.</p>
  </section>;
}
