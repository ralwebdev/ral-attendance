import React, { useMemo, useState } from 'react';
import {
  CalendarIcon,
  ClockIcon,
  MapPinIcon,
  VideoIcon
} from '../student/Icons.jsx';
import {
  formatDuration,
  formatIstFullDate,
  formatIstTime,
  humanizeToken,
  istDateString,
  lifecycleLabel,
  statusTone
} from '../student/formatters.js';

const DAY_MS = 86400000;
const dateKey = date => date.toISOString().slice(0, 10);
const monthLabel = date =>
  new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(date);

function UpcomingClassCard({ row, showStudents }) {
  const isOnline = row.mode === 'ONLINE';
  const duration = formatDuration(row.scheduledStartAt, row.scheduledEndAt);

  return (
    <article className="sp-class-card fp-upcoming-card">
      <div className="sp-card-top">
        <div className="sp-pill-group">
          <span className={`sp-pill ${isOnline ? 'is-online' : 'is-offline'}`}>
            {isOnline ? <VideoIcon width={13} height={13} /> : <MapPinIcon width={13} height={13} />}
            {humanizeToken(row.mode)}
          </span>
          <span className={`sp-pill ${statusTone(row.lifecycleStatus)}`}>
            {lifecycleLabel(row.lifecycleStatus)}
          </span>
        </div>
        {duration && <span className="sp-duration">{duration}</span>}
      </div>

      <div>
        <strong style={{ display: 'block', fontSize: '0.98rem' }}>
          {row.batchCode}
          {row.courseName ? ` · ${row.courseName}` : ''}
        </strong>
        <p className="fp-upcoming-time">
          <ClockIcon width={14} height={14} />
          <span>
            {formatIstTime(row.scheduledStartAt)} – {formatIstTime(row.scheduledEndAt)} IST
          </span>
        </p>
        {showStudents && <p className="fp-upcoming-students">
          <strong>Students: </strong>
          {row.studentNames?.length ? row.studentNames.join(', ') : 'No students enrolled'}
        </p>}
      </div>
    </article>
  );
}

