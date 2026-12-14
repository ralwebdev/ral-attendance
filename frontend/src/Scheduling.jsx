import React, { useCallback, useEffect, useState } from 'react';

export default function Scheduling({ api }) {
  const [schedules, setSchedules] = useState([]); const [batches, setBatches] = useState([]); const [holidays, setHolidays] = useState([]); const [sessions, setSessions] = useState([]);
  const [missed, setMissed] = useState([]); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [scheduleError, setScheduleError] = useState(''); const [scheduleMessage, setScheduleMessage] = useState('');
  const [form, setForm] = useState({ batchId: '', weekdays: [], startLocal: '', endLocal: '', effectiveFrom: '', effectiveTo: '' });
  const [holiday, setHoliday] = useState({ dateIST: '', name: '' });
  const [revision, setRevision] = useState({ id: '', effectiveFrom: '', startLocal: '', endLocal: '' });
  const [replacement, setReplacement] = useState({ id: '', scheduledStartAt: '', scheduledEndAt: '', reason: '' });
  const load = useCallback(async () => { const [a,b,c,d,e] = await Promise.all(['schedules','batches','holidays','sessions/today','scheduler/review'].map(path => api(path))); setSchedules(a.data); setBatches(b.data); setHolidays(c.data); setSessions(d.data); setMissed(e.data.missedDates); }, [api]);
  useEffect(() => { load().catch(e => setError(e.message)); }, [load]);
  async function submit(event, action) { event.preventDefault(); setBusy(true); setError(''); try { await action(); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  async function createSchedule(event) {
    event.preventDefault(); setScheduleError(''); setScheduleMessage('');
    if (!form.weekdays.length) { setScheduleError('Select at least one weekday.'); return; }
    if (form.endLocal <= form.startLocal) { setScheduleError('End time must be later than start time on the same day. Overnight schedules are not supported.'); return; }
    if (form.effectiveTo && form.effectiveTo < form.effectiveFrom) { setScheduleError('Effective until must be on or after effective from.'); return; }
    setBusy(true);
    try {
      await api('schedules', 'POST', { ...form, effectiveTo: form.effectiveTo || null });
      setForm({ batchId: '', weekdays: [], startLocal: '', endLocal: '', effectiveFrom: '', effectiveTo: '' });
      setScheduleMessage('Schedule created.');
      try { await load(); } catch (e) { setScheduleError(`Schedule created, but the list could not be refreshed: ${e.message}`); }
    } catch (e) { setScheduleError(e.message); } finally { setBusy(false); }
  }
  return <section aria-labelledby="schedule-title"><h3 id="schedule-title">Schedules &amp; holidays</h3><p>All recurring class times are in Asia/Kolkata. Dates must begin after today. Classes must start and end on the same day.</p>
    <form onSubmit={createSchedule}>
      <label>Batch<select required value={form.batchId} onChange={e => setForm({ ...form, batchId: e.target.value })}><option value="">Select</option>{batches.filter(b => b.active).map(b => <option key={b._id} value={b._id}>{b.batchCode}</option>)}</select></label>
      <fieldset><legend>Weekdays</legend><div className="weekdays">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((name, index) => <label key={name}><input type="checkbox" checked={form.weekdays.includes(index + 1)} onChange={e => setForm({ ...form, weekdays: e.target.checked ? [...form.weekdays, index + 1] : form.weekdays.filter(n => n !== index + 1) })} />{name}</label>)}</div></fieldset>
      {[['startLocal','Start time','time'],['endLocal','End time','time'],['effectiveFrom','Effective from','date'],['effectiveTo','Effective until (optional)','date']].map(([key,label,type]) => <label key={key}>{label}<input type={type} required={key !== 'effectiveTo'} value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} /></label>)}{scheduleError && <p className="notice" role="alert">{scheduleError}</p>}{scheduleMessage && <p role="status">{scheduleMessage}</p>}<button disabled={busy}>Create schedule</button>
    </form>
    <h4>Existing schedules</h4>{schedules.length === 0 ? <p>No schedules loaded.</p> : <ul className="records">{schedules.map(s => <li key={s._id}><strong>{batches.find(b => b._id === s.batchId)?.batchCode || s.batchId}</strong><span>Days: {s.weekdays.join(', ')} · {s.startLocal}–{s.endLocal} IST · {s.effectiveFrom} to {s.effectiveTo || 'ongoing'}</span></li>)}</ul>}<p>Lists display the first page; use the API pagination for additional records.</p>
    <form onSubmit={e => submit(e, async () => { await api(`schedules/${revision.id}`, 'PATCH', { effectiveFrom: revision.effectiveFrom, startLocal: revision.startLocal, endLocal: revision.endLocal }); setRevision({ id: '', effectiveFrom: '', startLocal: '', endLocal: '' }); })}><h4>Change future schedule time</h4><label>Schedule<select required value={revision.id} onChange={e => setRevision({ ...revision, id: e.target.value })}><option value="">Select</option>{schedules.map(s => <option key={s._id} value={s._id}>{batches.find(b => b._id === s.batchId)?.batchCode || s.batchId} · {s.effectiveFrom} · {s.startLocal}</option>)}</select></label>{[['effectiveFrom','Change effective from','date'],['startLocal','New start time','time'],['endLocal','New end time','time']].map(([key,label,type]) => <label key={key}>{label}<input required type={type} value={revision[key]} onChange={e => setRevision({ ...revision, [key]: e.target.value })} /></label>)}<button disabled={busy}>Save future change</button></form>
    <form onSubmit={e => submit(e, async () => { await api('holidays', 'POST', holiday); setHoliday({ dateIST: '', name: '' }); })}><h4>Holiday calendar</h4><label>Date<input type="date" required value={holiday.dateIST} onChange={e => setHoliday({ ...holiday, dateIST: e.target.value })} /></label><label>Name<input required value={holiday.name} onChange={e => setHoliday({ ...holiday, name: e.target.value })} /></label><button disabled={busy}>Add holiday</button></form><ul className="records">{holidays.map(h => <li key={h._id}><span>{h.dateIST} · {h.name}</span><button className="tab" disabled={busy} onClick={e => submit(e, () => api(`holidays/${h._id}`, 'DELETE'))}>Remove future holiday</button></li>)}</ul>
    <h4>Today's sessions</h4>{sessions.length ? <ul className="records">{sessions.map(s => <li key={s._id}><strong>{batches.find(b => b._id === s.batchId)?.batchCode || s.batchId}</strong><span>{new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s.scheduledStartAt))} IST · {s.lifecycleStatus}</span></li>)}</ul> : <p>No sessions found for today.</p>}
    <form onSubmit={e => submit(e, async () => { await api(`sessions/${replacement.id}/reschedule`, 'POST', { scheduledStartAt: new Date(replacement.scheduledStartAt + ':00+05:30').toISOString(), scheduledEndAt: new Date(replacement.scheduledEndAt + ':00+05:30').toISOString(), reason: replacement.reason }); setReplacement({ id: '', scheduledStartAt: '', scheduledEndAt: '', reason: '' }); })}><h4>Reschedule today's session</h4><label>Session<select required value={replacement.id} onChange={e => setReplacement({ ...replacement, id: e.target.value })}><option value="">Select</option>{sessions.filter(s => s.lifecycleStatus === 'SCHEDULED').map(s => <option key={s._id} value={s._id}>{batches.find(b => b._id === s.batchId)?.batchCode || s.batchId} · {new Date(s.scheduledStartAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</option>)}</select></label>{[['scheduledStartAt','New start (IST)','datetime-local'],['scheduledEndAt','New end (IST)','datetime-local'],['reason','Reason','text']].map(([key,label,type]) => <label key={key}>{label}<input required type={type} value={replacement[key]} onChange={e => setReplacement({ ...replacement, [key]: e.target.value })} /></label>)}<button disabled={busy}>Reschedule</button></form>
    <h4>Missed dates for review</h4>{missed.length ? <ul>{missed.map(date => <li key={date}>{date}</li>)}</ul> : <p>No missed dates reported.</p>}{error && <p className="notice" role="status">{error}</p>}
  </section>;
}


