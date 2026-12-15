import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarIcon,
  CheckCircleIcon,
  ClockIcon,
  CopyIcon,
  RefreshIcon
} from './student/Icons.jsx';
import {
  formatHhmm12h,
  formatIstDateTime,
  formatPracticeDayLabel,
  humanizeToken,
  isSlotFutureIst,
  istDateString,
  statusTone
} from './student/formatters.js';

const BOOKING_FILTERS = ['ALL', 'BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'];

const getDays = () => Array.from({ length: 7 }, (_, i) => istDateString(i, new Date()));

export default function Practice({ api, role }) {
  const [data, setData] = useState(null);
  const [date, setDate] = useState(() => getDays()[0]);
  const [startLocal, setStart] = useState('');
  const [endLocal, setEnd] = useState('');
  const [capacity, setCapacity] = useState('');
  const [codes, setCodes] = useState({});
  const [copiedCode, setCopiedCode] = useState('');
  const [bookingFilter, setBookingFilter] = useState('ALL');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await api('practice');
    setData(response.data);
  }, [api]);

  useEffect(() => {
    load().catch(e => setError(e.message));
  }, [load]);

  async function act(action, success) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(success);
      try {
        await load();
      } catch {
        setError('Action succeeded, but the list could not be refreshed.');
      }
    } catch (e) {
      setError(e.message || 'Request failed. Refresh to check the current state.');
    } finally {
      setBusy(false);
    }
  }

  const student = role === 'STUDENT';
  const days = useMemo(() => getDays(), []);
  const dayMap = useMemo(
    () => new Map((data?.days || []).map(item => [item.dateIST, item])),
    [data]
  );
  const selectedDay = dayMap.get(date);
  const selectedDayIndex = Math.max(0, days.indexOf(date));
  const selectedDayInfo = formatPracticeDayLabel(date, selectedDayIndex);

  const filteredBookings = useMemo(() => {
    const rows = data?.bookings || [];
    if (bookingFilter === 'ALL') return rows;
    return rows.filter(b => b.status === bookingFilter);
  }, [data, bookingFilter]);

  async function copyCode(value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedCode(value);
      setTimeout(() => setCopiedCode(curr => (curr === value ? '' : curr)), 1800);
    } catch {
      // Ignore clipboard unavailability.
    }
  }

  function handleSelectDay(day) {
    setDate(day);
    setCapacity('');
    setError('');
  }

  function handleBookingSubmit(event) {
    event.preventDefault();
    if (!startLocal || !endLocal) {
      setError('Enter a start and end time.');
      return;
    }
    if (startLocal >= endLocal) {
      setError('End time must be later than start time.');
      return;
    }
    if (!isSlotFutureIst(date, startLocal)) {
      setError('Please choose a future time slot.');
      return;
    }
    act(
      () => api('practice/bookings', 'POST', { dateIST: date, startLocal, endLocal }),
      'Seat booked. Show your entry code when you arrive.'
    );
  }

  const dayOpen = Boolean(selectedDay && !selectedDay.closedReason && selectedDay.capacity > 0);
  const adminDayOpen = capacity !== '' ? Number(capacity) > 0 : Boolean(selectedDay?.capacity > 0);

  return (
    <section aria-labelledby="practice-title" className="pr-section">
      <div className="sp-section-head">
        <div>
          <h3 id="practice-title">Seat Booking</h3>
          <p className="sp-section-sub">Today and the next six days · all times IST</p>
          <p className="sp-section-sub">{data?.office ? `Regular office hours: ${data.office.open}–${data.office.close} IST.${data.office.saturday ? ` Saturday: ${data.office.saturday.open}–${data.office.saturday.close} IST.` : ''} Closed weekdays: ${data.office.closedWeekdays.join(', ') || 'none'}.` : 'Office hours are not configured.'}</p>
        </div>
        <button
          className="sp-btn-sm"
          type="button"
          disabled={busy}
          onClick={() => act(load, 'Updated.')}
        >
          <RefreshIcon width={14} height={14} />
          Refresh
        </button>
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

      {!data ? (
        <div className="sp-class-grid" aria-busy="true">
          <div className="sp-skeleton" />
          <div className="sp-skeleton" />
        </div>
      ) : (
        <>
          {/* 7-Day WhatsApp-Business-style Interactive Schedule Strip */}
          <div className="sp-card pr-days-card">
            <div className="sp-card-top">
              <div>
                <h4 style={{ margin: 0, fontSize: '0.98rem' }}>Select a day (7-day schedule)</h4>
                <p className="sp-section-sub">
                  Tap any day to check seat availability and set your time range
                </p>
              </div>
              <span className={`sp-pill ${dayOpen ? 'is-emerald' : 'is-slate'}`}>
                {selectedDay?.closedReason ? 'Closed' : selectedDay?.capacity != null
                  ? selectedDay.capacity > 0
                    ? `${selectedDay.capacity} seats · ${selectedDay.peakBooked} peak`
                    : 'Closed'
                  : 'Not configured'}
              </span>
            </div>

            <div className="pr-days-strip" role="radiogroup" aria-label="Choose booking date">
              {days.map((day, idx) => {
                const item = dayMap.get(day);
                const info = formatPracticeDayLabel(day, idx);
                const isSelected = day === date;
                const isOpen = Boolean(item && !item.closedReason && item.capacity > 0);
                return (
                  <button
                    key={day}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`pr-day-tile${isSelected ? ' is-selected' : ''}${isOpen ? ' is-open' : ''}`}
                    onClick={() => handleSelectDay(day)}
                  >
                    <span className="pr-day-top">{info.top}</span>
                    <strong className="pr-day-date">{info.date}</strong>
                    <span className={`pr-day-status ${isOpen ? 'is-open' : 'is-closed'}`}>
                      <i className="pr-status-dot" aria-hidden="true" />
                      {item?.closedReason ? 'Closed' : item?.capacity != null ? (item.capacity > 0 ? `${item.capacity} seats` : 'Closed') : 'Unset'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedDay?.closedReason && <p className="sp-banner is-info" role="status">{selectedDay.closedReason}</p>}
          {!selectedDay?.closedReason && selectedDay?.events?.filter(event => !event.allDay).map((event, index) => <p className="sp-banner is-info" key={`${event.name}-${index}`}>Event: {event.name} · {event.startLocal}–{event.endLocal} IST. Seat booking is unavailable during this time.</p>)}

          {/* Admin Daily Capacity Editor */}
          {role === 'ADMIN' && (
            <form
              className="sp-card"
              style={{ marginTop: 0 }}
              onSubmit={e => {
                e.preventDefault();
                act(
                  () => api(`practice/days/${date}`, 'PUT', { capacity: Number(capacity) }),
                  'Capacity saved.'
                );
              }}
            >
              <div className="sp-card-top">
                <div>
                  <h4 style={{ margin: 0, fontSize: '1rem' }}>
                    Set daily capacity · {selectedDayInfo.full}
                  </h4>
                  <p className="sp-section-sub">
                    Set capacity for the date. Office closures and events still apply.
                  </p>
                </div>

                <label className="wa-switch-row" style={{ margin: 0 }}>
                  <span className="wa-switch-label">{adminDayOpen ? 'Open' : 'Closed'}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={adminDayOpen}
                    className={`wa-switch${adminDayOpen ? ' is-on' : ''}`}
                    onClick={() => {
                      if (adminDayOpen) setCapacity('0');
                      else setCapacity(selectedDay?.capacity > 0 ? String(selectedDay.capacity) : '20');
                    }}
                  >
                    <span className="wa-switch-thumb" />
                  </button>
                </label>
              </div>

              <div className="sp-pill-group">
                {[10, 20, 30, 50].map(preset => (
                  <button
                    key={preset}
                    type="button"
                    className={`sp-chip${Number(capacity) === preset ? ' is-active' : ''}`}
                    onClick={() => setCapacity(String(preset))}
                  >
                    {preset} seats
                  </button>
                ))}
              </div>

              <div className="sp-date-grid">
                <label>
                  Date
                  <select value={date} onChange={e => handleSelectDay(e.target.value)}>
                    {days.map(day => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Seats
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    required
                    value={capacity}
                    onChange={e => setCapacity(e.target.value)}
                    placeholder={selectedDay?.capacity != null ? String(selectedDay.capacity) : 'Not configured'}
                  />
                </label>
              </div>

              <button disabled={busy} className="sp-btn-primary">
                Save capacity
              </button>
            </form>
          )}

          {/* Student WhatsApp-Business-style Booking Card */}
          {student && (
            <form className="sp-card pr-book-card" style={{ marginTop: 0 }} onSubmit={handleBookingSubmit}>
              <div className="sp-card-top">
                <div>
                  <h4 style={{ margin: 0, fontSize: '1.05rem' }}>
                    Book a seat
                  </h4>
                  <p className="sp-section-sub">
                    {selectedDayInfo.full} · Entry can be verified during your booked time
                  </p>
                </div>
              </div>

              {!dayOpen && (
                <div className="sp-banner is-info" role="status">
                  <span>
                    {selectedDay?.closedReason || (selectedDay?.capacity != null
                      ? 'This date is currently closed for seat bookings (0 seats). Pick another day marked in green.'
                      : 'Seat capacity has not been opened for this date yet. Pick another day marked in green.')}
                  </span>
                </div>
              )}

              {/* Custom time range inputs */}
              <div className="sp-date-grid">
                <label>
                  Start time (IST)
                  <input
                    type="time"
                    required
                    value={startLocal}
                    onChange={e => setStart(e.target.value)}
                  />
                </label>
                <label>
                  End time (IST)
                  <input
                    type="time"
                    required
                    value={endLocal}
                    onChange={e => setEnd(e.target.value)}
                  />
                </label>
              </div>

              {startLocal && endLocal && startLocal < endLocal && (
                <div className="pr-summary-bar">
                  <ClockIcon width={16} height={16} />
                  <span>
                    Selected: <strong>{selectedDayInfo.top}, {selectedDayInfo.date}</strong> ·{' '}
                    <strong>
                      {formatHhmm12h(startLocal)} – {formatHhmm12h(endLocal)} IST
                    </strong>
                  </span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !dayOpen}
                className="sp-btn-primary pr-book-btn"
              >
                <CheckCircleIcon width={18} height={18} />
                {busy
                  ? 'Booking seat…'
                  : startLocal && endLocal && startLocal < endLocal
                    ? `Book seat · ${formatHhmm12h(startLocal)} – ${formatHhmm12h(endLocal)}`
                    : 'Book seat'}
              </button>
            </form>
          )}

          {/* Bookings List / Verification */}
          <div className="sp-section-head">
            <div>
              <h3>{student ? 'My seat bookings' : 'Seat bookings & verification'}</h3>
              <p className="sp-section-sub">
                {student
                  ? 'Show your entry code on arrival and exit code when leaving'
                  : 'Verify student 9-digit entry and exit codes'}
              </p>
            </div>
          </div>

          {data.bookings.length > 0 && (
            <div className="sp-chips" role="tablist" aria-label="Filter seat bookings">
              {BOOKING_FILTERS.map(f => {
                const count =
                  f === 'ALL'
                    ? data.bookings.length
                    : data.bookings.filter(b => b.status === f).length;
                if (f !== 'ALL' && count === 0) return null;
                return (
                  <button
                    key={f}
                    type="button"
                    role="tab"
                    aria-selected={bookingFilter === f}
                    className={`sp-chip${bookingFilter === f ? ' is-active' : ''}`}
                    onClick={() => setBookingFilter(f)}
                  >
                    {f === 'ALL' ? `All (${count})` : `${humanizeToken(f)} (${count})`}
                  </button>
                );
              })}
            </div>
          )}

          {filteredBookings.length === 0 ? (
            <div className="sp-empty">
              <div className="sp-empty-icon">
                <CalendarIcon width={24} height={24} />
              </div>
              <h4>No seat bookings found</h4>
              <p>
                {student
                  ? 'Pick a day and time slot above to reserve your seat.'
                  : 'Student seat bookings for the next 7 days will appear here.'}
              </p>
            </div>
          ) : (
            <div className="sp-class-grid">
              {filteredBookings.map(booking => {
                const activeCode = student
                  ? booking.entryCode || booking.exitCode || ''
                  : '';
                const codeLabel = booking.entryCode ? 'Entry code' : 'Exit code';
                const codeHint = booking.entryCode
                  ? 'Show this to faculty or admin on arrival'
                  : 'Show this to faculty or admin when leaving';

                return (
                  <article className="sp-card" key={booking._id}>
                    <div className="sp-card-top">
                      <div>
                        {!student && (
                          <strong style={{ display: 'block', fontSize: '0.96rem' }}>
                            {booking.studentId?.name || 'Student'}{' '}
                            {booking.studentId?.userId ? `· ${booking.studentId.userId}` : ''}
                          </strong>
                        )}
                        <strong style={{ fontSize: '0.96rem' }}>
                          {booking.dateIST} · {formatHhmm12h(booking.startLocal)} –{' '}
                          {formatHhmm12h(booking.endLocal)} IST
                        </strong>
                      </div>
                      <span className={`sp-pill ${statusTone(booking.status)}`}>
                        {humanizeToken(booking.status)}
                      </span>
                    </div>

                    {booking.blockedReason && <p className="sp-banner is-info" role="status">Entry unavailable: {booking.blockedReason}. Contact the administrator or cancel this booking.</p>}

                    {(booking.checkedInAt || booking.checkedOutAt) && (
                      <div className="sp-location-box">
                        <div className="sp-location-text">
                          <span>
                            {booking.checkedInAt ? `Entry: ${formatIstDateTime(booking.checkedInAt)}` : ''}
                            {booking.checkedInAt && booking.checkedOutAt ? ' · ' : ''}
                            {booking.checkedOutAt ? `Exit: ${formatIstDateTime(booking.checkedOutAt)}` : ''}
                          </span>
                        </div>
                      </div>
                    )}

                    {student && activeCode && (
                      <div className="pr-pass-box">
                        <div>
                          <span className="pr-pass-label">{codeLabel}</span>
                          <strong className="pr-pass-code">{activeCode}</strong>
                          <small>{codeHint}</small>
                        </div>
                        <button
                          type="button"
                          className="sp-btn-sm"
                          onClick={() => copyCode(activeCode)}
                        >
                          <CopyIcon width={13} height={13} />
                          {copiedCode === activeCode ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}

                    {student && booking.status === 'BOOKED' && (
                      <button
                        type="button"
                        className="sp-btn-secondary"
                        disabled={busy}
                        onClick={() =>
                          act(
                            () => api(`practice/bookings/${booking._id}/cancel`, 'POST', {}),
                            'Booking cancelled.'
                          )
                        }
                      >
                        Cancel booking
                      </button>
                    )}

                    {!student && ['BOOKED', 'CHECKED_IN'].includes(booking.status) && (
                      <form
                        style={{ marginTop: 0 }}
                        onSubmit={e => {
                          e.preventDefault();
                          const action = booking.status === 'BOOKED' ? 'entry' : 'exit';
                          act(async () => {
                            await api(`practice/bookings/${booking._id}/verify`, 'POST', {
                              action,
                              code: codes[booking._id] || ''
                            });
                            setCodes(current => ({ ...current, [booking._id]: '' }));
                          }, `${action === 'entry' ? 'Entry' : 'Exit'} verified.`);
                        }}
                      >
                        <label>
                          {booking.status === 'BOOKED' ? 'Entry' : 'Exit'} code
                          <input
                            required
                            inputMode="numeric"
                            pattern="[0-9]{9}"
                            maxLength={9}
                            placeholder="Enter 9-digit code"
                            value={codes[booking._id] || ''}
                            onChange={e =>
                              setCodes({ ...codes, [booking._id]: e.target.value })
                            }
                          />
                        </label>
                        <button className="sp-btn-primary" disabled={busy}>
                          Verify {booking.status === 'BOOKED' ? 'entry' : 'exit'}
                        </button>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
