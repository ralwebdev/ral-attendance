import React, { useEffect, useState } from 'react';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  ClockIcon
} from './student/Icons.jsx';

const minutes = value => `${value} ${value === 1 ? 'minute' : 'minutes'}`;
const shortMin = value => `${value}m`;

export default function AttendanceInstructions({ api, role }) {
  const [policy, setPolicy] = useState(undefined);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setPolicy(undefined);
    api('attendance/policy')
      .then(result => {
        if (active) setPolicy(result.data);
      })
      .catch(() => {
        if (active) setPolicy(null);
      });
    return () => {
      active = false;
    };
  }, [api]);

  const metrics = policy
    ? [
      {
        label: 'Opens early',
        value: shortMin(policy.checkinOpenBeforeMinutes),
        tone: 'is-blue'
      },
      {
        label: 'Late after',
        value: shortMin(policy.graceMinutes),
        tone: 'is-amber'
      },
      {
        label: 'Closes after',
        value: shortMin(policy.checkinCloseAfterMinutes),
        tone: 'is-emerald'
      },
      ...(role === 'FACULTY'
        ? [
          {
            label: 'Early close',
            value: shortMin(policy.earlyCompletionMinutes),
            tone: 'is-slate'
          }
        ]
        : [])
    ]
    : [];

  return (
          <section className="ai-wrap" aria-labelledby="attendance-instructions-title">
            <button
              type="button"
              className={`ai-trigger-btn${open ? ' is-open' : ''}`}
              aria-expanded={open}
              aria-controls="attendance-instructions-panel"
              onClick={() => setOpen(prev => !prev)}
            >
              <span className="ai-trigger-left">
                <span className="ai-icon-badge" aria-hidden="true">
                  <ClockIcon width={17} height={17} />
                </span>
              <span className="ai-trigger-text">
                <strong id="attendance-instructions-title">Attendance instructions</strong>
                <span>
                  {policy
                    ? `Opens ${shortMin(policy.checkinOpenBeforeMinutes)} early · Late after ${shortMin(policy.graceMinutes)}`
                    : 'Tap to view check-in timing & rules'}
                </span>
              </span>
            </span>

        <span className="ai-trigger-right">
          <span>{open ? 'Hide' : 'View'}</span>
          <ChevronDownIcon
            width={16}
            height={16}
            className={`ai-chevron${open ? ' is-open' : ''}`}
          />
        </span>
      </button>

                {open && (
                  <div id="attendance-instructions-panel" className="ai-panel">
                    {policy === undefined ? (
                      <div className="ai-skeleton" aria-busy="true" aria-label="Loading attendance times" />
                    ) : policy === null ? (
                      <div className="sp-banner is-error" role="status">
                        <AlertTriangleIcon width={18} height={18} style={{ flexShrink: 0, marginTop: '1px' }} />
                        <span>Attendance times are unavailable. Please contact your administrator.</span>
                      </div>
                    ) : (
                      <>
                        <div
                          className={`ai-metrics${role === 'FACULTY' ? ' is-four' : ''}`}
                          aria-label="Attendance policy timing summary"
                        >
                          {metrics.map(item => (
                            <div key={item.label} className={`ai-metric ${item.tone}`}>
                              <strong>{item.value}</strong>
                              <span>{item.label}</span>
                            </div>
                          ))}
                        </div>

                            <div className="ai-rules">
                              <div className="ai-rule is-blue">
                                <span className="ai-rule-icon" aria-hidden="true">
                                  <ClockIcon width={16} height={16} />
                                </span>
                                <div>
                                  <strong>Check-in window</strong>
                                  <p>
                                    Check in from {minutes(policy.checkinOpenBeforeMinutes)} before until{' '}
                                    {minutes(policy.checkinCloseAfterMinutes)} after the scheduled class start.
                                  </p>
                                </div>
                              </div>

                                  <div className="ai-rule is-amber">
                                    <span className="ai-rule-icon" aria-hidden="true">
                                      <AlertTriangleIcon width={16} height={16} />
                                    </span>
                                    <div>
                                      <strong>Late threshold</strong>
                                      <p>
                                        Check-ins more than {minutes(policy.graceMinutes)} after the scheduled start
                                        are marked late.
                                      </p>
                                    </div>
                                  </div>

                {role === 'FACULTY' && (
                                <div className="ai-rule is-emerald">
                                  <span className="ai-rule-icon" aria-hidden="true">
                                    <CheckCircleIcon width={16} height={16} />
                                  </span>
                                  <div>
                                    <strong>Clock out &amp; early completion</strong>
                                    <p>
                                      Clock out to close the class after checking in. Closing more than{' '}
                                      {minutes(policy.earlyCompletionMinutes)} before the scheduled end marks the
                                      class as early completion.
                                    </p>
                                  </div>
                                </div>
                              )}

                              {role === 'STUDENT' && (
                                <div className="ai-rule is-emerald">
                                  <span className="ai-rule-icon" aria-hidden="true">
                                    <CheckCircleIcon width={16} height={16} />
                                  </span>
                                  <div>
                                    <strong>Active class availability</strong>
                                    <p>
                                      Check in while the class is scheduled or in progress. Check-in is unavailable
                                      after the class is closed.
                                    </p>
                                  </div>
                                </div>
                              )}
                            </div>
                          </>
                        )}
        </div>
                )}
              </section>
            );
}
