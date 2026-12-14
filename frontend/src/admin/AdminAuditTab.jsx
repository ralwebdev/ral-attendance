import React, { useEffect, useState } from 'react';
import { CopyIcon, ShieldCheckIcon } from '../student/Icons.jsx';
import { humanizeToken } from '../student/formatters.js';

const DESCRIPTIONS = {
  VERIFIED: 'Chain and current external checkpoint match.',
  UNANCHORED_TAIL:
    'Chain is internally consistent, but newer events are not covered by the external checkpoint.',
  UNANCHORED:
    'Chain is internally consistent, but no external checkpoint is configured.',
  CHECKPOINT_UNAVAILABLE:
    'Chain is internally consistent, but the external checkpoint could not be checked.'
};

export default function AdminAuditTab({ api }) {
  const [rows, setRows] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedHash, setCopiedHash] = useState('');

  async function load(next) {
    try {
      const response = await api(`audit/logs${next ? `?cursor=${next}` : ''}`);
      setRows(previous => (next ? [...previous, ...response.data] : response.data));
      setCursor(response.meta.nextCursor);
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function verify() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult((await api('audit/verify')).data);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyHash(hash) {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(hash);
      setTimeout(() => setCopiedHash(curr => (curr === hash ? '' : curr)), 1600);
    } catch {
      // Ignore clipboard unavailability.
    }
  }

  const isHealthy =
    result &&
    ['VERIFIED', 'UNANCHORED_TAIL', 'UNANCHORED', 'CHECKPOINT_UNAVAILABLE'].includes(result.status);

  return (
    <>
      <div className="sp-section-head">
        <div>
          <h3>Tamper-evident audit trail</h3>
          <p className="sp-section-sub">
            Hash chaining is tamper-evident. A protected external checkpoint is required to detect a privileged rewrite.
          </p>
        </div>

        <button type="button" className="sp-btn-primary" disabled={busy} onClick={verify}>
          <ShieldCheckIcon width={18} height={18} />
          {busy ? 'Verifying…' : 'Verify audit chain'}
        </button>
      </div>

      {error && (
        <div className="sp-banner is-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div
          role="status"
          className={`sp-banner ${isHealthy ? 'is-success' : 'is-error'}`}
        >
          <div>
            <strong>{humanizeToken(result.status)}</strong>
            <p style={{ margin: '0.25rem 0 0' }}>
              {DESCRIPTIONS[result.status] ||
                'Verification detected a mismatch. Investigate before relying on these records.'}
            </p>
            <p style={{ margin: '0.25rem 0 0' }}>
              Verified through sequence {result.verifiedThrough ?? 0}
              {result.checkpointSequence !== undefined
                ? `; checkpoint sequence ${result.checkpointSequence}`
                : ''}
              {result.unanchoredEvents ? `; unanchored events ${result.unanchoredEvents}` : ''}.
            </p>
          </div>
        </div>
      )}

      <section className="ap-table-card">
        {rows.length === 0 ? (
          <div style={{ padding: '1.5rem' }}>
            <p className="sp-section-sub" style={{ margin: 0 }}>
              No audit events loaded.
            </p>
          </div>
        ) : (
          <div className="table-wrap" style={{ margin: 0 }}>
            <table className="ap-table">
              <thead>
                <tr>
                  <th scope="col">Sequence</th>
                  <th scope="col">Server time (UTC)</th>
                  <th scope="col">Action</th>
                  <th scope="col">Actor ID</th>
                  <th scope="col">Session ID</th>
                  <th scope="col">Hash</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row._id}>
                    <td className="ap-tabular">
                      <strong>#{row.sequence}</strong>
                    </td>
                    <td className="ap-tabular">{row.serverTimestamp}</td>
                    <td>
                      <span className="sp-pill is-slate">{humanizeToken(row.action)}</span>
                    </td>
                    <td className="ap-mono">{row.actorId}</td>
                    <td className="ap-mono">{row.sessionId || '—'}</td>
                    <td>
                      <div className="sp-pill-group">
                        <code className="ap-hash">{row.hash}</code>
                        <button
                          type="button"
                          className="sp-btn-sm"
                          onClick={() => copyHash(row.hash)}
                          aria-label="Copy hash"
                        >
                          <CopyIcon width={12} height={12} />
                          {copiedHash === row.hash ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {cursor !== null && (
        <button type="button" className="sp-load-more" onClick={() => load(cursor)}>
          Load more audit events
        </button>
      )}
    </>
  );
}
