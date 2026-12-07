import React, { useEffect, useState } from 'react';

const displayTime = value => value ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value)) + ' IST' : 'Not recorded';

export default function Today({ api, role, userId }) {
  const [rows, setRows] = useState(null); const [error, setError] = useState(''); const [cursor, setCursor] = useState(null);
  const [selected, setSelected] = useState(''); const [records, setRecords] = useState([]); const [recordCursor, setRecordCursor] = useState(null);
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [checked, setChecked] = useState([]); const [bulkStatus, setBulkStatus] = useState('PRESENT');
  const [correction, setCorrection] = useState({ id: '', effectiveStatus: 'PRESENT', reason: '' });
  const [history, setHistory] = useState(null); const [historyCursor, setHistoryCursor] = useState(null);
  async function load(next) { try { const result = await api(`sessions/today${next ? `?cursor=${encodeURIComponent(next)}` : ''}`); setRows(previous => next ? [...previous, ...result.data] : result.data); setCursor(result.meta.nextCursor); } catch (e) { setError(e.message); } }
  async function roster(sessionId, next) { const result = await api(`sessions/${sessionId}/attendance${next ? `?cursor=${encodeURIComponent(next)}` : ''}`); setRecords(previous => next ? [...previous, ...result.data] : result.data); setRecordCursor(result.meta.nextCursor); }
  async function loadHistory(next) { try { const result = await api(`attendance/me${next ? `?cursor=${encodeURIComponent(next)}` : ''}`); setHistory(previous => next ? [...previous, ...result.data] : result.data); setHistoryCursor(result.meta.nextCursor); } catch (e) { setError(e.message); } }
  useEffect(() => { load(); }, []);
  async function selectSession(sessionId) { setSelected(sessionId); setRecords([]); setRecordCursor(null); setChecked([]); if (sessionId && role !== 'STUDENT') { try { await roster(sessionId); } catch (e) { setError(e.message); } } }
  async function action(path, body, label) {
    setBusy(true); setError(''); setMessage('');
    const slot = `ral-attendance-request:${userId}:${path}:${JSON.stringify(body)}`;
    let key;
    try { key = sessionStorage.getItem(slot) || crypto.randomUUID(); sessionStorage.setItem(slot, key); }
    catch { setBusy(false); setError('Unable to preserve a retry key in this browser. Attendance was not submitted.'); return; }
    try {
      const response = await api(path, 'POST', body, key);
      sessionStorage.removeItem(slot);
      const data = response.data;
      setMessage(`${label} confirmed${data.clockInAt ? `: ${displayTime(data.clockInAt)}` : data.clockOutAt ? `: ${displayTime(data.clockOutAt)}` : data.markedAt ? `: ${displayTime(data.markedAt)}` : ''}.${data.clockHealth && data.clockHealth !== 'SYNCHRONIZED' ? ' Server clock health could not be verified; review is required.' : ''}`);
      await load(); if (selected && role !== 'STUDENT') await roster(selected);
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 401) sessionStorage.removeItem(slot);
      setError(e.status ? e.message : 'The result is unconfirmed. Retry the same action to check safely.');
      if (e.status === 409) { await load(); if (selected && role !== 'STUDENT') await roster(selected).catch(() => {}); }
    } finally { setBusy(false); }
  }
  const active = rows?.find(row => row._id === selected);
  return <section><h3>Today's classes &amp; attendance</h3>{error && <p className="notice" role="alert">{error}</p>}{message && <p className="notice" role="status">{message}</p>}{rows === null ? <p>Loading classes…</p> : rows.length === 0 ? <p>No classes found for today.</p> : <ul className="records">{rows.map(row => <li key={row._id}><strong>{row.mode} class</strong><span>{displayTime(row.scheduledStartAt)} · {row.lifecycleStatus}</span><span>{row.locationOrLink}</span><div className="actions"><button type="button" className="tab" onClick={() => selectSession(row._id)}>View attendance</button>{role === 'STUDENT' && <button type="button" disabled={busy} onClick={() => action(`sessions/${row._id}/student/clock-in`, {}, 'Check-in')}>Check in</button>}{role === 'FACULTY' && <><button type="button" disabled={busy} onClick={() => action(`sessions/${row._id}/teacher/clock-in`, {}, 'Clock-in')}>Clock in</button><button type="button" disabled={busy} onClick={() => action(`sessions/${row._id}/teacher/clock-out`, {}, 'Clock-out')}>Clock out</button></>}</div></li>)}</ul>}{cursor && <button type="button" className="tab" onClick={() => load(cursor)}>Load more</button>}
    {role === 'STUDENT' && <><button type="button" className="tab" onClick={() => loadHistory()}>View my attendance history</button>{history && (history.length ? <ul className="records">{history.map(record => <li key={record._id}><span>Effective status: {record.status}</span><span>Self check-in: {displayTime(record.clockInAt)}</span></li>)}</ul> : <p>No attendance records found.</p>)}{historyCursor && <button type="button" className="tab" onClick={() => loadHistory(historyCursor)}>Load more history</button>}</>}
    {selected && role !== 'STUDENT' && <><h4>Attendance roster</h4>{records.length === 0 ? <p>No records found.</p> : <ul className="records">{records.map(record => <li key={record._id}><strong>{record.identity?.name || record.identity?.userId || String(record.userId)}</strong><span>{record.role} · Effective status: {record.status}</span><span>Self check-in: {displayTime(record.clockInAt)}{record.selfStatus ? ` (${record.selfStatus})` : ''}</span>{record.facultyStatus && <span>Faculty mark: {record.facultyStatus} · {displayTime(record.markedAt)}</span>}{record.selfStatus && record.facultyStatus && record.selfStatus !== record.facultyStatus && <span>Conflicting evidence requires review.</span>}
      {role === 'FACULTY' && record.role === 'STUDENT' && active?.lifecycleStatus === 'IN_PROGRESS' && record.status === 'PENDING' && <><label><input type="checkbox" checked={checked.includes(record.userId)} onChange={e => setChecked(e.target.checked ? [...checked, record.userId] : checked.filter(id => id !== record.userId))} />Select for bulk mark</label><div className="actions">{['PRESENT','LATE','ABSENT'].map(status => <button type="button" className="tab" disabled={busy} key={status} onClick={() => action(`sessions/${selected}/attendance/mark`, { studentId: record.userId, status }, 'Faculty mark')}>{status}</button>)}</div></>}
      {role === 'ADMIN' && <button type="button" className="tab" onClick={() => setCorrection({ id: record._id, effectiveStatus: record.status === 'PENDING' ? 'PRESENT' : record.status, reason: '' })}>Correct status</button>}</li>)}</ul>}{recordCursor && <button type="button" className="tab" onClick={() => roster(selected, recordCursor).catch(e => setError(e.message))}>Load more records</button>}
      {role === 'FACULTY' && checked.length > 0 && <div><label>Bulk status<select value={bulkStatus} onChange={e => setBulkStatus(e.target.value)}>{['PRESENT','LATE','ABSENT'].map(s => <option key={s}>{s}</option>)}</select></label><button type="button" disabled={busy} onClick={() => action(`sessions/${selected}/attendance/bulk`, { studentIds: checked, status: bulkStatus }, 'Bulk mark')}>Mark selected pending students</button></div>}
      {role === 'ADMIN' && correction.id && <form onSubmit={e => { e.preventDefault(); action(`attendance/${correction.id}/correction`, { effectiveStatus: correction.effectiveStatus, reason: correction.reason }, 'Correction'); }}><h4>Correct attendance</h4><label>Status<select value={correction.effectiveStatus} onChange={e => setCorrection({ ...correction, effectiveStatus: e.target.value })}>{['PRESENT','LATE','ABSENT'].map(s => <option key={s}>{s}</option>)}</select></label><label>Reason<input required maxLength="500" value={correction.reason} onChange={e => setCorrection({ ...correction, reason: e.target.value })} /></label><button disabled={busy}>Save correction</button></form>}</>}
  </section>;
}
