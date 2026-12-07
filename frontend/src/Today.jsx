import React, { useEffect, useState } from 'react';

export default function Today({ api }) {
  const [rows, setRows] = useState(null); const [error, setError] = useState(''); const [cursor, setCursor] = useState(null);
  async function load(next) { try { const result = await api(`sessions/today${next ? `?cursor=${encodeURIComponent(next)}` : ''}`); setRows(previous => next ? [...previous, ...result.data] : result.data); setCursor(result.meta.nextCursor); } catch (e) { setError(e.message); } }
  useEffect(() => { load(); }, []);
  return <section><h3>Today's classes</h3>{error && <p role="alert">{error}</p>}{rows === null ? <p>Loading classes…</p> : rows.length === 0 ? <p>No classes found for today.</p> : <ul className="records">{rows.map(row => <li key={row._id}><strong>{row.mode} class</strong><span>{new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.scheduledStartAt))} IST · {row.lifecycleStatus}</span><span>{row.locationOrLink}</span></li>)}</ul>}{cursor && <button type="button" className="tab" onClick={() => load(cursor)}>Load more</button>}</section>;
}
