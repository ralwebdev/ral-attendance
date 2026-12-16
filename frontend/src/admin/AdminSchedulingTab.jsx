import React, { useCallback, useEffect, useState } from 'react';
import { formatIstDateTime, istDateString } from '../student/formatters.js';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function AdminSchedulingTab({ api }) {
  const [schedules, setSchedules] = useState([]);
  const [showScheduleHistory, setShowScheduleHistory] = useState(false);
  const [batches, setBatches] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [events, setEvents] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [missed, setMissed] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const [scheduleError, setScheduleError] = useState('');
  const [scheduleMessage, setScheduleMessage] = useState('');
  const [form, setForm] = useState({
    batchId: '',
    weekdays: [],
    startLocal: '',
    endLocal: '',
    effectiveFrom: '',
    effectiveTo: ''
  });
  const [holiday, setHoliday] = useState({ dateIST: '', name: '' });
  const [institutionEvent, setInstitutionEvent] = useState({ dateIST: '', name: '', allDay: true, startLocal: '', endLocal: '' });
  const [revision, setRevision] = useState({
    id: '',
    effectiveFrom: '',
    startLocal: '',
    endLocal: '',
    weekdays: []
  });
  const [replacement, setReplacement] = useState({
    id: '',
    scheduledStartAt: '',
    scheduledEndAt: '',
    reason: ''
  });

  const load = useCallback(async () => {
    const loadSchedules = async () => {
      const rows = [];
      let cursor = null;
      do {
        const response = await api(`schedules?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        rows.push(...response.data);
        cursor = response.meta.nextCursor;
      } while (cursor);
      return rows;
    };
    const [a, b, c, d, e, f] = await Promise.all(
      [loadSchedules(), ...['batches', 'holidays', 'reschedulable-sessions', 'scheduler/review', 'events'].map(path => api(path))]
    );
    setSchedules(a);
    setBatches(b.data);
    setHolidays(c.data);
    setSessions(d.data);
    setMissed(e.data.missedDates || []);
    setEvents(f.data);
  }, [api]);

  useEffect(() => {
    load().catch(err => setError(err.message));
  }, [load]);

  async function submit(event, action, okMessage) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      await load();
      if (okMessage) setMessage(okMessage);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function createSchedule(event) {
    event.preventDefault();
    setScheduleError('');
    setScheduleMessage('');
    if (!form.weekdays.length) {
      setScheduleError('Select at least one weekday.');
      return;
    }
    if (form.endLocal <= form.startLocal) {
      setScheduleError(
        'End time must be later than start time on the same day. Overnight schedules are not supported.'
      );
      return;
    }
    if (form.effectiveTo && form.effectiveTo < form.effectiveFrom) {
      setScheduleError('Effective until must be on or after effective from.');
      return;
    }
    setBusy(true);
    try {
      await api('schedules', 'POST', {
        ...form,
        effectiveTo: form.effectiveTo || null
      });
      setForm({
        batchId: '',
        weekdays: [],
        startLocal: '',
        endLocal: '',
        effectiveFrom: '',
        effectiveTo: ''
      });
      setScheduleMessage('Schedule created.');
      try {
        await load();
      } catch (err) {
        setScheduleError(
          `Schedule created, but the list could not be refreshed: ${err.message}`
        );
      }
    } catch (err) {
      setScheduleError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function batchLabel(batchId) {
    return batches.find(b => b._id === batchId)?.batchCode || batchId;
  }

  const today = istDateString(0, new Date());
  const visibleSchedules = showScheduleHistory ? schedules : schedules.filter(schedule => schedule.active && (!schedule.effectiveTo || schedule.effectiveTo >= today));

  return (
    <>
      <div className="sp-section-head">
        <div>
          <h3>Schedules &amp; holidays</h3>
          <p className="sp-section-sub">
            All recurring class times are in Asia/Kolkata (IST). Schedule additions and changes take effect after today.
          </p>
        </div>
      </div>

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

      <div className="ap-two-col">
        {/* Left Column: Schedule Creation, Future Changes & Rescheduling */}
        <div className="ap-col-stack">
          <section className="sp-card">
            <h4 style={{ margin: 0, fontSize: '1.02rem' }}>Create recurring schedule</h4>
            <form onSubmit={createSchedule} style={{ marginTop: 0 }}>
              <label>
                Batch
                <select
                  required
                  value={form.batchId}
                  onChange={e => setForm({ ...form, batchId: e.target.value })}
                >
                  <option value="">Select active batch</option>
                  {batches
                    .filter(b => b.active)
                    .map(b => (
                      <option key={b._id} value={b._id}>
                        {b.batchCode}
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
                  Weekdays
                </span>
                <div className="sp-pill-group">
                  {WEEKDAYS.map((name, index) => {
                    const dayNum = index + 1;
                    const active = form.weekdays.includes(dayNum);
                    return (
                      <button
                        key={name}
                        type="button"
                        aria-pressed={active}
                        className={`sp-chip${active ? ' is-active' : ''}`}
                        onClick={() =>
                          setForm({
                            ...form,
                            weekdays: active
                              ? form.weekdays.filter(n => n !== dayNum)
                              : [...form.weekdays, dayNum].sort((a, b) => a - b)
                          })
                        }
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sp-date-grid">
                <label>
                  Start time
                  <input
                    type="time"
                    required
                    value={form.startLocal}
                    onChange={e => setForm({ ...form, startLocal: e.target.value })}
                  />
                </label>
                <label>
                  End time
                  <input
                    type="time"
                    required
                    value={form.endLocal}
                    onChange={e => setForm({ ...form, endLocal: e.target.value })}
                  />
                </label>
                <label>
                  Effective from
                  <input
                    type="date"
                    required
                    value={form.effectiveFrom}
                    onChange={e => setForm({ ...form, effectiveFrom: e.target.value })}
                  />
                </label>
                <label>
                  Effective until (optional)
                  <input
                    type="date"
                    value={form.effectiveTo}
                    onChange={e => setForm({ ...form, effectiveTo: e.target.value })}
                  />
                </label>
              </div>

              {scheduleError && (
                <div className="sp-banner is-error" role="alert">
                  <span>{scheduleError}</span>
                </div>
              )}
              {scheduleMessage && (
                <div className="sp-banner is-success" role="status">
                  <span>{scheduleMessage}</span>
                </div>
              )}

              <button disabled={busy} type="submit" className="sp-btn-primary">
                Create schedule
              </button>
            </form>
          </section>

          <section className="sp-card">
            <h4 style={{ margin: 0, fontSize: '1.02rem' }}>Change future schedule</h4>
            <p className="sp-section-sub">Choose which days and times apply from the effective date. Earlier schedule dates remain unchanged.</p>
            <form
              style={{ marginTop: 0 }}
              onSubmit={e =>
                submit(
                  e,
                  async () => {
                    if (!revision.weekdays.length) throw new Error('Select at least one weekday.');
                    await api(`schedules/${revision.id}`, 'PATCH', {
                      effectiveFrom: revision.effectiveFrom,
                      startLocal: revision.startLocal,
                      endLocal: revision.endLocal,
                      weekdays: revision.weekdays
                    });
                    setRevision({ id: '', effectiveFrom: '', startLocal: '', endLocal: '', weekdays: [] });
                  },
                  'Future schedule updated.'
                )
              }
            >
              <label>
                Schedule
                <select
                  required
                  value={revision.id}
                  onChange={e => {
                    const selected = schedules.find(schedule => schedule._id === e.target.value);
                    setRevision({ ...revision, id: e.target.value, startLocal: selected?.startLocal || '', endLocal: selected?.endLocal || '', weekdays: selected?.weekdays || [] });
                  }}
                >
                  <option value="">Select schedule</option>
                  {schedules.filter(s => s.active && (!s.effectiveTo || s.effectiveTo > today)).map(s => (
                    <option key={s._id} value={s._id}>
                      {batchLabel(s.batchId)} · {s.weekdays.map(n => WEEKDAYS[n - 1] || n).join(', ')} · {s.startLocal}–{s.endLocal} · {s.effectiveFrom} to {s.effectiveTo || 'ongoing'}
                    </option>
                  ))}
                </select>
              </label>

              {revision.id && <div>
                <span style={{ display: 'block', fontSize: '0.825rem', fontWeight: 600, marginBottom: '0.45rem' }}>Weekdays</span>
                <div className="sp-pill-group">{WEEKDAYS.map((name, index) => {
                  const day = index + 1;
                  const active = revision.weekdays.includes(day);
                  return <button key={name} type="button" aria-pressed={active} className={`sp-chip${active ? ' is-active' : ''}`} onClick={() => setRevision({ ...revision, weekdays: active ? revision.weekdays.filter(value => value !== day) : [...revision.weekdays, day].sort((a, b) => a - b) })}>{name}</button>;
                })}</div>
              </div>}

              <div className="ap-three-col">
                <label>
                  Effective from
                  <input
                    required
                    type="date"
                    value={revision.effectiveFrom}
                    onChange={e =>
                      setRevision({ ...revision, effectiveFrom: e.target.value })
                    }
                  />
                </label>
                <label>
                  New start
                  <input
                    required
                    type="time"
                    value={revision.startLocal}
                    onChange={e => setRevision({ ...revision, startLocal: e.target.value })}
                  />
                </label>
                <label>
                  New end
                  <input
                    required
                    type="time"
                    value={revision.endLocal}
                    onChange={e => setRevision({ ...revision, endLocal: e.target.value })}
                  />
                </label>
              </div>
              <button disabled={busy} type="submit" className="sp-btn-secondary">
                Save future change
              </button>
            </form>
          </section>

          <section className="sp-card">
            <h4 style={{ margin: 0, fontSize: '1.02rem' }}>Reschedule a session in the next week</h4>
            <p>Choose one class from today through seven days ahead. The recurring schedule stays the same.</p>
            <form
              style={{ marginTop: 0 }}
              onSubmit={e =>
                submit(
                  e,
                  async () => {
                    const selected = sessions.find(session => session.id === replacement.id);
                    if (!selected) throw new Error('Select an available session.');
                    const path = selected.scheduleId ? `schedules/${selected.scheduleId}/occurrences/${selected.dateIST}/reschedule` : `sessions/${selected.id}/reschedule`;
                    await api(path, 'POST', {
                      scheduledStartAt: new Date(
                        replacement.scheduledStartAt + ':00+05:30'
                      ).toISOString(),
                      scheduledEndAt: new Date(
                        replacement.scheduledEndAt + ':00+05:30'
                      ).toISOString(),
                      reason: replacement.reason
                    });
                    setReplacement({
                      id: '',
                      scheduledStartAt: '',
                      scheduledEndAt: '',
                      reason: ''
                    });
                  },
                  'Session rescheduled.'
                )
              }
            >
              <label>
                Scheduled session
                <select
                  required
                  value={replacement.id}
                  onChange={e => setReplacement({ ...replacement, id: e.target.value })}
                >
                  <option value="">Select session</option>
                  {sessions
                    .map(s => (
                      <option key={s.id} value={s.id}>
                        {s.batchCode || batchLabel(s.batchId)} · {formatIstDateTime(s.scheduledStartAt)}
                      </option>
                    ))}
                </select>
              </label>
              <div className="sp-date-grid">
                <label>
                  New start (IST)
                  <input
                    required
                    type="datetime-local"
                    value={replacement.scheduledStartAt}
                    onChange={e =>
                      setReplacement({ ...replacement, scheduledStartAt: e.target.value })
                    }
                  />
                </label>
                <label>
                  New end (IST)
                  <input
                    required
                    type="datetime-local"
                    value={replacement.scheduledEndAt}
                    onChange={e =>
                      setReplacement({ ...replacement, scheduledEndAt: e.target.value })
                    }
                  />
                </label>
              </div>
              <label>
                Reason
                <input
                  required
                  type="text"
                  value={replacement.reason}
                  onChange={e => setReplacement({ ...replacement, reason: e.target.value })}
                />
              </label>
              <button disabled={busy} type="submit" className="sp-btn-secondary">
                Reschedule session
              </button>
            </form>
          </section>
        </div>

        {/* Right Column: Existing Schedules, Holidays, Missed Dates */}
        <div className="ap-col-stack">
          <section className="sp-card">
            <h4 style={{ margin: 0, fontSize: '1.02rem' }}>Existing schedules</h4>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0.75rem 0' }}>
              <input type="checkbox" checked={showScheduleHistory} onChange={e => setShowScheduleHistory(e.target.checked)} />
              Show past and inactive schedules
            </label>
            {visibleSchedules.length === 0 ? (
              <p className="sp-section-sub">{showScheduleHistory ? 'No schedules loaded.' : 'No current or upcoming schedules loaded.'}</p>
            ) : (
              <div className="table-wrap" style={{ margin: 0 }}>
                <table className="ap-table">
                  <thead>
                    <tr>
                      <th scope="col">Batch</th>
                      <th scope="col">Weekdays</th>
                      <th scope="col">Time (IST)</th>
                      <th scope="col">Effective window</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSchedules.map(s => (
                      <tr key={s._id}>
                        <td>
                          <strong>{batchLabel(s.batchId)}</strong>
                        </td>
                        <td>{s.weekdays.map(n => WEEKDAYS[n - 1] || n).join(', ')}</td>
                        <td className="ap-tabular">
                          {s.startLocal} – {s.endLocal}
                        </td>
                        <td className="ap-tabular">
                          {s.effectiveFrom} to {s.effectiveTo || 'ongoing'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <small>Past and inactive schedules are retained for history.</small>
          </section>

          <section className="sp-card">
            <h4 style={{ margin: 0, fontSize: '1.02rem' }}>Holiday calendar</h4>
            <form
              style={{ marginTop: 0 }}
              onSubmit={e =>
                submit(
                  e,
                  async () => {
                    await api('holidays', 'POST', holiday);
                    setHoliday({ dateIST: '', name: '' });
                  },
                  'Holiday added.'
                )
              }
            >
              <div className="sp-date-grid">
                <label>
                  Date
                  <input
                    type="date"
                    required
                    value={holiday.dateIST}
                    onChange={e => setHoliday({ ...holiday, dateIST: e.target.value })}
                  />
                </label>
                <label>
                  Holiday name
                  <input
                    required
                    placeholder="e.g. Republic Day"
                    value={holiday.name}
                    onChange={e => setHoliday({ ...holiday, name: e.target.value })}
                  />
                </label>
              </div>
              <button disabled={busy} type="submit" className="sp-btn-secondary">
                Add holiday
              </button>
            </form>

            {holidays.length > 0 && (
              <div className="table-wrap" style={{ margin: 0 }}>
                <table className="ap-table">
                  <thead>
                    <tr>
                      <th scope="col">Date IST</th>
                      <th scope="col">Name</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {holidays.map(h => (
                      <tr key={h._id}>
                        <td className="ap-tabular">{h.dateIST}</td>
                        <td>{h.name}</td>
                        <td>
                          <button
                            type="button"
                            className="sp-btn-sm is-danger"
                            disabled={busy}
                            onClick={e =>
                              submit(
                                e,
                                () => api(`holidays/${h._id}`, 'DELETE'),
                                'Future holiday removed.'
                              )
                            }
                          >
                            Remove future holiday
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="sp-card">
            <h4>Institution events</h4>
            <p className="sp-section-sub">The institution remains open. Classes overlapping an event are not scheduled. Times are IST; events must be added before the date.</p>
            <form onSubmit={e => submit(e, async () => {
              const { dateIST, name, allDay, startLocal, endLocal } = institutionEvent;
              await api('events', 'POST', { dateIST, name, allDay, ...(!allDay ? { startLocal, endLocal } : {}) });
              setInstitutionEvent({ dateIST: '', name: '', allDay: true, startLocal: '', endLocal: '' });
            }, 'Event added.')}>
              <div className="sp-date-grid">
                <label>Date<input type="date" required value={institutionEvent.dateIST} onChange={e => setInstitutionEvent({ ...institutionEvent, dateIST: e.target.value })} /></label>
                <label>Event name<input required maxLength={120} value={institutionEvent.name} onChange={e => setInstitutionEvent({ ...institutionEvent, name: e.target.value })} /></label>
                <label>Duration<select value={institutionEvent.allDay ? 'all' : 'timed'} onChange={e => setInstitutionEvent({ ...institutionEvent, allDay: e.target.value === 'all' })}><option value="all">All day</option><option value="timed">Specific time</option></select></label>
                {!institutionEvent.allDay && <><label>Start time (IST)<input type="time" required value={institutionEvent.startLocal} onChange={e => setInstitutionEvent({ ...institutionEvent, startLocal: e.target.value })} /></label><label>End time (IST)<input type="time" required value={institutionEvent.endLocal} onChange={e => setInstitutionEvent({ ...institutionEvent, endLocal: e.target.value })} /></label></>}
              </div>
              <button type="submit" className="sp-btn-secondary" disabled={busy}>Add event</button>
            </form>
            {events.length > 0 && <div className="table-wrap"><table className="ap-table"><thead><tr><th scope="col">Date IST</th><th scope="col">Event</th><th scope="col">Time IST</th><th scope="col">Action</th></tr></thead><tbody>{events.map(item => <tr key={item._id}><td>{item.dateIST}</td><td>{item.name}</td><td>{item.allDay ? 'All day' : `${item.startLocal} – ${item.endLocal}`}</td><td><button type="button" className="sp-btn-sm is-danger" disabled={busy} onClick={e => submit(e, () => api(`events/${item._id}`, 'DELETE'), 'Future event removed.')}>Remove future event</button></td></tr>)}</tbody></table></div>}
            <small>Lists display the first page; use API pagination for additional records.</small>
          </section>

          <section className="sp-card">
            <h4 style={{ margin: 0, fontSize: '1.02rem' }}>Missed scheduler dates for review</h4>
            {missed.length ? (
              <div className="sp-pill-group">
                {missed.map(date => (
                  <span key={date} className="sp-pill is-amber">
                    {date}
                  </span>
                ))}
              </div>
            ) : (
              <p className="sp-section-sub" style={{ margin: 0 }}>
                No missed dates reported.
              </p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