export default function UpcomingCalendar({ upcoming, holidays = [], events = [], now, showStudents = true }) {
  const firstDay = istDateString(1, now);
  const lastDay = istDateString(30, now);
  const [viewMode, setViewMode] = useState('calendar');
  const [selectedDate, setSelectedDate] = useState(null);

  const byDate = useMemo(() => {
    const result = new Map();
    for (const row of upcoming) {
      const key = istDateString(0, new Date(row.scheduledStartAt));
      if (!result.has(key)) result.set(key, []);
      result.get(key).push(row);
    }
    return result;
  }, [upcoming]);

  const groupedDates = useMemo(
    () => Array.from(byDate.entries()).sort(([a], [b]) => a.localeCompare(b)),
    [byDate]
  );

  // Default to the first upcoming date that actually has classes (if within range), else firstDay
  const defaultDate = useMemo(() => {
    const firstWithClass = groupedDates.find(([key]) => key >= firstDay && key <= lastDay);
    return firstWithClass ? firstWithClass[0] : firstDay;
  }, [groupedDates, firstDay, lastDay]);

  const selected =
    selectedDate && selectedDate >= firstDay && selectedDate <= lastDay
      ? selectedDate
      : defaultDate;

  const [year, month] = selected.split('-').map(Number);
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const gridStart = new Date(
    monthStart.getTime() - ((monthStart.getUTCDay() + 6) % 7) * DAY_MS
  );
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const previousMonth = new Date(Date.UTC(year, month - 2, 1));

  const selectedClasses = byDate.get(selected) || [];
  const holidayByDate = new Map(holidays.map(holiday => [holiday.dateIST, holiday.name]));
  const selectedHoliday = holidayByDate.get(selected);
  const selectedEvents = events.filter(event => event.dateIST === selected);
  const moveMonth = target => {
    const key = dateKey(target);
    setSelectedDate(key < firstDay ? firstDay : key > lastDay ? lastDay : key);
  };

  return (
    <div className="fp-upcoming-wrap">
      <div className="fp-upcoming-toolbar">
        <span className="sp-pill is-slate">
          {upcoming.length} {upcoming.length === 1 ? 'class' : 'classes'} in next 30 days
        </span>

        <div className="sp-subtabs fp-view-toggle" role="tablist" aria-label="Upcoming view mode">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'calendar'}
            className={`sp-subtab${viewMode === 'calendar' ? ' is-active' : ''}`}
            onClick={() => setViewMode('calendar')}
          >
            Calendar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'agenda'}
            className={`sp-subtab${viewMode === 'agenda' ? ' is-active' : ''}`}
            onClick={() => setViewMode('agenda')}
          >
            Agenda ({groupedDates.length})
          </button>
        </div>
      </div>

      {viewMode === 'agenda' ? (
        groupedDates.length === 0 ? (
          <div className="sp-empty">
            <div className="sp-empty-icon">
              <CalendarIcon width={24} height={24} />
            </div>
            <h4>No upcoming classes</h4>
            <p>No recurring or scheduled classes fall within the next 30 days.</p>
          </div>
        ) : (
          <div className="fp-agenda-list">
            {groupedDates.map(([dateStr, items]) => (
              <section key={dateStr} className="fp-agenda-group">
                <div className="fp-agenda-date">
                  <h4>{formatIstFullDate(new Date(`${dateStr}T12:00:00+05:30`))}</h4>
                  <span className="sp-pill is-emerald">
                    {items.length} {items.length === 1 ? 'class' : 'classes'}
                  </span>
                </div>
                <div className="sp-class-grid">
                  {items.map(row => (
                    <UpcomingClassCard key={row.id} row={row} showStudents={showStudents} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )
      ) : (
        <div className="fp-calendar-layout">
          <section className="sp-card fp-calendar" aria-label="Upcoming classes calendar">
            <div className="fp-calendar-header">
              <button
                type="button"
                className="fp-cal-nav-btn"
                onClick={() => moveMonth(previousMonth)}
                disabled={dateKey(monthStart) <= firstDay.slice(0, 7) + '-01'}
                aria-label="Previous month"
              >
                ‹
              </button>
              <h4>{monthLabel(monthStart)}</h4>
              <button
                type="button"
                className="fp-cal-nav-btn"
                onClick={() => moveMonth(nextMonth)}
                disabled={dateKey(nextMonth) > lastDay}
                aria-label="Next month"
              >
                ›
              </button>
            </div>

            <div className="fp-calendar-grid">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
                <span key={day} className="fp-calendar-weekday">
                  {day}
                </span>
              ))}
              {Array.from({ length: 42 }, (_, index) => {
                const date = new Date(gridStart.getTime() + index * DAY_MS);
                const key = dateKey(date);
                const count = byDate.get(key)?.length || 0;
                const inMonth = date.getUTCMonth() === monthStart.getUTCMonth();
                const available = inMonth && key >= firstDay && key <= lastDay;
                const hasClasses = available && count > 0;
                const isSelected = key === selected;
                const holiday = inMonth && holidayByDate.get(key);
                const dayEvents = inMonth ? events.filter(event => event.dateIST === key) : [];

                return (
                  <button
                    key={key}
                    type="button"
                    className={`fp-calendar-day${isSelected ? ' is-selected' : ''}${hasClasses ? ' has-classes' : ''}${holiday ? ' is-holiday' : ''}${dayEvents.length ? ' has-event' : ''}${!inMonth ? ' is-outside' : ''}`}
                    disabled={!available}
                    aria-pressed={isSelected}
                    aria-label={`${formatIstFullDate(new Date(`${key}T12:00:00+05:30`))}${holiday ? `, holiday: ${holiday}` : ''}${dayEvents.length ? `, events: ${dayEvents.map(event => event.name).join(', ')}` : ''}, ${count} ${count === 1 ? 'class' : 'classes'}`}
                    title={[holiday, ...dayEvents.map(event => event.name)].filter(Boolean).join(', ') || undefined}
                    onClick={() => setSelectedDate(key)}
                  >
                    <span className="fp-calendar-num">{date.getUTCDate()}</span>
                    {holiday && <span className="fp-calendar-holiday-label">Holiday</span>}
                    {dayEvents.length > 0 && <span className="fp-calendar-event-label">Event</span>}
                    {hasClasses && (
                      <>
                        <span className="fp-calendar-dot" aria-hidden="true">
                          {count > 1 ? count : ''}
                        </span>
                        <span className="fp-calendar-count">
                          {count} {count === 1 ? 'class' : 'classes'}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="fp-calendar-legend">
              <span>
                <i className="fp-legend-dot is-has" /> Has classes
              </span>
              <span>
                <i className="fp-legend-dot is-sel" /> Selected
              </span>
              <span><i className="fp-legend-dot is-holiday" /> Holiday</span>
              <span><i className="fp-legend-dot is-event" /> Event</span>
              <span style={{ marginLeft: 'auto' }}>All dates IST</span>
            </div>
          </section>

          <section className="fp-calendar-details" aria-live="polite">
            <div className="fp-details-head">
              <h4>{formatIstFullDate(new Date(`${selected}T12:00:00+05:30`))}</h4>
              <span className={`sp-pill ${selectedClasses.length ? 'is-emerald' : 'is-slate'}`}>
                {selectedClasses.length} {selectedClasses.length === 1 ? 'class' : 'classes'}
              </span>
            </div>

            {selectedHoliday && <p className="fp-holiday-detail">Holiday: {selectedHoliday}</p>}
            {selectedEvents.map((event, index) => <p className="fp-event-detail" key={`${event.name}-${index}`}>Event: {event.name} · {event.allDay ? 'All day' : `${event.startLocal} – ${event.endLocal} IST`}</p>)}

            {selectedClasses.length === 0 ? (
              <div className="sp-empty">
                <div className="sp-empty-icon">
                  <CalendarIcon width={22} height={22} />
                </div>
                <h4>No classes on this date</h4>
                {!selectedHoliday && <p>Select a highlighted date with an emerald marker, or switch to Agenda view.</p>}
              </div>
            ) : (
              selectedClasses.map(row => <UpcomingClassCard key={row.id} row={row} showStudents={showStudents} />)
            )}
          </section>
        </div>
      )}
    </div>
  );
}
