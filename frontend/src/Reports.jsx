import React, { useState } from 'react';

export default function Reports({ download, role }) {
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [mode, setMode] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function getReport(kind) {
    if (!from || !to || from > to) { setError('Choose a valid start and end date.'); return; }
    setBusy(true); setError('');
    try { const params = new URLSearchParams({ from, to }); if (mode && kind !== 'audit-csv') params.set('mode', mode); await download(`reports/${kind}?${params}`, kind.endsWith('pdf') ? 'attendance.pdf' : kind === 'audit-csv' ? 'audit.csv' : 'attendance.csv'); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <section><h2>Reports</h2><p>Dates use Asia/Kolkata. Exports cover your authorized classes and attendance records.</p><div className="dashboard-filters"><label>From<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label><label>To<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label><label>Mode<select value={mode} onChange={e => setMode(e.target.value)}><option value="">All modes</option><option value="ONLINE">Online</option><option value="OFFLINE">Offline</option></select></label></div><div className="actions"><button type="button" disabled={busy} onClick={() => getReport('attendance-csv')}>Attendance CSV</button><button type="button" disabled={busy} onClick={() => getReport('attendance-pdf')}>Attendance PDF</button>{['ADMIN', 'CEO'].includes(role) && <button type="button" className="tab" disabled={busy} onClick={() => getReport('audit-csv')}>Audit CSV</button>}</div>{error && <p className="notice" role="alert">{error}</p>}</section>;
}
